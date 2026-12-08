// Alarme do loop fora do Mac (#26). Corre no workflow `vigia-do-loop.yml` de 30 em 30 minutos e
// falha (o GitHub manda email ao dono) se o loop deixou de atualizar o painel ou se o CI do `main`
// está vermelho. Só lê: não comenta, não muda etiquetas.
// node scripts/src/vigia-do-loop.ts   (precisa de GH_TOKEN e GITHUB_REPOSITORY)

/** A volta mais lenta começa 60 minutos depois da anterior acabar; 120 dá folga a uma volta comprida. */
const LIMITE_MINUTOS = 120;
const MARCA_DO_PAINEL = '<!-- painel-loop -->';
/** Linha própria no painel (o loop tira-a quando volta a arrancar). */
const PARADO_DE_PROPOSITO = /^\*\*Loop parado de propósito:\*\*/m;
/** Um aviso de segurança novo pode pô-lo vermelho sem mudança de código: não trava o loop. */
const JOBS_QUE_NAO_TRAVAM = new Set(['Dependências']);
const CONCLUSOES_BOAS = new Set(['success', 'skipped', 'neutral']);

export interface EstadoDoLoop {
  agora: Date;
  painel: { numero: number; atualizadoEm: string; texto: string } | null;
  /** Os jobs da última execução concluída do CI num push para o main. */
  ciDoMain: { jobs: { nome: string; conclusao: string | null }[] } | null;
}

/** Os alarmes do estado atual; lista vazia = tudo bem. */
export function alarmesDoLoop({ agora, painel, ciDoMain }: EstadoDoLoop): string[] {
  const alarmes: string[] = [];
  const doPainel = painel === null ? semPainel() : alarmeDoPainel(painel, agora);
  if (doPainel !== null) alarmes.push(doPainel);
  const vermelhos = jobsVermelhos(ciDoMain);
  if (vermelhos.length > 0) {
    alarmes.push(
      `O CI do main está vermelho (${vermelhos.join(', ')}): o loop não começa tickets novos até alguém o corrigir.`,
    );
  }
  return alarmes;
}

function semPainel(): string {
  return `Não encontrei o painel do loop (issue com a etiqueta painel-do-loop e o comentário ${MARCA_DO_PAINEL}).`;
}

function alarmeDoPainel(painel: NonNullable<EstadoDoLoop['painel']>, agora: Date): string | null {
  if (PARADO_DE_PROPOSITO.test(painel.texto)) return null;
  const minutos = minutosDesde(painel.atualizadoEm, agora);
  if (Number.isNaN(minutos)) {
    return `Não consegui ler a data do painel do loop (#${painel.numero}): «${painel.atualizadoEm}».`;
  }
  if (minutos <= LIMITE_MINUTOS) return null;
  return `O loop não atualiza o painel (#${painel.numero}) há ${minutos} minutos (limite: ${LIMITE_MINUTOS}). Vê a sessão bate-certo-loop no Mac.`;
}

function jobsVermelhos(ciDoMain: EstadoDoLoop['ciDoMain']): string[] {
  return (ciDoMain?.jobs ?? [])
    .filter((j) => !JOBS_QUE_NAO_TRAVAM.has(j.nome) && !CONCLUSOES_BOAS.has(j.conclusao ?? ''))
    .map((j) => j.nome);
}

function minutosDesde(instante: string, agora: Date): number {
  return Math.floor((agora.getTime() - new Date(instante).getTime()) / 60_000);
}

/** Um GET à API REST do GitHub, relativo a `repos/<dono>/<repo>/`. */
export type Obter = (caminho: string) => Promise<unknown>;

interface Comentario {
  body: string;
  updated_at: string;
}

async function lerPainel(obter: Obter): Promise<EstadoDoLoop['painel']> {
  const issues = (await obter('issues?labels=painel-do-loop&state=open')) as { number: number }[];
  const [issue] = issues;
  if (issue === undefined) return null;
  const comentarios = (await obter(`issues/${issue.number}/comments?per_page=100`)) as Comentario[];
  const comentario = comentarios.find((c) => c.body.startsWith(MARCA_DO_PAINEL));
  if (comentario === undefined) return null;
  return { numero: issue.number, atualizadoEm: comentario.updated_at, texto: comentario.body };
}

async function lerCiDoMain(obter: Obter): Promise<EstadoDoLoop['ciDoMain']> {
  const { workflow_runs: execucoes } = (await obter(
    'actions/workflows/ci.yml/runs?branch=main&event=push&status=completed&per_page=1',
  )) as { workflow_runs: { id: number }[] };
  const [ultima] = execucoes;
  if (ultima === undefined) return null;
  const { jobs } = (await obter(`actions/runs/${ultima.id}/jobs?per_page=100`)) as {
    jobs: { name: string; conclusion: string | null }[];
  };
  return { jobs: jobs.map((j) => ({ nome: j.name, conclusao: j.conclusion })) };
}

/** Escreve o resultado e devolve o código de saída: 1 com alarmes (o workflow falha). */
export async function executarVigia(
  obter: Obter,
  agora: Date,
  escrever: (texto: string) => void = console.log,
): Promise<number> {
  const painel = await lerPainel(obter);
  const alarmes = alarmesDoLoop({ agora, painel, ciDoMain: await lerCiDoMain(obter) });
  if (alarmes.length > 0) {
    alarmes.forEach((alarme) => escrever(alarme));
    return 1;
  }
  // Sem alarmes há sempre painel (sem ele, alarmesDoLoop dá alarme).
  const { numero = 0, atualizadoEm = '', texto = '' } = painel ?? {};
  escrever(
    PARADO_DE_PROPOSITO.test(texto)
      ? `Loop parado de propósito (painel #${numero}); CI do main sem falhas.`
      : `Loop bem: painel (#${numero}) atualizado há ${minutosDesde(atualizadoEm, agora)} minutos, CI do main sem falhas.`,
  );
  return 0;
}

if (import.meta.main) {
  const repositorio = process.env.GITHUB_REPOSITORY ?? 'RafaelFerraz2002/bate-certo';
  const obter: Obter = async (caminho) => {
    const resposta = await fetch(`https://api.github.com/repos/${repositorio}/${caminho}`, {
      headers: {
        authorization: `Bearer ${process.env.GH_TOKEN ?? ''}`,
        accept: 'application/vnd.github+json',
      },
    });
    if (!resposta.ok) throw new Error(`GitHub respondeu ${resposta.status} a ${caminho}`);
    return resposta.json();
  };
  process.exitCode = await executarVigia(obter, new Date());
}
