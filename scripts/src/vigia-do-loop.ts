// Alarme do loop fora do Mac (#26). Corre no workflow `vigia-do-loop.yml` de 30 em 30 minutos e
// falha (o GitHub manda email ao dono) se o loop deixou de atualizar o painel ou se o CI do `main`
// está vermelho. Só lê: não comenta, não muda etiquetas.
// node scripts/src/vigia-do-loop.ts   (precisa de GH_TOKEN e GITHUB_REPOSITORY)

/** A cadência mais lenta do loop é 60 minutos; 90 dá folga a uma volta comprida. */
const LIMITE_MINUTOS = 90;
const MARCA_DO_PAINEL = '<!-- painel-loop -->';
const PARADO_DE_PROPOSITO = 'Loop parado de propósito';

export interface EstadoDoLoop {
  agora: Date;
  painel: { atualizadoEm: string; texto: string } | null;
  ciDoMain: { estado: string; conclusao: string | null } | null;
}

/** Os alarmes do estado atual; lista vazia = tudo bem. */
export function alarmesDoLoop({ agora, painel, ciDoMain }: EstadoDoLoop): string[] {
  const alarmes: string[] = [];
  if (painel === null) {
    alarmes.push(
      `Não encontrei o painel do loop (issue com a etiqueta painel-do-loop e o comentário ${MARCA_DO_PAINEL}).`,
    );
  } else if (!painel.texto.includes(PARADO_DE_PROPOSITO)) {
    const minutos = minutosDesde(painel.atualizadoEm, agora);
    if (minutos > LIMITE_MINUTOS) {
      alarmes.push(
        `O loop não atualiza o painel (#100) há ${minutos} minutos (limite: ${LIMITE_MINUTOS}). Vê a sessão bate-certo-loop no Mac.`,
      );
    }
  }
  if (ciDoMain?.estado === 'completed' && ciDoMain.conclusao === 'failure') {
    alarmes.push(
      'O CI do main está vermelho: o loop não começa tickets novos até alguém o corrigir.',
    );
  }
  return alarmes;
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
interface Execucoes {
  workflow_runs: { status: string; conclusion: string | null }[];
}

async function lerPainel(obter: Obter): Promise<EstadoDoLoop['painel']> {
  const issues = (await obter('issues?labels=painel-do-loop&state=open')) as { number: number }[];
  const [issue] = issues;
  if (issue === undefined) return null;
  const comentarios = (await obter(`issues/${issue.number}/comments?per_page=100`)) as Comentario[];
  const comentario = comentarios.find((c) => c.body.startsWith(MARCA_DO_PAINEL));
  return comentario ? { atualizadoEm: comentario.updated_at, texto: comentario.body } : null;
}

async function lerCiDoMain(obter: Obter): Promise<EstadoDoLoop['ciDoMain']> {
  const { workflow_runs: execucoes } = (await obter(
    'actions/workflows/ci.yml/runs?branch=main&event=push&per_page=1',
  )) as Execucoes;
  const [ultima] = execucoes;
  return ultima ? { estado: ultima.status, conclusao: ultima.conclusion } : null;
}

/** Escreve o resultado e devolve o código de saída: 1 com alarmes (o workflow falha). */
export async function executarVigia(
  obter: Obter,
  agora: Date,
  escrever: (texto: string) => void = console.log,
): Promise<number> {
  const painel = await lerPainel(obter);
  const alarmes = alarmesDoLoop({ agora, painel, ciDoMain: await lerCiDoMain(obter) });
  if (alarmes.length === 0) {
    const minutos = painel ? minutosDesde(painel.atualizadoEm, agora) : 0;
    escrever(`Loop bem: painel atualizado há ${minutos} minutos, CI do main sem falhas.`);
    return 0;
  }
  alarmes.forEach((alarme) => escrever(alarme));
  return 1;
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
