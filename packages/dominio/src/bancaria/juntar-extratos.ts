// Portado da app Gabinete 1.10.30: app/recengine.js (mergeBank e o cálculo da sequência contínua em
// reconcile) e app/template.html (a continuidade de renderBatch). Mudanças: uma só função de
// continuidade em vez de três (a divisão por mês e a reconciliação usam esta); Cents; datas civis de
// comum; os avisos levam o tipo e os extratos a que se referem, além do texto. Onde mergeBank e
// renderBatch diferem, fica a precedência de renderBatch: o mesmo período só dá "extrato repetido?",
// e um buraco só dá a falta (mergeBank juntava-lhes o aviso de sobreposição e o do saldo).

import { formatar, somar, type Cents } from '@bate-certo/dinheiro';

import {
  compararDatas,
  diaAnterior,
  diasEntre,
  diaSeguinte,
  type DataCivil,
} from '../comum/index.ts';
import type { Movimento, PeriodoExtrato } from './extrato-lido.ts';

/**
 * ⚠️ Provisório (como a app): os dias que podem ir do fim de um extrato ao início do seguinte sem
 * faltar nenhum. Com 1, o seguinte começa no dia a seguir ao fim do anterior.
 */
export const INTERVALO_MAXIMO_ENTRE_EXTRATOS = 1;

/** Um extrato de uma conta, pronto a juntar com os outros da mesma conta. */
export interface ExtratoDaConta {
  /** Como o extrato aparece nos avisos (por exemplo, o nome do ficheiro). */
  readonly nome: string;
  /** Sem período, o extrato fica de fora (como na app). */
  readonly periodo?: PeriodoExtrato;
  /** O saldo antes do primeiro movimento. */
  readonly saldoInicial: Cents;
  /**
   * O saldo depois do último movimento, como o extrato o mostra (o inicial, se não tem movimentos). É
   * este que o saldo inicial do extrato seguinte tem de continuar.
   */
  readonly saldoFinal: Cents;
  /** Pela ordem do extrato. */
  readonly movimentos: readonly Movimento[];
}

/** Um extrato com período: os únicos que se juntam. */
export type ExtratoComPeriodo<E extends ExtratoDaConta = ExtratoDaConta> = E & {
  readonly periodo: PeriodoExtrato;
};

/** Um movimento na sequência dos extratos juntos. */
export interface MovimentoJunto {
  readonly movimento: Movimento;
  /** O saldo depois deste movimento: o saldo inicial do seu extrato mais os movimentos até aqui. */
  readonly saldo: Cents;
  /** A posição do extrato em `ExtratosJuntos.extratos`. */
  readonly extrato: number;
  /** A posição do movimento nos movimentos do seu extrato. */
  readonly posicao: number;
}

interface AvisoEntreExtratos {
  /** As posições dos dois extratos em `ExtratosJuntos.extratos`. */
  readonly anterior: number;
  readonly seguinte: number;
  /** ⚠️ Provisório (como a app): o texto para a pessoa, em português. */
  readonly texto: string;
}

/**
 * ⚠️ Provisório (como a app): o que pode estar mal entre dois extratos seguidos da mesma conta.
 * - `repetido`: os dois têm o mesmo período;
 * - `falta`: há dias, de `de` a `ate`, que nenhum extrato cobre;
 * - `sobreposicao`: o seguinte começa antes de o anterior acabar (os movimentos repetidos não se
 *   tiram aqui: R4, na importação);
 * - `saldo`: o saldo inicial do seguinte não é o saldo final do anterior.
 */
export type AvisoContinuidade =
  | (AvisoEntreExtratos & { readonly tipo: 'repetido' })
  | (AvisoEntreExtratos & {
      readonly tipo: 'falta';
      readonly de: DataCivil;
      readonly ate: DataCivil;
    })
  | (AvisoEntreExtratos & { readonly tipo: 'sobreposicao' })
  | (AvisoEntreExtratos & {
      readonly tipo: 'saldo';
      readonly saldoFinalAnterior: Cents;
      readonly saldoInicial: Cents;
    });

/** Os extratos de uma conta juntos numa sequência. */
export interface ExtratosJuntos<E extends ExtratoDaConta = ExtratoDaConta> {
  /** Os extratos com período, ordenados pelo início (com o mesmo início, pela ordem recebida). */
  readonly extratos: readonly ExtratoComPeriodo<E>[];
  /** Os movimentos de cada extrato, pela ordem dos extratos, com o saldo corrente. */
  readonly movimentos: readonly MovimentoJunto[];
  /** Os avisos de cada passagem de um extrato para o seguinte. */
  readonly avisos: readonly AvisoContinuidade[];
}

/** ⚠️ Provisório (como a app): o aviso de que a sequência contínua não chega ao primeiro extrato. */
export interface AvisoCorte {
  readonly tipo: 'corte';
  /** O dia em que a sequência contínua começa. */
  readonly inicio: DataCivil;
  readonly texto: string;
}

/** Os extratos a usar numa reconciliação a uma data de referência. */
export interface SequenciaContinua<E extends ExtratoDaConta = ExtratoDaConta> {
  /**
   * A sequência contínua de extratos que chega à data de referência, mais os que começam depois
   * dela, ordenados pelo início.
   */
  readonly extratos: readonly ExtratoComPeriodo<E>[];
  /** O início efetivo: o início do primeiro extrato usado. Falta se não há extratos com período. */
  readonly inicio: DataCivil | undefined;
  /** Só quando houve extratos anteriores deixados de fora por uma falta. */
  readonly aviso?: AvisoCorte;
}

const doisAlgarismos = (n: number): string => String(n).padStart(2, '0');

const dataPorExtenso = ({ ano, mes, dia }: DataCivil): string =>
  `${doisAlgarismos(dia)}/${doisAlgarismos(mes)}/${ano}`;

const temPeriodo = <E extends ExtratoDaConta>(extrato: E): extrato is ExtratoComPeriodo<E> =>
  extrato.periodo !== undefined;

/** Os extratos com período, ordenados pelo início; com o mesmo início, fica a ordem recebida. */
function ordenarPorInicio<E extends ExtratoDaConta>(
  extratos: readonly E[],
): ExtratoComPeriodo<E>[] {
  return extratos
    .filter(temPeriodo)
    .sort((a, b) => compararDatas(a.periodo.inicio, b.periodo.inicio));
}

/** Os dias do fim de `anterior` ao início de `seguinte` (1 quando são seguidos). */
const intervalo = (anterior: PeriodoExtrato, seguinte: PeriodoExtrato): number =>
  diasEntre(anterior.fim, seguinte.inicio);

/** Os avisos da passagem de `a` (na posição `i`) para `b` (na posição `i + 1`). */
function avisosEntre(a: ExtratoComPeriodo, b: ExtratoComPeriodo, i: number): AvisoContinuidade[] {
  const posicoes = { anterior: i, seguinte: i + 1 };
  const { periodo: pa } = a;
  const { periodo: pb } = b;
  if (compararDatas(pa.inicio, pb.inicio) === 0 && compararDatas(pa.fim, pb.fim) === 0) {
    const periodo = `${dataPorExtenso(pa.inicio)} a ${dataPorExtenso(pa.fim)}`;
    const texto = `${a.nome} e ${b.nome}: o mesmo período (${periodo}). Extrato repetido?`;
    return [{ tipo: 'repetido', ...posicoes, texto }];
  }
  if (intervalo(pa, pb) > INTERVALO_MAXIMO_ENTRE_EXTRATOS) {
    const de = diaSeguinte(pa.fim);
    const ate = diaAnterior(pb.inicio);
    const texto = `Falta o extrato de ${dataPorExtenso(de)} a ${dataPorExtenso(ate)} (entre ${a.nome} e ${b.nome}).`;
    return [{ tipo: 'falta', ...posicoes, de, ate, texto }];
  }
  const avisos: AvisoContinuidade[] = [];
  if (compararDatas(pb.inicio, pa.fim) <= 0) {
    const texto = `Os extratos ${a.nome} e ${b.nome} sobrepõem-se: confirme que não há movimentos repetidos.`;
    avisos.push({ tipo: 'sobreposicao', ...posicoes, texto });
  }
  if (a.saldoFinal !== b.saldoInicial) {
    const texto = `O saldo inicial de ${b.nome} (${formatar(b.saldoInicial)}) não é igual ao saldo final de ${a.nome} (${formatar(a.saldoFinal)}).`;
    avisos.push({
      tipo: 'saldo',
      ...posicoes,
      saldoFinalAnterior: a.saldoFinal,
      saldoInicial: b.saldoInicial,
      texto,
    });
  }
  return avisos;
}

/**
 * R4 (cadeia de saldos): junta os extratos de uma conta numa sequência, ordenada pelo início, com o
 * saldo corrente de cada movimento e os avisos de continuidade entre extratos seguidos. O saldo
 * corrente recomeça em cada extrato no seu saldo inicial (como a app). Só avisa: não tira os
 * movimentos repetidos das sobreposições.
 */
export function juntarExtratos<E extends ExtratoDaConta>(
  extratosDaConta: readonly E[],
): ExtratosJuntos<E> {
  const extratos = ordenarPorInicio(extratosDaConta);
  const movimentos: MovimentoJunto[] = [];
  const avisos: AvisoContinuidade[] = [];
  extratos.forEach((extrato, i) => {
    const anterior = extratos[i - 1];
    if (anterior !== undefined) avisos.push(...avisosEntre(anterior, extrato, i - 1));
    let saldo = extrato.saldoInicial;
    extrato.movimentos.forEach((movimento, posicao) => {
      saldo = somar([saldo, movimento.valor]);
      movimentos.push(Object.freeze({ movimento, saldo, extrato: i, posicao }));
    });
  });
  return Object.freeze({
    extratos: Object.freeze(extratos),
    movimentos: Object.freeze(movimentos),
    avisos: Object.freeze(avisos.map((aviso) => Object.freeze(aviso))),
  });
}

/**
 * A posição do primeiro extrato da sequência contínua que acaba no último da lista: o extrato a
 * seguir à última falta (0 se não há faltas).
 */
function primeiroDaSequencia(lista: readonly ExtratoComPeriodo[]): number {
  const depoisDeUmaFalta = lista.map((extrato, i) => {
    const anterior = lista[i - 1];
    return (
      anterior !== undefined &&
      intervalo(anterior.periodo, extrato.periodo) > INTERVALO_MAXIMO_ENTRE_EXTRATOS
    );
  });
  return Math.max(depoisDeUmaFalta.lastIndexOf(true), 0);
}

/**
 * ⚠️ Provisório (como a app): os extratos a usar numa reconciliação à `dataReferencia` (por
 * omissão, o fim do extrato que começa por último). Dos extratos que começam até essa data, fica só
 * a sequência contínua que chega a ela: recua-se enquanto cada extrato começar no máximo
 * `INTERVALO_MAXIMO_ENTRE_EXTRATOS` dias depois do fim do anterior (uma sobreposição não corta). Os
 * extratos que começam depois da data entram todos, para se saber o que ficou regularizado depois.
 * Se a sequência for cortada, avisa em que dia começa a reconciliação.
 */
export function sequenciaContinua<E extends ExtratoDaConta>(
  extratos: readonly E[],
  dataReferencia?: DataCivil,
): SequenciaContinua<E> {
  const ordenados = ordenarPorInicio(extratos);
  const referencia = dataReferencia ?? ordenados.at(-1)?.periodo.fim;
  if (referencia === undefined)
    return Object.freeze({ extratos: Object.freeze([]), inicio: undefined });

  const ateADataDeReferencia = ordenados.filter(
    (e) => compararDatas(e.periodo.inicio, referencia) <= 0,
  );
  const depois = ordenados.filter((e) => compararDatas(e.periodo.inicio, referencia) > 0);
  const primeiro = primeiroDaSequencia(ateADataDeReferencia);
  const usados = [...ateADataDeReferencia.slice(primeiro), ...depois];
  const inicio = usados[0]?.periodo.inicio;
  if (primeiro === 0 || inicio === undefined) {
    return Object.freeze({ extratos: Object.freeze(usados), inicio });
  }
  const texto = `Por haver extratos em falta, a reconciliação começa em ${dataPorExtenso(inicio)}.`;
  return Object.freeze({
    extratos: Object.freeze(usados),
    inicio,
    aviso: Object.freeze({ tipo: 'corte' as const, inicio, texto }),
  });
}
