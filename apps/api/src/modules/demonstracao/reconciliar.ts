// Demonstração ao gabinete (#189): a reconciliação bancária a uma data, de um SAF-T e dos extratos
// já lidos, só com as funções do domínio (#89–#95), sem guardar nada. Junta os extratos (R4),
// escolhe a conta 12 (a pedida ou a sugerida para o IBAN), emparelha (R6, R7), classifica os
// pendentes, faz o mapa (R10), a diferença de abertura (R2) e as sugestões, e escreve o MT940 dos
// extratos lidos de PDF.
//
// ⚠️ Desvio da demonstração ao R2 (sem ninguém para confirmar, como a app Gabinete): além dos pares
// exatos, aceitam-se os pares prováveis do 1:1, do mais barato para o mais caro, sem repetir
// elementos, e depois os grupos de vários-para-um. Fora da demonstração, estes ficam sugeridos para
// uma pessoa confirmar.

import type {
  AvisoDaDemonstracao,
  EmparelhamentoDaDemonstracao,
  ExtratoDaDemonstracao,
  FicheiroDaDemonstracao,
  MapaDaDemonstracao,
  PendenteDaDemonstracao,
  RespostaReconciliacaoDemonstracao,
  SugestaoDaDemonstracao,
} from '@bate-certo/contratos';
import { formatar, type Cents } from '@bate-certo/dinheiro';
import {
  avisosDaContabilidade,
  classificarPendentes,
  compararDatas,
  criarDataCivil,
  diaAnterior,
  diferencaDeAbertura,
  emparelharUmParaUm,
  emparelharVariosParaUm,
  explicarDiferencaDeAbertura,
  formatarData,
  janelaDeProcura,
  juntarExtratos,
  linhasDaConta,
  mapaDeReconciliacao,
  paraMovimento,
  saldoBancoEm,
  saldoContabilidadeEm,
  sequenciaContinua,
  sugerirConta,
  sugerirParaPendentes,
  verificarExtrato,
  type DaEmpresaEConta,
  type DataCivil,
  type EmparelhamentoAceite,
  type ExtratoDaConta,
  type LinhaDaConta,
  type DadosDaAbertura,
  type MapaDeReconciliacao,
  type Movimento,
  type NotaDoPendente,
  type SugestaoDeConta,
} from '@bate-certo/dominio';
import { ErroMt940, escreverMt940, nomeFicheiroMt940, type ContaSaft } from '@bate-certo/ficheiros';

import { ErroDemonstracao, mensagemDe } from './erros.ts';
import type { ExtratoCarregado, SaftLido } from './ler-ficheiros.ts';

/** O que a pessoa pode pedir além dos ficheiros. */
export interface PedidoDeReconciliacao {
  /** AAAA-MM-DD; sem ela, o fim do último extrato. */
  readonly referencia?: string;
  /** Uma subconta da 12; sem ela, a sugerida para o IBAN. */
  readonly conta?: string;
}

/** A demonstração tem uma só empresa: a do SAF-T (R15). */
const EMPRESA = 'demonstracao';

type MovimentoDaDemo = Movimento & DaEmpresaEConta & { readonly id: string };
type LinhaDaDemo = LinhaDaConta & DaEmpresaEConta & { readonly id: string };
type ExtratoParaJuntar = ExtratoDaConta & { readonly indice: number };
type Aceite = EmparelhamentoAceite<MovimentoDaDemo, LinhaDaDemo> & {
  readonly tipo: EmparelhamentoDaDemonstracao['tipo'];
};

/** AAAA-MM-DD. */
export const dataIso = ({ ano, mes, dia }: DataCivil): string =>
  `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;

function lerReferencia(texto: string): DataCivil {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto.trim());
  try {
    if (partes === null) throw new RangeError('formato');
    const [ano, mes, dia] = partes.slice(1).map((p) => Number.parseInt(p, 10));
    return criarDataCivil(ano ?? 0, mes ?? 0, dia ?? 0);
  } catch {
    throw new ErroDemonstracao(
      'referencia-invalida',
      'A data de referência tem de ser uma data que existe, no formato AAAA-MM-DD.',
    );
  }
}

const idDoMovimento = (extrato: number, posicao: number): string =>
  `e${extrato + 1}m${posicao + 1}`;

const normalizarIban = (iban: string): string => iban.replace(/\s+/g, '').toUpperCase();

/** R15: todos os extratos têm de ser da mesma conta (o mesmo IBAN, quando o dizem). */
function conferirMesmaConta(extratos: readonly ExtratoCarregado[]): string | undefined {
  const ibans = new Set(
    extratos.flatMap(({ lido }) =>
      lido.metadados.iban === undefined ? [] : [normalizarIban(lido.metadados.iban)],
    ),
  );
  if (ibans.size > 1) {
    throw new ErroDemonstracao(
      'contas-diferentes',
      'Os extratos são de contas diferentes (IBAN diferentes): carregue só os extratos de uma conta.',
    );
  }
  return [...ibans][0];
}

/** Os movimentos de um extrato no modelo de domínio (R5), com o id da resposta. */
function paraJuntar({ ficheiro, lido }: ExtratoCarregado, indice: number): ExtratoParaJuntar {
  if (lido.periodo === undefined) {
    throw new ErroDemonstracao(
      'extrato-invalido',
      `O extrato ${ficheiro} não tem datas: não sei que período cobre.`,
    );
  }
  if (lido.saldoInicial === undefined) {
    throw new ErroDemonstracao(
      'extrato-invalido',
      `O extrato ${ficheiro} não tem saldo inicial, e não o consegui deduzir.`,
    );
  }
  const saldoFinal = lido.saldoFinal?.valor ?? verificarExtrato(lido).saldoFinalCalculado;
  return {
    nome: ficheiro,
    periodo: lido.periodo,
    saldoInicial: lido.saldoInicial.valor,
    saldoFinal,
    movimentos: lido.movimentos.map(paraMovimento),
    indice,
  };
}

const RAZOES_DA_CONTA = {
  numeroDeConta: 'o nome tem algarismos do IBAN',
  banco: 'o nome tem o nome do banco',
  saldo: 'o saldo da contabilidade é igual ao do banco',
} as const;

function textoDaSugestao(sugestao: SugestaoDeConta, conta: ContaSaft): string {
  const nome = `${conta.id} (${conta.descricao})`;
  if (sugestao.origem === 'unica') return `Usei a conta ${nome}, a única subconta da 12 no SAF-T.`;
  const razoes =
    sugestao.pontuacoes
      .find((p) => p.conta === conta.id)
      ?.razoes.map((r) => RAZOES_DA_CONTA[r.tipo])
      .join(', ') ?? '';
  if (sugestao.conta === undefined) {
    return `Não consegui escolher a conta 12 com certeza; usei a ${nome}${razoes === '' ? '' : `, porque ${razoes}`}. Confirme ou escolha outra.`;
  }
  return `Usei a conta ${nome}, sugerida para o IBAN do extrato porque ${razoes}. Confirme ou escolha outra.`;
}

interface ContaEscolhida {
  readonly conta: ContaSaft;
  readonly sugerida: boolean;
  readonly aviso?: AvisoDaDemonstracao;
}

function contaPedida(candidatas: readonly ContaSaft[], pedida: string): ContaSaft {
  const conta = candidatas.find((c) => c.id === pedida.trim());
  if (conta === undefined) {
    throw new ErroDemonstracao(
      'conta-desconhecida',
      `A conta ${pedida.trim()} não é uma subconta da 12 que recebe lançamentos neste SAF-T.`,
    );
  }
  return conta;
}

/** A conta pedida, se é uma subconta da 12 do SAF-T; senão, a sugerida para o IBAN. */
function escolherConta(
  saft: SaftLido,
  pedida: string | undefined,
  extrato: { readonly iban: string | undefined; readonly banco: string | undefined },
  saldoBanco: Cents | undefined,
  referencia: DataCivil,
): ContaEscolhida {
  const candidatas = saft.saft.contas.filter((c) => c.folha && c.id.startsWith('12'));
  if (pedida !== undefined) return { conta: contaPedida(candidatas, pedida), sugerida: false };
  const [primeira] = candidatas;
  if (primeira === undefined) {
    throw new ErroDemonstracao(
      'conta-desconhecida',
      'O SAF-T não tem nenhuma subconta da 12 (depósitos à ordem) que receba lançamentos.',
    );
  }
  const saldos = new Map(
    candidatas.map((c) => [c.id, saldoContabilidadeEm(c, saft.lancamentos, referencia)]),
  );
  const sugestao = sugerirConta(
    { empresa: EMPRESA, iban: extrato.iban ?? '', ...(extrato.banco && { banco: extrato.banco }) },
    candidatas.map((c) => ({ empresa: EMPRESA, id: c.id, nome: c.descricao })),
    { banco: saldoBanco, contas: saldos },
  );
  const id = sugestao.conta ?? sugestao.pontuacoes[0]?.conta;
  // Há candidatas, e a sugestão é sempre uma delas.
  const conta = candidatas.find((c) => c.id === id) ?? primeira;
  const tipo = sugestao.conta === undefined ? 'conta-por-confirmar' : 'conta-sugerida';
  return {
    conta,
    sugerida: true,
    aviso: { origem: 'conta', tipo, texto: textoDaSugestao(sugestao, conta) },
  };
}

/**
 * R6, R7: os pares exatos (R2) e, ⚠️ só na demonstração, os prováveis e os grupos (ver o
 * cabeçalho). Cada elemento entra num só emparelhamento.
 */
function emparelhar(
  movimentos: readonly MovimentoDaDemo[],
  linhas: readonly LinhaDaDemo[],
  conta: string,
): { readonly aceites: readonly Aceite[]; readonly limiteAtingido: boolean } {
  const listas = { empresa: EMPRESA, conta };
  const umParaUm = emparelharUmParaUm({ ...listas, movimentos, linhas });
  const usados = new Set<MovimentoDaDemo | LinhaDaDemo>();
  const aceites: Aceite[] = [];
  for (const par of [...umParaUm.aceitesPeloSistema, ...umParaUm.sugeridos]) {
    if (usados.has(par.movimento) || usados.has(par.linha)) continue;
    usados.add(par.movimento).add(par.linha);
    aceites.push({ tipo: 'um-para-um', movimentos: [par.movimento], linhas: [par.linha] });
  }
  const grupos = emparelharVariosParaUm({
    ...listas,
    movimentos: movimentos.filter((m) => !usados.has(m)),
    linhas: linhas.filter((l) => !usados.has(l)),
  });
  for (const grupo of grupos.sugeridos) {
    aceites.push({ tipo: 'varios-para-um', movimentos: grupo.movimentos, linhas: grupo.linhas });
  }
  return { aceites, limiteAtingido: grupos.limiteAtingido };
}

const plural = (n: number, um: string, varios: string): string => (n === 1 ? um : varios);

function avisosDoExtrato({ lido, modo }: ExtratoCarregado): AvisoDaDemonstracao[] {
  const avisos: AvisoDaDemonstracao[] = lido.avisos.map((texto) => ({
    origem: 'extrato',
    tipo: 'leitura',
    texto,
  }));
  if (modo === 'ocr' || modo === 'texto-e-ocr') {
    avisos.push({
      origem: 'extrato',
      tipo: 'leitura-ocr',
      texto:
        'Este extrato foi lido por OCR (reconhecimento da imagem): confirme os valores com o original.',
    });
  }
  const verificacao = verificarExtrato(lido);
  for (const aviso of verificacao.avisos) {
    avisos.push({ origem: 'extrato', tipo: aviso.tipo, texto: aviso.texto });
  }
  const erros = verificacao.linhasComErro.length;
  if (erros > 0) {
    avisos.push({
      origem: 'extrato',
      tipo: 'cadeia-de-saldos',
      texto: `${plural(erros, '1 linha', `${erros} linhas`)} onde o saldo anterior mais ou menos o montante não dá o saldo do extrato: confirme com o original.`,
    });
  }
  return avisos;
}

function extratoDaResposta(carregado: ExtratoCarregado, indice: number): ExtratoDaDemonstracao {
  const { lido } = carregado;
  // Já confirmados em `paraJuntar`.
  const periodo = lido.periodo as NonNullable<typeof lido.periodo>;
  const saldoInicial = lido.saldoInicial?.valor ?? 0;
  return {
    ficheiro: carregado.ficheiro,
    formato: carregado.formato,
    ...(lido.metadados.banco !== undefined && { banco: lido.metadados.banco }),
    ...(lido.metadados.iban !== undefined && { iban: lido.metadados.iban }),
    inicio: dataIso(periodo.inicio),
    fim: dataIso(periodo.fim),
    saldoInicial,
    saldoFinal: lido.saldoFinal?.valor ?? verificarExtrato(lido).saldoFinalCalculado,
    movimentos: lido.movimentos.map((lidoMov, posicao) => {
      const movimento = paraMovimento(lidoMov);
      return {
        id: idDoMovimento(indice, posicao),
        data: dataIso(movimento.data),
        dataValor: dataIso(movimento.dataValor),
        valor: movimento.valor,
        descritivo: movimento.descritivo,
      };
    }),
    avisos: avisosDoExtrato(carregado),
  };
}

/** O MT940 de cada extrato lido de PDF, para importar no Primavera (#84); um nome repetido leva `_2`. */
function mt940DosPdf(extratos: readonly ExtratoCarregado[]): {
  readonly ficheiros: FicheiroDaDemonstracao[];
  readonly avisos: AvisoDaDemonstracao[];
} {
  const ficheiros: FicheiroDaDemonstracao[] = [];
  const avisos: AvisoDaDemonstracao[] = [];
  const vistos = new Map<string, number>();
  for (const { ficheiro, formato, lido } of extratos) {
    if (formato !== 'pdf') continue;
    try {
      const escrito = escreverMt940(lido);
      const nome = nomeFicheiroMt940(lido);
      const vezes = (vistos.get(nome) ?? 0) + 1;
      vistos.set(nome, vezes);
      ficheiros.push({
        nome: vezes === 1 ? nome : nome.replace(/\.txt$/, `_${vezes}.txt`),
        conteudo: escrito.texto,
      });
      for (const texto of escrito.avisos) avisos.push({ origem: 'extrato', tipo: 'mt940', texto });
    } catch (erro) {
      if (!(erro instanceof ErroMt940)) throw erro;
      const texto = `Não escrevi o MT940 de ${ficheiro}: ${mensagemDe(erro)}`;
      avisos.push({ origem: 'extrato', tipo: 'mt940', texto });
    }
  }
  return { ficheiros, avisos };
}

type MapaDaDemo = MapaDeReconciliacao<MovimentoDaDemo, LinhaDaDemo>;

/** As sugestões (sinal trocado, valor próximo, duplicado) de cada pendente, pelo id. */
function sugestoesPorPendente(
  mapa: MapaDaDemo,
  aceites: readonly Aceite[],
  daConta: DaEmpresaEConta,
): ReadonlyMap<string, SugestaoDaDemonstracao[]> {
  const sugestoes = sugerirParaPendentes(
    { ...daConta, banco: mapa.pendentes.banco, contabilidade: mapa.pendentes.contabilidade },
    aceites.flatMap((a) => a.linhas),
  );
  const porId = new Map<string, SugestaoDaDemonstracao[]>();
  const ligar = (id: string, sugestao: SugestaoDaDemonstracao): void => {
    porId.set(id, [...(porId.get(id) ?? []), sugestao]);
  };
  for (const s of sugestoes) {
    if (s.tipo === 'duplicado') {
      const linhas = [s.linha.id, s.gemea.id];
      ligar(s.linha.id, { tipo: s.tipo, texto: s.texto, movimentos: [], linhas });
    } else {
      const sugestao = {
        tipo: s.tipo,
        texto: s.texto,
        movimentos: [s.movimento.id],
        linhas: [s.linha.id],
      };
      ligar(s.movimento.id, sugestao);
      ligar(s.linha.id, sugestao);
    }
  }
  return porId;
}

/** Os pendentes do banco, da contabilidade e do período anterior, com as notas e as sugestões. */
function pendentesDaResposta(
  pendentes: MapaDaDemo['pendentes'],
  sugestoesDe: ReadonlyMap<string, SugestaoDaDemonstracao[]>,
): PendenteDaDemonstracao[] {
  const pendente = (
    lado: PendenteDaDemonstracao['lado'],
    id: string,
    nota: NotaDoPendente | undefined,
    { provavel = false, anterior = false } = {},
  ): PendenteDaDemonstracao => ({
    lado,
    id,
    ...(nota !== undefined && { nota: { tipo: nota.tipo, texto: nota.texto } }),
    provavel,
    anterior,
    sugestoes: sugestoesDe.get(id) ?? [],
  });
  return [
    ...pendentes.banco.map((p) => pendente('banco', p.movimento.id, p.nota)),
    ...pendentes.contabilidade.map((p) =>
      pendente('contabilidade', p.linha.id, p.nota, { provavel: p.provavel === true }),
    ),
    ...pendentes.anteriores.map((p) =>
      'linha' in p
        ? pendente('contabilidade', p.linha.id, p.nota, { anterior: true })
        : pendente('banco', p.movimento.id, p.nota, { provavel: true, anterior: true }),
    ),
  ];
}

const AVISO_LIMITE_ATINGIDO: AvisoDaDemonstracao = Object.freeze({
  origem: 'reconciliacao',
  tipo: 'limite-atingido',
  texto:
    'A procura de pagamentos agrupados parou no limite de tentativas: pode haver grupos por encontrar.',
});

/** Os avisos da sequência de extratos (corte, incompleta) e da continuidade entre eles (R4). */
const avisosDaSequencia = (
  ...listas: readonly (readonly { readonly tipo: string; readonly texto: string }[])[]
): AvisoDaDemonstracao[] =>
  listas.flat().map(({ tipo, texto }) => ({ origem: 'extrato', tipo, texto }));

/** A sequência contínua de extratos até à data de referência (a pedida ou o fim do último), junta. */
function sequenciaDoPedido(carregados: readonly ExtratoCarregado[], pedida: string | undefined) {
  const todos = carregados.map(paraJuntar);
  const sequencia = sequenciaContinua(
    todos,
    pedida === undefined ? undefined : lerReferencia(pedida),
  );
  const { inicio, referencia } = sequencia;
  if (inicio === undefined || referencia === undefined) {
    throw new ErroDemonstracao('extratos-em-falta', 'Carregue pelo menos um extrato com datas.');
  }
  if (compararDatas(referencia, inicio) < 0) {
    throw new ErroDemonstracao(
      'referencia-invalida',
      `A data de referência (${formatarData(referencia)}) é antes do primeiro extrato (${formatarData(inicio)}).`,
    );
  }
  const juntos = juntarExtratos(sequencia.extratos);
  // Há um início, por isso há um primeiro extrato; a referência não é antes dele.
  const saldoBancoAbertura = (juntos.extratos[0] as ExtratoParaJuntar).saldoInicial;
  const saldoBanco = saldoBancoEm(juntos, referencia) ?? saldoBancoAbertura;
  // Os avisos de continuidade (R4) são de todos os extratos, também dos que a sequência cortou.
  const continuidade = juntarExtratos(todos).avisos;
  return { sequencia, juntos, continuidade, inicio, referencia, saldoBancoAbertura, saldoBanco };
}

/**
 * R2, R10: o mapa com o que provavelmente explica a diferença de abertura (se houver explicação), e
 * o texto dessa diferença, quando não é zero.
 */
function comAbertura(
  mapaInicial: MapaDaDemo,
  dados: DadosDaAbertura<MovimentoDaDemo, LinhaDaDemo>,
): { readonly mapa: MapaDaDemo; readonly abertura?: { diferenca: Cents; texto: string } } {
  const explicacao = explicarDiferencaDeAbertura(mapaInicial, dados);
  const mapa = explicacao?.mapa ?? mapaInicial;
  const diferenca = diferencaDeAbertura(mapaInicial, dados);
  if (diferenca === 0) return { mapa };
  return {
    mapa,
    abertura: { diferenca, texto: textoDaAbertura(diferenca, dados.periodo.inicio, explicacao) },
  };
}

const totaisDoMapa = (mapa: MapaDaDemo): MapaDaDemonstracao => ({
  saldoBanco: mapa.saldoBanco,
  saldoContab: mapa.saldoContab,
  pendContabD: mapa.pendContabD,
  pendContabC: mapa.pendContabC,
  pendBancoC: mapa.pendBancoC,
  pendBancoD: mapa.pendBancoD,
  saldoCalculado: mapa.saldoCalculado,
  diferenca: mapa.diferenca,
  reconciliado: mapa.reconciliado,
  nPendentes: mapa.nPendentes,
});

const anoFiscal = ({ saft }: SaftLido, referencia: DataCivil): number =>
  saft.cabecalho.exercicio ?? referencia.ano;

/**
 * A reconciliação bancária a uma data, de um SAF-T e dos extratos de uma conta, já lidos. Dá
 * `ErroDemonstracao` com os códigos do contrato (`contas-diferentes`, `conta-desconhecida`,
 * `referencia-invalida`, `extrato-invalido`).
 */
export function reconciliar(
  saftLido: SaftLido,
  carregados: readonly ExtratoCarregado[],
  pedido: PedidoDeReconciliacao = {},
): RespostaReconciliacaoDemonstracao {
  const iban = conferirMesmaConta(carregados);
  const banco = carregados.find(({ lido }) => lido.metadados.banco !== undefined)?.lido.metadados
    .banco;
  const { sequencia, juntos, continuidade, inicio, referencia, saldoBancoAbertura, saldoBanco } =
    sequenciaDoPedido(carregados, pedido.referencia);

  const escolha = escolherConta(saftLido, pedido.conta, { iban, banco }, saldoBanco, referencia);
  const { conta } = escolha;
  const daConta = { empresa: EMPRESA, conta: conta.id };

  const movimentos: MovimentoDaDemo[] = juntos.movimentos.map(
    ({ movimento, extrato, posicao }) => ({
      ...movimento,
      ...daConta,
      id: idDoMovimento((juntos.extratos[extrato] as ExtratoParaJuntar).indice, posicao),
    }),
  );
  const linhas: LinhaDaDemo[] = linhasDaConta(
    saftLido.lancamentos,
    conta.id,
    janelaDeProcura(inicio, referencia),
  ).map((linha, i) => ({ ...linha, ...daConta, id: `l${i + 1}` }));

  const { aceites, limiteAtingido } = emparelhar(movimentos, linhas, conta.id);
  const periodo = { inicio, referencia };
  const emparelhamento = { movimentos, linhas, aceites };
  const pendentes = classificarPendentes(emparelhamento, periodo);
  const saldoContab = saldoContabilidadeEm(conta, saftLido.lancamentos, referencia);
  const { mapa, abertura } = comAbertura(
    mapaDeReconciliacao({ saldoBanco, saldoContab }, pendentes),
    {
      emparelhamento,
      periodo,
      saldoContabAbertura: saldoContabilidadeEm(conta, saftLido.lancamentos, diaAnterior(inicio)),
      saldoBancoAbertura,
    },
  );

  const sugestoesDe = sugestoesPorPendente(mapa, aceites, daConta);
  const avisos = [
    ...[escolha.aviso].filter((a) => a !== undefined),
    ...avisosDaSequencia(sequencia.avisos, continuidade),
    ...avisosDaContabilidade(saftLido.lancamentos, conta.id, periodo).map((a) => ({
      origem: 'saft' as const,
      tipo: a.tipo,
      texto: a.texto,
    })),
    ...[AVISO_LIMITE_ATINGIDO].filter(() => limiteAtingido),
  ];
  const mt940 = mt940DosPdf(carregados);
  avisos.push(...mt940.avisos);

  return {
    empresa: {
      nome: saftLido.saft.cabecalho.empresa,
      anoFiscal: anoFiscal(saftLido, referencia),
    },
    conta: { codigo: conta.id, descricao: conta.descricao, sugerida: escolha.sugerida },
    referencia: dataIso(referencia),
    extratos: carregados.map(extratoDaResposta),
    linhas: linhas.map((l) => ({
      id: l.id,
      data: dataIso(l.data),
      valor: l.valor,
      descricao: l.descricao,
      diario: l.diario,
      numeroDocumento: l.numeroDocumento,
    })),
    emparelhamentos: aceites.map((a) => ({
      tipo: a.tipo,
      movimentos: a.movimentos.map((m) => m.id),
      linhas: a.linhas.map((l) => l.id),
    })),
    pendentes: pendentesDaResposta(mapa.pendentes, sugestoesDe),
    mapa: totaisDoMapa(mapa),
    ...(abertura !== undefined && { abertura }),
    mt940: mt940.ficheiros,
    avisos,
  };
}

function textoDaAbertura(
  diferenca: Cents,
  inicio: DataCivil,
  explicacao: ReturnType<typeof explicarDiferencaDeAbertura> | undefined,
): string {
  const valor = formatar(diferenca);
  const data = formatarData(inicio);
  if (explicacao === undefined) {
    return `No início do período (${data}), a contabilidade e o banco diferem ${valor} além dos pendentes conhecidos, e não encontrei o que o explica.`;
  }
  const n = explicacao.itens.length;
  return explicacao.procura === 'contabilidade'
    ? `A diferença de ${valor} no início do período explica-se provavelmente por ${plural(n, '1 lançamento', `${n} lançamentos`)} de antes de ${data} ainda por movimentar no banco. Confirme ${plural(n, 'o', 'os')} pendente${plural(n, '', 's')} marcado${plural(n, '', 's')} como provável.`
    : `A diferença de ${valor} no início do período explica-se provavelmente por ${plural(n, '1 movimento', `${n} movimentos`)} do banco que regulariza${plural(n, '', 'm')} pendentes de antes de ${data}. Confirme-${plural(n, 'o', 'os')}.`;
}
