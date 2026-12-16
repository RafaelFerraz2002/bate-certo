// Portado da app Gabinete 1.10.30: app/parser.js (parseDateTok, validMD, fullDate, MONTHS,
// resolveDates). Mudanças: sem `new Date()` (o ano por omissão vem de quem chama, do relógio
// injetado; sem ano possível, dá erro em vez de usar o ano atual, que era um erro da app); sem
// alterar as linhas (devolve um resultado novo, em vez de apagar `r.dates` e escrever nas linhas);
// datas em `DataCivil` (#64), por isso uma data que não existe no calendário (30/02) descarta-se como
// as outras datas inválidas, em vez de passar; constantes com nome; a condição da DDMM «fraca» que
// comparava os algarismos da palavra com os da data sai, porque era sempre verdadeira. Desvios
// (erros da app; #128): o AAAA-MMDD com um dia e um mês possíveis vem antes do DDMM-AAAA (na app, o
// DDMM-AAAA apanhava o AAAA-MMDD, que nunca se lia); o DDMM-AAAA impossível lê-se como na app; as
// datas que não existem não contam para a ordem dia/mês, para a posição do ano curto nem para o ano
// de referência; com uma só data lida, na coluna da data-valor (ou depois de outra que se
// descartou), o lançamento preenche-se com ela e fica `dataPreenchida`; as janelas somam os meses com
// o ano certo (na app, na passagem do ano ficavam mais curtas); o período deduzido não acaba antes do
// início do cabeçalho, nem começa depois do fim.
//
// As datas de um extrato em PDF (#76): cada palavra lê-se sozinha (`lerDataExtrato`), e depois as
// datas das linhas resolvem-se em conjunto (`resolverDatas`): a ordem dia/mês e o ano das datas
// curtas, o lançamento e a data-valor, e as datas em falta ou fora de ordem.

import {
  compararDatas,
  criarDataCivil,
  normalizarTexto,
  type DataCivil,
  type MovimentoLido,
  type PeriodoExtrato,
} from '@bate-certo/dominio';

/**
 * ⚠️ Constantes provisórias da leitura das datas, copiadas da app Gabinete 1.10.30 (app/parser.js,
 * parseDateTok, MONTHS e resolveDates).
 */
export const DATAS_EXTRATO = Object.freeze({
  /** AAAAMMDD (sem separadores) só é uma data com o ano entre estes dois (exclusive). */
  anoSemSeparadores: Object.freeze({ acimaDe: 1990, abaixoDe: 2100 }),
  /** O ano de 2 algarismos soma-se a este: 26 → 2026. */
  seculoDoAnoCurto: 2000,
  /**
   * A data de lançamento descarta-se fora de [início − 1 mês, fim + 1 mês]. Como na app, o dia fica
   * igual (31/03 menos 1 mês dá «31/02», e a janela começa a 1/03), mas o ano muda com o mês.
   */
  folgaDoLancamentoMeses: 1,
  /** A data-valor tem mais 2 meses de folga para cada lado da janela do lançamento. */
  folgaDaDataValorMeses: 2,
  /** Os meses por extenso, sem acentos, como em «5 DE MARCO DE 2026». */
  meses: Object.freeze({
    JANEIRO: 1,
    FEVEREIRO: 2,
    MARCO: 3,
    ABRIL: 4,
    MAIO: 5,
    JUNHO: 6,
    JULHO: 7,
    AGOSTO: 8,
    SETEMBRO: 9,
    OUTUBRO: 10,
    NOVEMBRO: 11,
    DEZEMBRO: 12,
  }),
});

/**
 * Uma data lida de uma palavra, ainda por resolver:
 * - `completa`: com o ano de 4 algarismos (o dia e o mês ainda não estão validados);
 * - `anoCurto`: três partes `a`-`b`-`c` com o ano de 2 algarismos, que pode ser DD-MM-AA ou AA-MM-DD;
 * - `curta`: duas partes `a`-`b` sem ano, que podem ser dia-mês ou mês-dia; `fraca` se for DDMM
 *   sem separador.
 */
export type DataLida =
  | { readonly tipo: 'completa'; readonly ano: number; readonly mes: number; readonly dia: number }
  | { readonly tipo: 'anoCurto'; readonly a: number; readonly b: number; readonly c: number }
  | { readonly tipo: 'curta'; readonly a: number; readonly b: number; readonly fraca: boolean };

export interface ContextoData {
  /** A palavra está na zona das datas da linha: aceita-se DDMM sem separador. */
  readonly naZonaDasDatas?: boolean;
}

const inteiro = (texto: string | undefined): number => Number.parseInt(texto ?? '', 10);

/** Dia e mês possíveis, sem olhar para o ano (até 31 em qualquer mês), como o `validMD` da app. */
const mesEDiaPossiveis = (mes: number, dia: number): boolean =>
  mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31;

const completa = (ano: number, mes: number, dia: number): DataLida => ({
  tipo: 'completa',
  ano,
  mes,
  dia,
});

type Formato = (texto: string, contexto: ContextoData) => DataLida | null;

/** Um formato de data completa: a expressão e o grupo do ano, do mês e do dia. */
const completaPor =
  (formato: RegExp, ano: number, mes: number, dia: number): Formato =>
  (t) => {
    const m = formato.exec(t);
    return m ? completa(inteiro(m[ano]), inteiro(m[mes]), inteiro(m[dia])) : null;
  };

/** O formato, só quando dá uma data completa com um dia e um mês possíveis. */
const comDiaEMesPossiveis =
  (formato: Formato): Formato =>
  (t, contexto) => {
    const data = formato(t, contexto);
    return data?.tipo === 'completa' && !mesEDiaPossiveis(data.mes, data.dia) ? null : data;
  };

/** AAAAMMDD ou AAAA-MMDD, com o ano entre 1990 e 2100 (exclusive). */
const anoSemSeparadores: Formato = (t) => {
  const m = /^(\d{4})[-/.:]?(\d{2})(\d{2})$/.exec(t);
  const ano = inteiro(m?.[1]);
  const { acimaDe, abaixoDe } = DATAS_EXTRATO.anoSemSeparadores;
  return m && ano > acimaDe && ano < abaixoDe ? completa(ano, inteiro(m[2]), inteiro(m[3])) : null;
};

/** Os formatos, pela ordem da app (menos o AAAA-MMDD possível, #128): o primeiro que servir ganha. */
const FORMATOS: readonly Formato[] = [
  completaPor(/^(\d{4})[-/.:](\d{1,2})[-/.:](\d{1,2})$/, 1, 2, 3),
  completaPor(/^(\d{1,2})[-/.:](\d{1,2})[-/.:](\d{4})$/, 3, 2, 1),
  (t) => {
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/.exec(t);
    if (!m) return null;
    const [a, b, c] = [inteiro(m[1]), inteiro(m[2]), inteiro(m[3])];
    return mesEDiaPossiveis(b, a) || mesEDiaPossiveis(b, c) ? { tipo: 'anoCurto', a, b, c } : null;
  },
  // Com um dia e um mês possíveis, o AAAA-MMDD vem antes do DDMM-AAAA: «2012-1203» é 3/12/2012.
  comDiaEMesPossiveis(anoSemSeparadores),
  // «0503-2026» é 5/03/2026. Com o dia ou o mês impossível, lê-se como na app e descarta-se depois,
  // no seu lugar entre as datas da linha («3113-2026» antes de uma data-valor, #128).
  completaPor(/^(\d{2})(\d{2})[-/.:](\d{4})$/, 3, 2, 1),
  anoSemSeparadores,
  (t) => {
    const m = /^(\d{1,2})[-/.:,](\d{2})$/.exec(t);
    return m ? { tipo: 'curta', a: inteiro(m[1]), b: inteiro(m[2]), fraca: false } : null;
  },
  (t, contexto) => {
    const m = contexto.naZonaDasDatas ? /^(\d{2})(\d{2})$/.exec(t) : null;
    return m ? { tipo: 'curta', a: inteiro(m[1]), b: inteiro(m[2]), fraca: true } : null;
  },
  (t) => {
    const m = /^(\d{1,2})\s+DE\s+([A-Z]+)\s+DE\s+(\d{4})$/.exec(normalizarTexto(t));
    const mes = DATAS_EXTRATO.meses[(m?.[2] ?? '') as keyof typeof DATAS_EXTRATO.meses];
    return m && mes ? completa(inteiro(m[3]), mes, inteiro(m[1])) : null;
  },
];

/**
 * ⚠️ Lê uma data de uma palavra (ou de «5 DE MARCO DE 2026»), sem a pontuação à volta: AAAA-MM-DD,
 * DD-MM-AAAA, DD-MM-AA ou AA-MM-DD, DDMM-AAAA, AAAAMMDD ou AAAA-MMDD (ano entre 1990 e 2100), curtas
 * D-MM, DD.MM ou DD,MM, DDMM (só na zona das datas) e D DE MÊS DE AAAA. Devolve `null` se não for.
 * Possível nos dois, o AAAA-MMDD ganha ao DDMM-AAAA («2012-1203» é 3/12/2012; «0503-2026», 5/03/2026).
 */
export function lerDataExtrato(texto: string, contexto: ContextoData = {}): DataLida | null {
  const semPontuacao = texto.replace(/^\D+/, '').replace(/\D+$/, '');
  for (const formato of FORMATOS) {
    const data = formato(semPontuacao, contexto);
    if (data) return data;
  }
  return null;
}

/** Uma data lida e o centro da palavra na linha (o x, para a escolher pelas colunas). */
export interface DataNaLinha {
  readonly data: DataLida;
  readonly x: number;
}

export interface LinhaComDatas {
  /** As datas da zona das datas da linha, da esquerda para a direita. */
  readonly datas: readonly DataNaLinha[];
  /** O x das colunas «data de lançamento» e «data-valor» do cabeçalho, se se encontraram. */
  readonly colunasDasDatas?: { readonly lancamento: number; readonly valor: number };
}

/** O período que o cabeçalho do extrato diz, se o diz. */
export type PeriodoDoCabecalho = Partial<PeriodoExtrato>;

export interface OpcoesDatas {
  /** O ano a usar quando o extrato não diz nenhum: o ano do relógio injetado (ADR-005). */
  readonly anoPorOmissao?: number;
}

/** As datas de um movimento lido; `dataPreenchida` se a de lançamento não se leu ou não servia. */
export type DatasDaLinha = Pick<MovimentoLido, 'dataLancamento' | 'dataValor' | 'dataPreenchida'>;

export interface PeriodoResolvido {
  /** O do cabeçalho ou, sem ele, a data de lançamento mais antiga (e a mais recente). */
  readonly inicio?: DataCivil;
  readonly fim?: DataCivil;
  readonly inicioDeduzido: boolean;
  readonly fimDeduzido: boolean;
}

export interface DatasResolvidas {
  /** Uma por linha recebida, pela mesma ordem. */
  readonly linhas: readonly DatasDaLinha[];
  readonly periodo: PeriodoResolvido;
}

/** O extrato não diz o ano e não há ano por omissão. */
export class ErroDatasExtrato extends Error {
  override readonly name = 'ErroDatasExtrato';
}

/** O número AAAAMMDD de uma data, como na app (para as janelas). */
const chave = (data: DataCivil): number => data.ano * 10_000 + data.mes * 100 + data.dia;

/**
 * O número AAAAMMDD da data com `meses` a mais (ou a menos), com o mesmo dia, como na app, mas com o
 * ano certo na passagem do ano (na app, 1/01/2026 menos 1 mês dava 2026-00-01).
 */
function chaveMaisMeses(data: DataCivil, meses: number): number {
  const total = data.ano * 12 + data.mes - 1 + meses;
  const ano = Math.floor(total / 12);
  return chave({ ano, mes: total - ano * 12 + 1, dia: data.dia });
}

/** Um ano bissexto, para saber se o dia existe no mês em algum ano (29/02 existe). */
const ANO_BISSEXTO = 2000;

/** A data, se existir no calendário (as regras são as da `DataCivil`). */
export function dataCivilSeExistir(ano: number, mes: number, dia: number): DataCivil | null {
  try {
    return criarDataCivil(ano, mes, dia);
  } catch {
    return null;
  }
}

/**
 * ⚠️ Mês primeiro (MM-DD) nas datas curtas se mais datas ficam dentro do período assim do que como
 * DD-MM. Só contam as datas que existem (em algum ano); num período de mais de 2 meses, qualquer mês
 * conta; no empate, dia primeiro.
 */
function mesPrimeiro(linhas: readonly LinhaComDatas[], periodo: PeriodoDoCabecalho): boolean {
  const { inicio, fim } = periodo;
  const noPeriodo = (mes: number, dia: number): boolean =>
    mesEDiaPossiveis(mes, dia) &&
    dataCivilSeExistir(ANO_BISSEXTO, mes, dia) !== null &&
    (!inicio ||
      !fim ||
      mes === inicio.mes ||
      mes === fim.mes ||
      (fim.mes - inicio.mes + 12) % 12 > 1);
  let diaMes = 0;
  let mesDia = 0;
  for (const { data } of linhas.flatMap((l) => l.datas)) {
    if (data.tipo !== 'curta') continue;
    if (noPeriodo(data.b, data.a)) diaMes++;
    if (noPeriodo(data.a, data.b)) mesDia++;
  }
  return mesDia > diaMes;
}

/** A data de ano curto existe lida como AA-MM-DD ou como DD-MM-AA. */
const anoCurtoExiste = ({ a, b, c }: { a: number; b: number; c: number }): boolean =>
  dataCivilSeExistir(DATAS_EXTRATO.seculoDoAnoCurto + a, b, c) !== null ||
  dataCivilSeExistir(DATAS_EXTRATO.seculoDoAnoCurto + c, b, a) !== null;

/**
 * ⚠️ Ano de 2 algarismos: AA-MM-DD se a 1.ª parte varia menos do que a 3.ª; senão, DD-MM-AA. Só contam
 * as datas que existem lidas de uma das duas maneiras.
 */
function anoCurtoPrimeiro(linhas: readonly LinhaComDatas[]): boolean {
  const curtas = linhas
    .flatMap((l) => l.datas.map((d) => d.data))
    .filter((d) => d.tipo === 'anoCurto')
    .filter(anoCurtoExiste);
  return new Set(curtas.map((d) => d.a)).size < new Set(curtas.map((d) => d.c)).size;
}

type DiaMesAno = Omit<Extract<DataLida, { tipo: 'completa' }>, 'tipo'>;

/**
 * O ano mais frequente nas datas completas que existem (no empate, o menor), como o ano de referência
 * da app.
 */
function anoMaisFrequente(completas: readonly DiaMesAno[]): number | undefined {
  const contagem = new Map<number, number>();
  for (const { ano, mes, dia } of completas) {
    if (dataCivilSeExistir(ano, mes, dia)) contagem.set(ano, (contagem.get(ano) ?? 0) + 1);
  }
  const [primeiro] = [...contagem].sort(([anoA, a], [anoB, b]) => b - a || anoA - anoB);
  return primeiro?.[0] || undefined;
}

/** Tudo o que é igual para todas as linhas do extrato. */
interface Contexto {
  readonly periodo: PeriodoDoCabecalho;
  readonly mesPrimeiro: boolean;
  readonly anoCurtoPrimeiro: boolean;
  /** O ano de referência; dá erro se o extrato não o disser e não houver ano por omissão. */
  readonly anoDeReferencia: () => number;
}

function completaDe(data: DataLida, anoCurtoPrimeiro: boolean): DiaMesAno | null {
  if (data.tipo === 'completa') return data;
  if (data.tipo === 'curta') return null;
  const seculo = DATAS_EXTRATO.seculoDoAnoCurto;
  return anoCurtoPrimeiro
    ? { ano: seculo + data.a, mes: data.b, dia: data.c }
    : { ano: seculo + data.c, mes: data.b, dia: data.a };
}

/** ⚠️ O ano de uma data curta: pelo período (que pode atravessar o ano) ou o de referência. */
function anoDaCurta(mes: number, contexto: Contexto): number {
  const { inicio, fim } = contexto.periodo;
  if (inicio && fim && inicio.ano !== fim.ano) return mes >= inicio.mes ? inicio.ano : fim.ano;
  return inicio ? inicio.ano : contexto.anoDeReferencia();
}

/**
 * ⚠️ A data com o ano resolvido, ou `null` se não existir. Uma data completa de outro ano passa ao
 * ano de referência, menos dezembro do ano anterior e janeiro do seguinte.
 */
function resolverData(data: DataLida, contexto: Contexto): DataCivil | null {
  if (data.tipo === 'curta') {
    const [mes, dia] = contexto.mesPrimeiro ? [data.a, data.b] : [data.b, data.a];
    return dataCivilSeExistir(anoDaCurta(mes, contexto), mes, dia);
  }
  const lida = completaDe(data, contexto.anoCurtoPrimeiro);
  if (!lida) return null;
  const { ano, mes, dia } = lida;
  const referencia = contexto.anoDeReferencia();
  const vizinha = (ano === referencia - 1 && mes === 12) || (ano === referencia + 1 && mes === 1);
  return dataCivilSeExistir(ano === referencia || vizinha ? ano : referencia, mes, dia);
}

interface Janela {
  readonly de: number;
  readonly ate: number;
}

const naJanela = (data: DataCivil, janela: Janela): boolean =>
  chave(data) >= janela.de && chave(data) <= janela.ate;

/** ⚠️ As janelas do lançamento e da data-valor, em números AAAAMMDD, como na app. */
function janelas(periodo: PeriodoDoCabecalho): { lancamento: Janela; valor: Janela } {
  const janela = (meses: number): Janela => ({
    de: periodo.inicio ? chaveMaisMeses(periodo.inicio, -meses) : Number.NEGATIVE_INFINITY,
    ate: periodo.fim ? chaveMaisMeses(periodo.fim, meses) : Number.POSITIVE_INFINITY,
  });
  const { folgaDoLancamentoMeses, folgaDaDataValorMeses } = DATAS_EXTRATO;
  return {
    lancamento: janela(folgaDoLancamentoMeses),
    valor: janela(folgaDoLancamentoMeses + folgaDaDataValorMeses),
  };
}

/** Uma data resolvida da linha, com o x e a posição entre as datas lidas da linha. */
interface DataResolvida {
  readonly data: DataCivil;
  readonly x: number;
  readonly posicao: number;
}

/**
 * Uma data sozinha é a data-valor se estiver mais perto da coluna dela ou, sem colunas, se não for
 * a 1.ª data lida da linha (a de antes descartou-se).
 */
const eDataValor = (
  { x, posicao }: DataResolvida,
  colunas: LinhaComDatas['colunasDasDatas'],
): boolean =>
  colunas ? Math.abs(x - colunas.valor) < Math.abs(x - colunas.lancamento) : posicao > 0;

type DuasDatas = [DataCivil | undefined, DataCivil | undefined];

/** Com duas ou mais datas, o lançamento e a data-valor pelas colunas, se forem datas diferentes. */
function pelasColunas(
  datas: readonly DataResolvida[],
  colunas: LinhaComDatas['colunasDasDatas'],
): DuasDatas | null {
  if (datas.length < 2 || !colunas) return null;
  // No empate, fica a mais à esquerda.
  const maisPerto = (x: number): DataResolvida =>
    datas.reduce((melhor, d) => (Math.abs(d.x - x) < Math.abs(melhor.x - x) ? d : melhor));
  const lancamento = maisPerto(colunas.lancamento);
  const valor = maisPerto(colunas.valor);
  return lancamento !== valor ? [lancamento.data, valor.data] : null;
}

/**
 * O lançamento e a data-valor: pelas colunas do cabeçalho, ou a 1.ª e a 2.ª data. Uma data sozinha
 * serve as duas, menos se for a data-valor: aí o lançamento fica por preencher.
 */
function escolherDatas(
  datas: readonly DataResolvida[],
  colunas: LinhaComDatas['colunasDasDatas'],
): DuasDatas {
  const [primeira, segunda] = datas;
  const porColunas = pelasColunas(datas, colunas);
  if (porColunas) return porColunas;
  if (primeira && !segunda && eDataValor(primeira, colunas)) return [undefined, primeira.data];
  return [primeira?.data, (segunda ?? primeira)?.data];
}

/**
 * ⚠️ As datas de cada linha, uma a uma: as que saem da janela descartam-se; sem lançamento, fica a
 * data-valor ou a do movimento anterior (ou o início do período), com `dataPreenchida`.
 */
function datasDasLinhas(linhas: readonly LinhaComDatas[], contexto: Contexto): DatasDaLinha[] {
  const { lancamento: janelaLancamento, valor: janelaValor } = janelas(contexto.periodo);
  let anterior = contexto.periodo.inicio;
  return linhas.map((linha) => {
    const datas = linha.datas.flatMap(({ data, x }, posicao) => {
      const resolvida = resolverData(data, contexto);
      return resolvida ? [{ data: resolvida, x, posicao }] : [];
    });
    let [lancamento, valor] = escolherDatas(datas, linha.colunasDasDatas);
    if (lancamento && !naJanela(lancamento, janelaLancamento)) lancamento = undefined;
    if (valor && !naJanela(valor, janelaValor)) valor = undefined;
    const dataPreenchida = !lancamento;
    lancamento ??= valor ?? anterior ?? criarDataCivil(contexto.anoDeReferencia(), 1, 1);
    anterior = lancamento;
    return { dataLancamento: lancamento, dataValor: valor ?? lancamento, dataPreenchida };
  });
}

/** ⚠️ Uma data isolada fora de ordem (erro do OCR) passa à do movimento anterior. */
function corrigirForaDeOrdem(linhas: readonly DatasDaLinha[]): DatasDaLinha[] {
  const corrigidas = [...linhas];
  for (let i = 1; i < corrigidas.length; i++) {
    const antes = corrigidas[i - 1];
    const esta = corrigidas[i];
    const depois = corrigidas[i + 1];
    if (!antes || !esta) continue;
    const a = antes.dataLancamento;
    const b = esta.dataLancamento;
    const isolada = !depois || compararDatas(depois.dataLancamento, a) >= 0;
    if (compararDatas(b, a) < 0 && isolada) {
      const dataValor = compararDatas(esta.dataValor, b) === 0 ? a : esta.dataValor;
      corrigidas[i] = { dataLancamento: a, dataValor, dataPreenchida: true };
    }
  }
  return corrigidas;
}

const maisCedo = (a: DataCivil, b: DataCivil | undefined): DataCivil =>
  b && compararDatas(b, a) < 0 ? b : a;
const maisTarde = (a: DataCivil, b: DataCivil | undefined): DataCivil =>
  b && compararDatas(b, a) > 0 ? b : a;

/**
 * O período do cabeçalho; o que faltar deduz-se das datas de lançamento, sem acabar antes do início
 * do cabeçalho nem começar depois do fim.
 */
function periodoResolvido(
  periodo: PeriodoDoCabecalho,
  linhas: readonly DatasDaLinha[],
): PeriodoResolvido {
  const ordenadas = linhas.map((l) => l.dataLancamento).sort(compararDatas);
  const [primeira] = ordenadas;
  const ultima = ordenadas.at(-1);
  const inicio = periodo.inicio ?? (primeira && maisCedo(primeira, periodo.fim));
  const fim = periodo.fim ?? (ultima && maisTarde(ultima, periodo.inicio));
  return {
    ...(inicio && { inicio }),
    ...(fim && { fim }),
    inicioDeduzido: !periodo.inicio && inicio !== undefined,
    fimDeduzido: !periodo.fim && fim !== undefined,
  };
}

/**
 * ⚠️ Resolve as datas das linhas de um extrato, pelas regras da app: a ordem dia/mês das datas
 * curtas pelo período; o ano de 2 algarismos pela parte que varia menos; o ano de referência (o mais
 * frequente nas datas completas, ou o do fim do período, ou o do início, ou `anoPorOmissao`); o
 * lançamento e a data-valor pelas colunas; as datas fora da janela descartam-se; as que faltam e as
 * isoladas fora de ordem passam à do movimento anterior. Sem período no cabeçalho, deduz-o.
 *
 * Dá `ErroDatasExtrato` se precisar do ano e o extrato não o disser nem houver `anoPorOmissao`.
 */
export function resolverDatas(
  linhas: readonly LinhaComDatas[],
  periodo: PeriodoDoCabecalho,
  opcoes: OpcoesDatas = {},
): DatasResolvidas {
  const anoCurto = anoCurtoPrimeiro(linhas);
  const completas = linhas
    .flatMap((l) => l.datas)
    .flatMap(({ data }) => completaDe(data, anoCurto) ?? []);
  const ano =
    anoMaisFrequente(completas) ?? periodo.fim?.ano ?? periodo.inicio?.ano ?? opcoes.anoPorOmissao;
  // Só dá erro se alguma data precisar do ano.
  const anoDeReferencia = (): number => {
    if (ano === undefined) {
      throw new ErroDatasExtrato(
        'Falta o ano do extrato: não há datas com ano, nem período, nem ano por omissão.',
      );
    }
    return ano;
  };
  const contexto: Contexto = {
    periodo,
    mesPrimeiro: mesPrimeiro(linhas, periodo),
    anoCurtoPrimeiro: anoCurto,
    anoDeReferencia,
  };
  const resolvidas = corrigirForaDeOrdem(datasDasLinhas(linhas, contexto));
  return { linhas: resolvidas, periodo: periodoResolvido(periodo, resolvidas) };
}
