// Portado da app Gabinete 1.10.30: app/template.html (porMes) e app/db.js (cobertura). Mudanças:
// funções puras, fora da interface e da base de dados; uma conta de cada vez (a app agrupava pelo
// IBAN); a continuidade vem de juntarExtratos (#87) e não se repete aqui; Cents; datas civis de
// comum; os avisos levam o tipo e o extrato, além do texto (sem o fim do IBAN, que a app juntava).
// Desvios à app (onde a app contraria o modelo de domínio, ganha o modelo):
// - R10 e R4: o saldo final de cada mês é o saldo inicial mais os movimentos do mês (a app tomava o
//   saldo do último movimento do mês pela ordem do extrato, que só dá o mesmo com os movimentos por
//   ordem de data);
// - R4: um movimento com a data fora dos meses dos extratos cancela a conta (a app perdia-o).

import { somar, type Cents } from '@bate-certo/dinheiro';

import {
  compararDatas,
  criarDataCivil,
  diasEntre,
  fimDoMes,
  formatarData,
  type DataCivil,
} from '../comum/index.ts';
import type { Movimento, PeriodoExtrato } from './extrato-lido.ts';
import {
  juntarExtratos,
  type AvisoContinuidade,
  type ExtratoComPeriodo,
  type ExtratoDaConta,
} from './juntar-extratos.ts';
import type { EstadoExtrato } from './verificar-extrato.ts';

/** Um extrato de uma conta, com o que a verificação (#84) diz dele. */
export interface ExtratoParaDividir extends ExtratoDaConta {
  /** ⚠️ Provisório (como a app): só os extratos exportáveis se dividem por mês. */
  readonly exportavel: boolean;
}

/** O pedaço dos extratos de uma conta que cai num mês: um extrato por mês (um MT940 na app). */
export interface ExtratoDoMes {
  readonly ano: number;
  /** De 1 (janeiro) a 12 (dezembro). */
  readonly mes: number;
  /** `AAAA-MM`, como o nome do ficheiro na app. */
  readonly nome: string;
  /** ⚠️ Provisório (como a app): o número do extrato é o do mês. */
  readonly numeroExtrato: string;
  /** Os dias dos extratos dentro do mês. */
  readonly periodo: PeriodoExtrato;
  /** Os extratos não cobrem o mês todo (só no primeiro e no último mês). */
  readonly parcial: boolean;
  /** O saldo final do mês anterior (no primeiro mês, o saldo inicial do primeiro extrato). */
  readonly saldoInicial: Cents;
  /** O saldo inicial mais os movimentos do mês. */
  readonly saldoFinal: Cents;
  /** R10: os movimentos com a data de lançamento no mês, pela ordem dos extratos. */
  readonly movimentos: readonly Movimento[];
}

/**
 * ⚠️ Provisório (como a app, menos `movimentoForaDosMeses`): porque é que a conta não se dividiu,
 * por causa de um extrato.
 * - `sobreposicao`: começa antes do fim do anterior e acaba depois dele;
 * - `falta`: há dias entre o anterior e ele que nenhum extrato cobre;
 * - `saldo`: o saldo inicial não é o saldo final do anterior;
 * - `movimentoForaDosMeses`: tem um movimento com a data fora dos meses dos extratos (R4: não se perde).
 */
export type MotivoCancelamento = 'sobreposicao' | 'falta' | 'saldo' | 'movimentoForaDosMeses';

/** ⚠️ Provisório (como a app): o que a pessoa deve saber da divisão. O texto é em português. */
export type AvisoDivisao =
  | {
      readonly tipo: 'naoExportaveis';
      readonly extratos: readonly string[];
      readonly texto: string;
    }
  | { readonly tipo: 'semPeriodo'; readonly extrato: string; readonly texto: string }
  | { readonly tipo: 'ignorado'; readonly extrato: string; readonly texto: string }
  | {
      readonly tipo: 'cancelada';
      readonly motivo: MotivoCancelamento;
      readonly extrato: string;
      readonly texto: string;
    };

export interface DivisaoPorMes {
  /** Os meses, do primeiro ao último; vazio se a conta foi cancelada. */
  readonly meses: readonly ExtratoDoMes[];
  /** Houve um problema na sequência dos extratos (o aviso `cancelada` diz qual). */
  readonly cancelada: boolean;
  readonly avisos: readonly AvisoDivisao[];
}

/** Um mês como um número só (o ano vezes 12 mais o mês a partir do zero), para contar meses. */
const numeroDoMes = ({ ano, mes }: DataCivil): number => ano * 12 + mes - 1;

const primeiroDiaDoMes = (numero: number): DataCivil =>
  criarDataCivil(Math.floor(numero / 12), (numero % 12) + 1, 1);

const maisCedo = (a: DataCivil, b: DataCivil): DataCivil => (compararDatas(a, b) <= 0 ? a : b);
const maisTarde = (a: DataCivil, b: DataCivil): DataCivil => (compararDatas(a, b) >= 0 ? a : b);

/** Os dias de `periodo` dentro do mês `numero`: o início fica depois do fim se não tem nenhum. */
function cortarAoMes(periodo: PeriodoExtrato, numero: number): PeriodoExtrato {
  const primeiro = primeiroDiaDoMes(numero);
  return Object.freeze({
    inicio: maisTarde(periodo.inicio, primeiro),
    fim: maisCedo(periodo.fim, fimDoMes(primeiro)),
  });
}

/** Os meses de `periodo`, cada um com o número e os dias de `periodo` dentro dele. */
function* mesesDe(periodo: PeriodoExtrato): Generator<{ numero: number; doMes: PeriodoExtrato }> {
  for (let numero = numeroDoMes(periodo.inicio); numero <= numeroDoMes(periodo.fim); numero++) {
    yield { numero, doMes: cortarAoMes(periodo, numero) };
  }
}

function cancelada(motivo: MotivoCancelamento, extrato: string, texto: string): AvisoDivisao {
  return Object.freeze({ tipo: 'cancelada', motivo, extrato, texto });
}

type AvisoQueCancela = Exclude<AvisoContinuidade, { readonly tipo: 'repetido' }>;

/** ⚠️ Provisório: os textos da app (mais curtos do que os de `juntarExtratos`, de propósito). */
const TEXTO_DO_CANCELAMENTO: Readonly<
  Record<AvisoQueCancela['tipo'], (extrato: string) => string>
> = {
  sobreposicao: (extrato) => `${extrato} sobrepõe-se ao extrato anterior: retire um deles.`,
  falta: (extrato) => `Falta o extrato entre o anterior e ${extrato}.`,
  saldo: (extrato) =>
    `O saldo inicial de ${extrato} não continua o anterior (ou falta um extrato pelo meio).`,
};

/**
 * Os extratos que se usam, pela ordem de `juntarExtratos`: cada um acaba depois do anterior. Um
 * extrato coberto pelos anteriores fica de fora; um que não continua o anterior cancela a conta
 * (`undefined`). Acrescenta os avisos a `avisos`.
 */
function extratosUsados(
  extratos: readonly ExtratoParaDividir[],
  avisos: AvisoDivisao[],
): readonly ExtratoComPeriodo[] | undefined {
  const juntos = juntarExtratos(extratos);
  const usados: ExtratoComPeriodo[] = [];
  for (const [posicao, extrato] of juntos.extratos.entries()) {
    const ultimo = usados.at(-1);
    if (ultimo !== undefined && compararDatas(extrato.periodo.fim, ultimo.periodo.fim) <= 0) {
      const texto = `${extrato.nome}: período já coberto por outro extrato. Fica de fora.`;
      avisos.push(Object.freeze({ tipo: 'ignorado', extrato: extrato.nome, texto }));
      continue;
    }
    // Um extrato que não está coberto pelos anteriores nunca repete o período de um deles; numa
    // sobreposição parcial, o aviso da sobreposição vem antes do do saldo.
    const problema = juntos.avisos.find(
      (aviso): aviso is AvisoQueCancela => aviso.seguinte === posicao && aviso.tipo !== 'repetido',
    );
    if (problema !== undefined) {
      const texto = TEXTO_DO_CANCELAMENTO[problema.tipo](extrato.nome);
      avisos.push(cancelada(problema.tipo, extrato.nome, texto));
      return undefined;
    }
    usados.push(extrato);
  }
  return usados;
}

/**
 * Os movimentos de cada mês do `periodo`, pelo número do mês. Se um movimento cai fora dos meses,
 * acrescenta o aviso e dá `undefined`.
 */
function movimentosPorMes(
  usados: readonly ExtratoComPeriodo[],
  periodo: PeriodoExtrato,
  avisos: AvisoDivisao[],
): Map<number, Movimento[]> | undefined {
  const primeiro = numeroDoMes(periodo.inicio);
  const ultimo = numeroDoMes(periodo.fim);
  const porMes = new Map<number, Movimento[]>();
  for (const extrato of usados) {
    for (const movimento of extrato.movimentos) {
      const numero = numeroDoMes(movimento.data);
      if (numero < primeiro || numero > ultimo) {
        const texto = `${extrato.nome} tem um movimento de ${formatarData(movimento.data)}, fora dos meses dos extratos.`;
        avisos.push(cancelada('movimentoForaDosMeses', extrato.nome, texto));
        return undefined;
      }
      const doMes = porMes.get(numero) ?? [];
      doMes.push(movimento);
      porMes.set(numero, doMes);
    }
  }
  return porMes;
}

/** Os avisos dos extratos que ficam de fora antes de se juntarem: os não exportáveis e os sem período. */
function avisosDeEntrada(extratos: readonly ExtratoParaDividir[]): AvisoDivisao[] {
  const avisos: AvisoDivisao[] = [];
  const naoExportaveis = extratos.filter((e) => !e.exportavel).map((e) => e.nome);
  if (naoExportaveis.length > 0) {
    const texto = `${naoExportaveis.length} extrato(s) que não se podem exportar ficaram de fora.`;
    avisos.push(
      Object.freeze({ tipo: 'naoExportaveis', extratos: Object.freeze(naoExportaveis), texto }),
    );
  }
  for (const { nome, periodo, exportavel } of extratos) {
    if (exportavel && periodo === undefined) {
      const texto = `${nome}: sem período. Fica de fora.`;
      avisos.push(Object.freeze({ tipo: 'semPeriodo', extrato: nome, texto }));
    }
  }
  return avisos;
}

/** Os meses de `periodo`, cada um com os seus movimentos, a abrir com o saldo final do anterior. */
function montarMeses(
  periodo: PeriodoExtrato,
  saldoInicial: Cents,
  porMes: ReadonlyMap<number, Movimento[]>,
): ExtratoDoMes[] {
  const meses: ExtratoDoMes[] = [];
  let saldo = saldoInicial;
  for (const { numero, doMes } of mesesDe(periodo)) {
    const { ano, mes } = doMes.inicio;
    const movimentos = Object.freeze(porMes.get(numero) ?? []);
    const saldoFinal = somar([saldo, ...movimentos.map((m) => m.valor)]);
    meses.push(
      Object.freeze({
        ano,
        mes,
        nome: `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}`,
        numeroExtrato: String(mes),
        periodo: doMes,
        parcial: doMes.inicio.dia !== 1 || doMes.fim.dia !== fimDoMes(doMes.fim).dia,
        saldoInicial: saldo,
        saldoFinal,
        movimentos,
      }),
    );
    saldo = saldoFinal;
  }
  return meses;
}

/**
 * ⚠️ Provisório (como a app, com os desvios do cabeçalho): divide os extratos de uma conta por mês
 * de calendário (R10). Só os exportáveis contam. Juntam-se com `juntarExtratos`: um extrato coberto
 * pelos anteriores fica de fora; uma sobreposição parcial, uma falta ou um saldo inicial que não
 * continua cancelam a conta (não sai nenhum mês). Cada movimento vai para o mês da sua data de
 * lançamento (R10: não da data-valor), e cada mês abre com o saldo final do anterior.
 */
export function dividirPorMes(extratosDaConta: readonly ExtratoParaDividir[]): DivisaoPorMes {
  const avisos = avisosDeEntrada(extratosDaConta);
  const resultado = (meses: readonly ExtratoDoMes[], cancelou: boolean): DivisaoPorMes =>
    Object.freeze({
      meses: Object.freeze(meses),
      cancelada: cancelou,
      avisos: Object.freeze(avisos),
    });

  const usados = extratosUsados(
    extratosDaConta.filter((e) => e.exportavel),
    avisos,
  );
  if (usados === undefined) return resultado([], true);
  const [inicial] = usados;
  const final = usados.at(-1);
  if (inicial === undefined || final === undefined) return resultado([], false);
  const periodo = { inicio: inicial.periodo.inicio, fim: final.periodo.fim };
  const porMes = movimentosPorMes(usados, periodo, avisos);
  if (porMes === undefined) return resultado([], true);
  return resultado(montarMeses(periodo, inicial.saldoInicial, porMes), false);
}

/**
 * ⚠️ Provisório (como a app): um mês conta como coberto com pelo menos (dias do mês − 3) dias
 * cobertos por extratos.
 */
export const TOLERANCIA_DA_COBERTURA = 3;

/** Um extrato guardado de uma conta, com o estado da verificação (#84). */
export interface ExtratoParaCobertura {
  /** Sem período, o extrato fica de fora. */
  readonly periodo?: PeriodoExtrato;
  readonly estado: EstadoExtrato;
}

export interface CoberturaDoMes {
  readonly ano: number;
  /** De 1 (janeiro) a 12 (dezembro). */
  readonly mes: number;
  /** Os dias do mês que algum extrato que conta cobre (cada dia conta uma vez). */
  readonly diasCobertos: number;
  readonly diasDoMes: number;
  /** ⚠️ Provisório (como a app): `diasCobertos` ≥ `diasDoMes` − `TOLERANCIA_DA_COBERTURA`. */
  readonly coberto: boolean;
}

/** Os períodos unidos onde se sobrepõem, para cada dia contar uma vez. */
function unirPeriodos(periodos: readonly PeriodoExtrato[]): PeriodoExtrato[] {
  const ordenados = periodos
    .filter((p) => compararDatas(p.inicio, p.fim) <= 0)
    .sort((a, b) => compararDatas(a.inicio, b.inicio));
  const unidos: PeriodoExtrato[] = [];
  for (const periodo of ordenados) {
    const ultimo = unidos.at(-1);
    if (ultimo !== undefined && compararDatas(periodo.inicio, ultimo.fim) <= 0) {
      unidos[unidos.length - 1] = {
        inicio: ultimo.inicio,
        fim: maisTarde(ultimo.fim, periodo.fim),
      };
    } else {
      unidos.push(periodo);
    }
  }
  return unidos;
}

/**
 * ⚠️ Provisório (como a app): os dias cobertos em cada mês, do mês do primeiro início ao mês do
 * último fim dos extratos com período (os meses sem extrato aparecem com zero dias). Os extratos
 * `nao_confere` não cobrem nenhum dia, mas o seu período conta para os meses que aparecem.
 */
export function coberturaPorMes(
  extratos: readonly ExtratoParaCobertura[],
): readonly CoberturaDoMes[] {
  const periodos = extratos.flatMap(({ periodo }) => (periodo === undefined ? [] : [periodo]));
  const contam = extratos.flatMap(({ periodo, estado }) =>
    periodo === undefined || estado === 'nao_confere' ? [] : [periodo],
  );
  const cobertos = new Map<number, number>();
  for (const periodo of unirPeriodos(contam)) {
    for (const { numero, doMes } of mesesDe(periodo)) {
      cobertos.set(numero, (cobertos.get(numero) ?? 0) + diasEntre(doMes.inicio, doMes.fim) + 1);
    }
  }
  const primeiro = Math.min(...periodos.map((p) => numeroDoMes(p.inicio)));
  const ultimo = Math.max(...periodos.map((p) => numeroDoMes(p.fim)));
  const meses: CoberturaDoMes[] = [];
  for (let numero = primeiro; numero <= ultimo; numero++) {
    const { ano, mes, dia: diasDoMes } = fimDoMes(primeiroDiaDoMes(numero));
    const diasCobertos = cobertos.get(numero) ?? 0;
    const coberto = diasCobertos >= diasDoMes - TOLERANCIA_DA_COBERTURA;
    meses.push(Object.freeze({ ano, mes, diasCobertos, diasDoMes, coberto }));
  }
  return Object.freeze(meses);
}
