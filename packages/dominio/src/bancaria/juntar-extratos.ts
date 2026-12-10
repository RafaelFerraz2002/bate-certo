// Portado da app Gabinete 1.10.30: app/recengine.js (mergeBank e o cálculo da sequência contínua em
// reconcile) e app/template.html (a continuidade de renderBatch). Mudanças: uma só função de
// continuidade em vez de três (a divisão por mês e a reconciliação usam esta); Cents; datas civis de
// comum; os avisos levam o tipo e os extratos a que se referem, além do texto. Onde mergeBank e
// renderBatch diferem, fica a precedência de renderBatch: o mesmo período só dá "extrato repetido?",
// e um buraco só dá a falta (mergeBank juntava-lhes o aviso de sobreposição e o do saldo).
// Desvios à app (erro da app; decisão do dono, 2026-12-10, no #87):
// - cada extrato compara-se com o que, antes dele, cobre até mais tarde, e não só com o anterior na
//   ordem do início: um extrato contido noutro não dá falta nem aviso de saldo falsos, nem corta a
//   sequência; o saldo confere-se com o extrato que acaba no dia antes (se houver); a ordem é pelo
//   início, depois pelo fim (o mais longo primeiro) e pelo nome, para o resultado não depender da
//   ordem em que os ficheiros chegam;
// - a data de referência por omissão é o maior fim coberto (a app usava o fim do extrato que começa
//   por último);
// - se os extratos não chegam à data de referência, há o aviso `incompleta` (a app não dizia nada).

import { formatar, somar, type Cents } from '@bate-certo/dinheiro';

import {
  compararDatas,
  criarDataCivil,
  diaAnterior,
  diasEntre,
  diaSeguinte,
  formatarData,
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
  /**
   * As posições dos dois extratos em `ExtratosJuntos.extratos`. O `anterior` é o extrato com que o
   * `seguinte` se compara: no `repetido`, o que vem logo antes; nos outros, o que, antes do
   * `seguinte`, cobre até mais tarde.
   */
  readonly anterior: number;
  readonly seguinte: number;
  /** ⚠️ Provisório (como a app): o texto para a pessoa, em português. */
  readonly texto: string;
}

/**
 * ⚠️ Provisório (como a app): o que pode estar mal na passagem para um extrato da mesma conta.
 * - `repetido`: tem o mesmo período que o extrato anterior;
 * - `falta`: há dias, de `de` a `ate`, que nenhum extrato cobre;
 * - `sobreposicao`: começa antes do maior fim já coberto, ou nesse mesmo dia, ou está dentro de um
 *   extrato anterior (os movimentos repetidos não se tiram aqui: R4, na importação);
 * - `saldo`: o saldo inicial não é o saldo final do extrato que vem antes dele na cadeia: o que acaba
 *   no dia antes de ele começar; sem esse, numa sobreposição parcial, o que cobre até mais tarde
 *   (como a app); num extrato contido noutro, sem nenhum que acabe no dia antes, não se confere.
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
  /**
   * Os extratos com período, ordenados pelo início; com o mesmo início, primeiro o que acaba mais
   * tarde; com o mesmo período, pelo nome, pelos saldos inicial e final e pelos movimentos.
   */
  readonly extratos: readonly ExtratoComPeriodo<E>[];
  /** Os movimentos de cada extrato, pela ordem dos extratos, com o saldo corrente. */
  readonly movimentos: readonly MovimentoJunto[];
  /** Os avisos de cada passagem de um extrato para o seguinte. */
  readonly avisos: readonly AvisoContinuidade[];
}

/** ⚠️ Provisório (como a app): a sequência contínua não chega ao primeiro extrato. */
export interface AvisoCorte {
  readonly tipo: 'corte';
  /** O dia em que a sequência contínua começa. */
  readonly inicio: DataCivil;
  readonly texto: string;
}

/** ⚠️ Provisório (decisão do dono, #87): os extratos não chegam à data de referência. */
export interface AvisoIncompleta {
  readonly tipo: 'incompleta';
  readonly referencia: DataCivil;
  /** O último dia coberto pelos extratos que começam até à data; falta se não há nenhum. */
  readonly ultimoDiaCoberto: DataCivil | undefined;
  readonly texto: string;
}

export type AvisoSequencia = AvisoCorte | AvisoIncompleta;

/** Os extratos a usar numa reconciliação a uma data de referência. */
export interface SequenciaContinua<E extends ExtratoDaConta = ExtratoDaConta> {
  /**
   * A sequência contínua de extratos que chega à data de referência, mais os que começam depois
   * dela, pela ordem de `juntarExtratos`.
   */
  readonly extratos: readonly ExtratoComPeriodo<E>[];
  /** O início efetivo: o início do primeiro extrato usado. Falta se não há extratos com período. */
  readonly inicio: DataCivil | undefined;
  /** A data de referência usada (a recebida ou, por omissão, o maior fim coberto). */
  readonly referencia: DataCivil | undefined;
  /** O corte (houve extratos deixados de fora por uma falta) e a sequência incompleta. */
  readonly avisos: readonly AvisoSequencia[];
}

const temPeriodo = <E extends ExtratoDaConta>(extrato: E): extrato is ExtratoComPeriodo<E> =>
  extrato.periodo !== undefined;

/** Negativo, zero ou positivo, como no `sort`, para textos e números. */
function comparar<T extends string | number>(a: T, b: T): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Compara dois movimentos pela data, a data-valor, o valor e o descritivo. */
const compararMovimento = (a: Movimento, b: Movimento): number =>
  compararDatas(a.data, b.data) ||
  compararDatas(a.dataValor, b.dataValor) ||
  comparar(a.valor, b.valor) ||
  comparar(a.descritivo, b.descritivo);

/**
 * Compara as listas de movimentos, movimento a movimento; se uma começa pela outra, a mais curta vem
 * primeiro.
 */
function compararMovimentos(a: readonly Movimento[], b: readonly Movimento[]): number {
  for (const [i, movimento] of a.entries()) {
    const outro = b[i];
    if (outro === undefined) break;
    const diferenca = compararMovimento(movimento, outro);
    if (diferenca !== 0) return diferenca;
  }
  return comparar(a.length, b.length);
}

/**
 * Os extratos com período, ordenados pelo início; com o mesmo início, primeiro o que acaba mais
 * tarde (o que contém o outro); com o mesmo período, pelo nome, pelos saldos inicial e final e pelos
 * movimentos. Assim o resultado não depende da ordem em que os extratos chegam (dois extratos iguais
 * em tudo isto são o mesmo, por qualquer ordem).
 */
function ordenarExtratos<E extends ExtratoDaConta>(extratos: readonly E[]): ExtratoComPeriodo<E>[] {
  return extratos
    .filter(temPeriodo)
    .sort(
      (a, b) =>
        compararDatas(a.periodo.inicio, b.periodo.inicio) ||
        compararDatas(b.periodo.fim, a.periodo.fim) ||
        comparar(a.nome, b.nome) ||
        comparar(a.saldoInicial, b.saldoInicial) ||
        comparar(a.saldoFinal, b.saldoFinal) ||
        compararMovimentos(a.movimentos, b.movimentos),
    );
}

/**
 * A regra da falta, num só sítio: o `seguinte` começa mais de `INTERVALO_MAXIMO_ENTRE_EXTRATOS` dias
 * depois do fim do `anterior` (uma sobreposição nunca é falta).
 */
const haFalta = (anterior: PeriodoExtrato, seguinte: PeriodoExtrato): boolean =>
  diasEntre(anterior.fim, seguinte.inicio) > INTERVALO_MAXIMO_ENTRE_EXTRATOS;

/** O maior fim dos extratos, ou `undefined` se não há nenhum. */
function maiorFim(extratos: readonly ExtratoComPeriodo[]): DataCivil | undefined {
  return extratos.reduce<DataCivil | undefined>(
    (maior, { periodo }) =>
      maior === undefined || compararDatas(periodo.fim, maior) > 0 ? periodo.fim : maior,
    undefined,
  );
}

interface Posicionado {
  readonly extrato: ExtratoComPeriodo;
  /** A posição na lista ordenada. */
  readonly posicao: number;
}

/** A passagem para o extrato `seguinte` da lista ordenada. */
interface Passagem {
  /** O extrato que vem logo antes. */
  readonly imediato: Posicionado;
  /** De todos os extratos antes do `seguinte`, o que cobre até mais tarde (o primeiro, se empatam). */
  readonly cobridor: Posicionado;
  /**
   * De todos os extratos antes do `seguinte`, o primeiro que acaba no dia antes de ele começar: o que
   * ele continua na cadeia de saldos, se houver.
   */
  readonly encadeado: Posicionado | undefined;
  readonly seguinte: Posicionado;
}

const chaveDoDia = ({ ano, mes, dia }: DataCivil): string => `${ano}-${mes}-${dia}`;

/** A primeira data que a `DataCivil` aceita: nenhum extrato acaba no dia antes dela. */
const PRIMEIRO_DIA_POSSIVEL = criarDataCivil(1, 1, 1);

/** A chave do dia antes de `data`, ou `undefined` se `data` é a primeira data possível. */
const chaveDoDiaAnterior = (data: DataCivil): string | undefined =>
  compararDatas(data, PRIMEIRO_DIA_POSSIVEL) === 0 ? undefined : chaveDoDia(diaAnterior(data));

/** As passagens de cada extrato da lista ordenada para o seguinte. */
function passagens(extratos: readonly ExtratoComPeriodo[]): Passagem[] {
  const lista: Passagem[] = [];
  /** O primeiro extrato (na lista ordenada) que acaba em cada dia. */
  const acabaNoDia = new Map<string, Posicionado>();
  let anteriores: Pick<Passagem, 'imediato' | 'cobridor'> | undefined;
  extratos.forEach((extrato, posicao) => {
    const seguinte = { extrato, posicao };
    if (anteriores !== undefined) {
      const diaAntes = chaveDoDiaAnterior(extrato.periodo.inicio);
      const encadeado = diaAntes === undefined ? undefined : acabaNoDia.get(diaAntes);
      lista.push({ ...anteriores, encadeado, seguinte });
    }
    const fim = chaveDoDia(extrato.periodo.fim);
    if (!acabaNoDia.has(fim)) acabaNoDia.set(fim, seguinte);
    const cobridor = anteriores?.cobridor;
    const cobreMais =
      cobridor === undefined ||
      compararDatas(extrato.periodo.fim, cobridor.extrato.periodo.fim) > 0;
    anteriores = { imediato: seguinte, cobridor: cobreMais ? seguinte : cobridor };
  });
  return lista;
}

const mesmoPeriodo = (a: PeriodoExtrato, b: PeriodoExtrato): boolean =>
  compararDatas(a.inicio, b.inicio) === 0 && compararDatas(a.fim, b.fim) === 0;

function avisoRepetido(anterior: Posicionado, seguinte: Posicionado): AvisoContinuidade {
  const { periodo } = seguinte.extrato;
  const dias = `${formatarData(periodo.inicio)} a ${formatarData(periodo.fim)}`;
  const texto = `${anterior.extrato.nome} e ${seguinte.extrato.nome}: o mesmo período (${dias}). Extrato repetido?`;
  return Object.freeze({
    tipo: 'repetido',
    anterior: anterior.posicao,
    seguinte: seguinte.posicao,
    texto,
  });
}

function avisoDeFalta(anterior: Posicionado, seguinte: Posicionado): AvisoContinuidade {
  const de = diaSeguinte(anterior.extrato.periodo.fim);
  const ate = diaAnterior(seguinte.extrato.periodo.inicio);
  const texto = `Falta o extrato de ${formatarData(de)} a ${formatarData(ate)} (entre ${anterior.extrato.nome} e ${seguinte.extrato.nome}).`;
  return Object.freeze({
    tipo: 'falta',
    anterior: anterior.posicao,
    seguinte: seguinte.posicao,
    de,
    ate,
    texto,
  });
}

function avisoDeSaldo(anterior: Posicionado, seguinte: Posicionado): AvisoContinuidade {
  const { nome: nomeAnterior, saldoFinal } = anterior.extrato;
  const { nome, saldoInicial } = seguinte.extrato;
  const texto = `O saldo inicial de ${nome} (${formatar(saldoInicial)}) não é igual ao saldo final de ${nomeAnterior} (${formatar(saldoFinal)}).`;
  return Object.freeze({
    tipo: 'saldo',
    anterior: anterior.posicao,
    seguinte: seguinte.posicao,
    saldoFinalAnterior: saldoFinal,
    saldoInicial,
    texto,
  });
}

/**
 * O extrato com que se confere o saldo inicial do `seguinte`: o que acaba no dia antes de ele
 * começar; sem esse, numa sobreposição parcial, o que cobre até mais tarde (como a app); num extrato
 * contido noutro, nenhum (o saldo não se confere: fica para o R4).
 */
function anteriorNaCadeia({ cobridor, encadeado, seguinte }: Passagem): Posicionado | undefined {
  if (encadeado !== undefined) return encadeado;
  const contido = compararDatas(seguinte.extrato.periodo.fim, cobridor.extrato.periodo.fim) <= 0;
  return contido ? undefined : cobridor;
}

/**
 * Os avisos de uma passagem. O repetido vê-se contra o extrato que vem logo antes (com a ordenação,
 * os do mesmo período ficam juntos); a falta e a sobreposição, contra o que cobre até mais tarde; o
 * saldo, contra o anterior na cadeia.
 */
function avisosDaPassagem(passagem: Passagem): AvisoContinuidade[] {
  const { imediato, cobridor, seguinte } = passagem;
  const { periodo } = seguinte.extrato;
  if (mesmoPeriodo(imediato.extrato.periodo, periodo)) return [avisoRepetido(imediato, seguinte)];
  const coberto = cobridor.extrato.periodo;
  if (haFalta(coberto, periodo)) return [avisoDeFalta(cobridor, seguinte)];
  const avisos: AvisoContinuidade[] = [];
  if (compararDatas(periodo.inicio, coberto.fim) <= 0) {
    const texto = `Os extratos ${cobridor.extrato.nome} e ${seguinte.extrato.nome} sobrepõem-se: confirme que não há movimentos repetidos.`;
    avisos.push(
      Object.freeze({
        tipo: 'sobreposicao',
        anterior: cobridor.posicao,
        seguinte: seguinte.posicao,
        texto,
      }),
    );
  }
  const anterior = anteriorNaCadeia(passagem);
  if (anterior !== undefined && anterior.extrato.saldoFinal !== seguinte.extrato.saldoInicial) {
    avisos.push(avisoDeSaldo(anterior, seguinte));
  }
  return avisos;
}

/**
 * R4 (cadeia de saldos): junta os extratos de uma conta numa sequência ordenada, com o saldo
 * corrente de cada movimento e os avisos de continuidade. O saldo corrente recomeça em cada extrato
 * no seu saldo inicial (como a app). Só avisa: não tira os movimentos repetidos das sobreposições.
 */
export function juntarExtratos<E extends ExtratoDaConta>(
  extratosDaConta: readonly E[],
): ExtratosJuntos<E> {
  const extratos = ordenarExtratos(extratosDaConta);
  const movimentos: MovimentoJunto[] = [];
  extratos.forEach((extrato, i) => {
    let saldo = extrato.saldoInicial;
    extrato.movimentos.forEach((movimento, posicao) => {
      saldo = somar([saldo, movimento.valor]);
      movimentos.push(Object.freeze({ movimento, saldo, extrato: i, posicao }));
    });
  });
  return Object.freeze({
    extratos: Object.freeze(extratos),
    movimentos: Object.freeze(movimentos),
    avisos: Object.freeze(passagens(extratos).flatMap(avisosDaPassagem)),
  });
}

/**
 * A posição do primeiro extrato da sequência contínua que acaba no último da lista: o extrato a
 * seguir à última falta (0 se não há faltas).
 */
function primeiroDaSequencia(lista: readonly ExtratoComPeriodo[]): number {
  const comFalta = passagens(lista).filter(({ cobridor, seguinte }) =>
    haFalta(cobridor.extrato.periodo, seguinte.extrato.periodo),
  );
  return comFalta.at(-1)?.seguinte.posicao ?? 0;
}

function avisoDeCorte(inicio: DataCivil): AvisoCorte {
  const texto = `Por haver extratos em falta, a reconciliação começa em ${formatarData(inicio)}.`;
  return Object.freeze({ tipo: 'corte', inicio, texto });
}

function avisoIncompleta(
  referencia: DataCivil,
  ultimoDiaCoberto: DataCivil | undefined,
): AvisoIncompleta {
  const texto =
    ultimoDiaCoberto === undefined
      ? `Não há extratos até ${formatarData(referencia)}.`
      : `Os extratos só chegam a ${formatarData(ultimoDiaCoberto)}: falta o extrato de ${formatarData(diaSeguinte(ultimoDiaCoberto))} a ${formatarData(referencia)}.`;
  return Object.freeze({ tipo: 'incompleta', referencia, ultimoDiaCoberto, texto });
}

/**
 * ⚠️ Provisório (como a app, com os desvios do cabeçalho): os extratos a usar numa reconciliação à
 * `dataReferencia` (por omissão, o maior fim coberto). Dos extratos que começam até essa data, fica
 * só a sequência contínua que chega a ela: recua-se enquanto não houver uma falta (a mesma regra dos
 * avisos de `juntarExtratos`; uma sobreposição ou um extrato contido não cortam). Os extratos que
 * começam depois da data entram todos, para se saber o que ficou regularizado depois. Avisa se a
 * sequência for cortada (em que dia começa a reconciliação) e se não chegar à data.
 */
export function sequenciaContinua<E extends ExtratoDaConta>(
  extratos: readonly E[],
  dataReferencia?: DataCivil,
): SequenciaContinua<E> {
  const ordenados = ordenarExtratos(extratos);
  const referencia = dataReferencia ?? maiorFim(ordenados);
  if (referencia === undefined) {
    const vazio = Object.freeze([]);
    return Object.freeze({ extratos: vazio, inicio: undefined, referencia, avisos: vazio });
  }
  // Os extratos estão ordenados pelo início: os que começam até à data vêm todos antes dos outros.
  const primeiroDepois = ordenados.findIndex(
    (e) => compararDatas(e.periodo.inicio, referencia) > 0,
  );
  const ateADataDeReferencia =
    primeiroDepois === -1 ? ordenados : ordenados.slice(0, primeiroDepois);
  const primeiro = primeiroDaSequencia(ateADataDeReferencia);
  const usados = Object.freeze(ordenados.slice(primeiro));
  const inicio = usados[0]?.periodo.inicio;
  const avisos: AvisoSequencia[] = [];
  if (primeiro > 0 && inicio !== undefined) avisos.push(avisoDeCorte(inicio));
  const ultimoDiaCoberto = maiorFim(ateADataDeReferencia);
  if (ultimoDiaCoberto === undefined || compararDatas(ultimoDiaCoberto, referencia) < 0) {
    avisos.push(avisoIncompleta(referencia, ultimoDiaCoberto));
  }
  return Object.freeze({ extratos: usados, inicio, referencia, avisos: Object.freeze(avisos) });
}
