// Portado da app Gabinete 1.10.30: app/recengine.js (os passos 4 e 5 de reconcile: os pendentes à
// data de referência e os totais do mapa; resumo). Mudanças: funções puras e tipadas; Cents, com a
// soma exata; datas civis de comum; o resultado é estruturado (a nota leva o tipo e a data, além do
// texto) em vez do JSON com os textos cortados; o emparelhamento entra já aceite (R2: os pares do
// sistema e os que uma pessoa confirmou); um elemento em dois emparelhamentos dá erro (R7). As
// regras ficam iguais.

import { cents, somar, type Cents } from '@bate-certo/dinheiro';

import { compararDatas, formatarData, type DataCivil } from '../comum/index.ts';
import type { PeriodoAReconciliar } from './conta-12.ts';

/** O que os pendentes usam de um movimento do banco ou de uma linha da conta 12. */
export interface ElementoPendente {
  readonly data: DataCivil;
  /** R5: positivo, entrou dinheiro; negativo, saiu. */
  readonly valor: Cents;
}

/** Um emparelhamento aceite (R2): vários movimentos e várias linhas; um dos lados pode vir vazio. */
export interface EmparelhamentoAceite<M, L> {
  readonly movimentos: readonly M[];
  readonly linhas: readonly L[];
}

export interface EmparelhamentoDoPeriodo<M, L> {
  /** Os movimentos da sequência contínua de extratos, também os depois da data de referência. */
  readonly movimentos: readonly M[];
  /** As linhas da conta 12 na janela de procura (`linhasDaConta` com `janelaDeProcura`). */
  readonly linhas: readonly L[];
  /** Os emparelhamentos aceites, pelo sistema ou por uma pessoa. Cada elemento está em um só (R7). */
  readonly aceites: readonly EmparelhamentoAceite<M, L>[];
}

/**
 * ⚠️ Provisório (os textos da app): a situação de um pendente, não a sua causa (R11).
 * - `movimentado-no-banco`: a linha tem par no banco, mas depois da data de referência;
 * - `lancado-na-contabilidade`: o movimento tem par na contabilidade, mas depois da referência;
 * - `regularizado-no-periodo`: a linha é de antes do início e o banco movimentou-a no período;
 * - `provavel-pendente-anterior` e `provavel-regularizacao-anterior`: o que explica a diferença de
 *   abertura (`explicarDiferencaDeAbertura`), para uma pessoa confirmar (R2).
 */
export interface NotaDoPendente {
  readonly tipo:
    | 'movimentado-no-banco'
    | 'lancado-na-contabilidade'
    | 'regularizado-no-periodo'
    | 'provavel-pendente-anterior'
    | 'provavel-regularizacao-anterior';
  /** A data a que o texto se refere; o provável pendente anterior não tem. */
  readonly data?: DataCivil;
  readonly texto: string;
}

/** Contabilidade sem banco: uma linha até à data de referência que o banco ainda não mostra. */
export interface PendenteDaContabilidade<L> {
  readonly linha: L;
  readonly nota?: NotaDoPendente;
  /** R2: encontrado pela diferença de abertura, para uma pessoa confirmar. */
  readonly provavel?: true;
}

/** Banco sem contabilidade: um movimento até à data de referência ainda por lançar. */
export interface PendenteDoBanco<M> {
  readonly movimento: M;
  readonly nota?: NotaDoPendente;
}

/** Um pendente do período anterior que o banco já regularizou no período. */
export interface AnteriorDaContabilidade<L> {
  readonly linha: L;
  readonly nota: NotaDoPendente;
}

/** R2: um movimento do período que provavelmente regulariza um pendente anterior ao início. */
export interface AnteriorDoBanco<M> {
  readonly movimento: M;
  readonly nota: NotaDoPendente;
  readonly provavel: true;
}

export type PendenteAnterior<M, L> = AnteriorDaContabilidade<L> | AnteriorDoBanco<M>;

export interface Pendentes<M, L> {
  readonly contabilidade: readonly PendenteDaContabilidade<L>[];
  readonly banco: readonly PendenteDoBanco<M>[];
  readonly anteriores: readonly PendenteAnterior<M, L>[];
}

export interface SaldosDoMapa {
  /** O saldo do banco ao fim da data de referência (`saldoBancoEm`). */
  readonly saldoBanco: Cents;
  /** O saldo da conta 12 ao fim da data de referência (`saldoContabilidadeEm`). */
  readonly saldoContab: Cents;
}

/** R10: o mapa de reconciliação a uma data, com o que se guarda dele (como o `resumo` da app). */
export interface MapaDeReconciliacao<M, L> extends SaldosDoMapa {
  /** Entradas na contabilidade que o banco ainda não mostra. */
  readonly pendContabD: Cents;
  /** Saídas na contabilidade que o banco ainda não mostra (em positivo). */
  readonly pendContabC: Cents;
  /** Entradas no banco por lançar. */
  readonly pendBancoC: Cents;
  /** Saídas no banco por lançar (em positivo). */
  readonly pendBancoD: Cents;
  /** `saldoBanco + pendContabD − pendContabC − pendBancoC + pendBancoD`. */
  readonly saldoCalculado: Cents;
  /** `saldoContab − saldoCalculado`: o que nenhum pendente explica. */
  readonly diferenca: Cents;
  readonly reconciliado: boolean;
  /** Os pendentes da contabilidade e do banco (sem os anteriores). */
  readonly nPendentes: number;
  readonly pendentes: Pendentes<M, L>;
}

const nota = (tipo: NotaDoPendente['tipo'], data: DataCivil, prefixo: string): NotaDoPendente =>
  Object.freeze({ tipo, data, texto: `${prefixo} ${formatarData(data)}` });

const maisCedo = (a: DataCivil, b: DataCivil): DataCivil => (compararDatas(a, b) <= 0 ? a : b);
const maisTarde = (a: DataCivil, b: DataCivil): DataCivil => (compararDatas(a, b) >= 0 ? a : b);

/** A data mais cedo e a mais tardia; sem elementos, `undefined` (como a app, nada fica pendente). */
function extremos(
  elementos: readonly ElementoPendente[],
): { readonly primeira: DataCivil; readonly ultima: DataCivil } | undefined {
  const [primeiro, ...resto] = elementos;
  if (primeiro === undefined) return undefined;
  return resto.reduce(
    ({ primeira, ultima }, { data }) => ({
      primeira: maisCedo(primeira, data),
      ultima: maisTarde(ultima, data),
    }),
    { primeira: primeiro.data, ultima: primeiro.data },
  );
}

/**
 * O emparelhamento de cada elemento; um elemento em dois dá erro (R7), e um elemento que não está
 * em `elementos` também: os emparelhamentos ligam-se pelos próprios objetos, e uma cópia (por
 * exemplo, lida outra vez da base de dados) ficava sem par sem ninguém saber.
 */
function indexar<T, M, L>(
  aceites: readonly EmparelhamentoAceite<M, L>[],
  lado: (aceite: EmparelhamentoAceite<M, L>) => readonly T[],
  elementos: readonly T[],
): Map<T, EmparelhamentoAceite<M, L>> {
  const conhecidos = new Set(elementos);
  const porElemento = new Map<T, EmparelhamentoAceite<M, L>>();
  for (const aceite of aceites) {
    for (const elemento of lado(aceite)) {
      if (!conhecidos.has(elemento)) {
        throw new RangeError(
          'Um emparelhamento aceite tem um elemento que não está nos movimentos nem nas linhas.',
        );
      }
      const outro = porElemento.get(elemento);
      if (outro !== undefined && outro !== aceite) {
        throw new RangeError('R7: um elemento está em dois emparelhamentos aceites.');
      }
      porElemento.set(elemento, aceite);
    }
  }
  return porElemento;
}

/** Ordena `lista` por data (no mesmo dia, pela ordem recebida) e congela-a. */
export const porData = <T>(lista: T[], data: (item: T) => DataCivil): readonly T[] =>
  Object.freeze(lista.sort((a, b) => compararDatas(data(a), data(b))));

export const depoisDe = (data: DataCivil, limite: DataCivil): boolean =>
  compararDatas(data, limite) > 0;
export const antesDe = (data: DataCivil, limite: DataCivil): boolean =>
  compararDatas(data, limite) < 0;

function daContabilidade<M extends ElementoPendente, L extends ElementoPendente>(
  linhas: readonly L[],
  parDaLinha: Map<L, EmparelhamentoAceite<M, L>>,
  { inicio, referencia }: PeriodoAReconciliar,
): Pick<Pendentes<M, L>, 'contabilidade' | 'anteriores'> {
  const contabilidade: PendenteDaContabilidade<L>[] = [];
  const anteriores: AnteriorDaContabilidade<L>[] = [];
  for (const linha of linhas) {
    if (depoisDe(linha.data, referencia)) continue;
    const par = parDaLinha.get(linha);
    if (par === undefined) {
      if (!antesDe(linha.data, inicio)) contabilidade.push(Object.freeze({ linha }));
      continue;
    }
    const banco = extremos(par.movimentos);
    if (banco === undefined) continue;
    if (depoisDe(banco.ultima, referencia)) {
      const texto = 'movimentado no banco em';
      contabilidade.push(
        Object.freeze({ linha, nota: nota('movimentado-no-banco', banco.ultima, texto) }),
      );
    } else if (antesDe(linha.data, inicio) && !antesDe(banco.primeira, inicio)) {
      const texto = 'pendente do período anterior, movimentado no banco em';
      anteriores.push(
        Object.freeze({ linha, nota: nota('regularizado-no-periodo', banco.primeira, texto) }),
      );
    }
  }
  return {
    contabilidade: porData(contabilidade, (p) => p.linha.data),
    anteriores: porData(anteriores, (p) => p.linha.data),
  };
}

function doBanco<M extends ElementoPendente, L extends ElementoPendente>(
  movimentos: readonly M[],
  parDoMovimento: Map<M, EmparelhamentoAceite<M, L>>,
  referencia: DataCivil,
): readonly PendenteDoBanco<M>[] {
  const banco: PendenteDoBanco<M>[] = [];
  for (const movimento of movimentos) {
    if (depoisDe(movimento.data, referencia)) continue;
    const par = parDoMovimento.get(movimento);
    if (par === undefined) {
      banco.push(Object.freeze({ movimento }));
      continue;
    }
    const contab = extremos(par.linhas);
    if (contab !== undefined && depoisDe(contab.ultima, referencia)) {
      const texto = 'lançado na contabilidade em';
      banco.push(
        Object.freeze({ movimento, nota: nota('lancado-na-contabilidade', contab.ultima, texto) }),
      );
    }
  }
  return porData(banco, (p) => p.movimento.data);
}

/**
 * R6 ⚠️ (como a app): os pendentes à data de referência R, depois do emparelhamento.
 * - uma linha até R emparelhada com movimentos depois de R: contabilidade sem banco, com a nota
 *   «movimentado no banco em …» (a data mais tardia do outro lado);
 * - uma linha antes do início emparelhada com movimentos todos a partir do início: um pendente do
 *   período anterior já regularizado (`anteriores`);
 * - uma linha do período (do início a R) sem par: contabilidade sem banco; antes do início, ignora-se;
 * - um movimento até R emparelhado com linhas depois de R: banco sem contabilidade, com a nota
 *   «lançado na contabilidade em …»; sem par: banco sem contabilidade.
 *
 * ⚠️ Como na app, um grupo conta inteiro: um movimento de 1000 € emparelhado com uma linha de 600 €
 * até R e outra de 400 € depois de R fica pendente pelos 1000 €, e o mapa mostra uma diferença de
 * 600 € (o mesmo à volta do início). Um emparelhamento com um dos lados vazio (um movimento e o seu
 * estorno) não deixa pendentes, como na app. Cada lista sai por ordem de data (no mesmo dia, pela
 * ordem recebida). Os emparelhamentos aceites ligam-se pelos próprios objetos de `movimentos` e
 * `linhas`.
 *
 * @throws RangeError se um elemento estiver em dois emparelhamentos (R7) ou num emparelhamento sem
 * estar em `movimentos` ou `linhas`, ou um valor não for um inteiro seguro de cêntimos.
 */
export function classificarPendentes<M extends ElementoPendente, L extends ElementoPendente>(
  { movimentos, linhas, aceites }: EmparelhamentoDoPeriodo<M, L>,
  periodo: PeriodoAReconciliar,
): Pendentes<M, L> {
  // Os valores podem chegar de fora (JSON, base de dados): só cêntimos inteiros seguros.
  for (const elemento of [...movimentos, ...linhas]) cents(elemento.valor);
  const { contabilidade, anteriores } = daContabilidade(
    linhas,
    indexar(aceites, (aceite) => aceite.linhas, linhas),
    periodo,
  );
  const banco = doBanco(
    movimentos,
    indexar(aceites, (aceite) => aceite.movimentos, movimentos),
    periodo.referencia,
  );
  return Object.freeze({ contabilidade, banco, anteriores });
}

/**
 * Uma cópia funda e congelada de dados simples (objetos, listas, números, texto): os movimentos e as
 * linhas não têm funções nem classes próprias.
 *
 * @throws RangeError com outra coisa (uma `Date`, um `Map`, uma classe), que a cópia estragaria.
 */
function fotografia<T>(valor: T): T {
  if (typeof valor !== 'object' || valor === null) return valor;
  const prototipo: unknown = Object.getPrototypeOf(valor);
  if (!Array.isArray(valor) && prototipo !== Object.prototype && prototipo !== null) {
    throw new RangeError(
      'O mapa de reconciliação só guarda dados simples (objetos, listas, números e texto).',
    );
  }
  const copia: unknown = Array.isArray(valor)
    ? (valor as readonly unknown[]).map((dentro) => fotografia(dentro))
    : Object.fromEntries(
        Object.entries(valor as Record<string, unknown>).map(([chave, dentro]) => [
          chave,
          fotografia(dentro),
        ]),
      );
  return Object.freeze(copia) as T;
}

const negar = (valor: Cents): Cents => cents(0 - valor);

/** A soma das entradas e a das saídas (em positivo). */
function totais(valores: readonly Cents[]): { readonly entradas: Cents; readonly saidas: Cents } {
  return {
    entradas: somar(valores.filter((v) => v > 0)),
    saidas: negar(somar(valores.filter((v) => v < 0))),
  };
}

/**
 * R10 ⚠️ (a fórmula da app): o mapa de reconciliação a uma data.
 * `saldoCalculado = saldoBanco + pendContabD − pendContabC − pendBancoC + pendBancoD` e
 * `diferenca = saldoContab − saldoCalculado`; está reconciliado quando a diferença é 0. Os
 * `anteriores` não entram nos totais: já estão nos dois saldos.
 *
 * @throws RangeError se um saldo ou um valor não for um inteiro seguro de cêntimos, se uma soma sair
 * do limite exato dos inteiros, ou se os pendentes não forem dados simples (a fotografia copia-os).
 */
export function mapaDeReconciliacao<M extends ElementoPendente, L extends ElementoPendente>(
  { saldoBanco, saldoContab }: SaldosDoMapa,
  recebidos: Pendentes<M, L>,
): MapaDeReconciliacao<M, L> {
  // R10: uma cópia funda e congelada (a fotografia não muda depois): as listas, os pendentes e os
  // próprios movimentos e linhas. O detalhe guardado fica sempre igual ao que deu os totais.
  const pendentes = fotografia<Pendentes<M, L>>({
    contabilidade: recebidos.contabilidade,
    banco: recebidos.banco,
    anteriores: recebidos.anteriores,
  });
  const contab = totais(pendentes.contabilidade.map(({ linha }) => cents(linha.valor)));
  const banco = totais(pendentes.banco.map(({ movimento }) => cents(movimento.valor)));
  const saldoCalculado = somar([
    cents(saldoBanco),
    contab.entradas,
    negar(contab.saidas),
    negar(banco.entradas),
    banco.saidas,
  ]);
  const diferenca = somar([cents(saldoContab), negar(saldoCalculado)]);
  return Object.freeze({
    saldoBanco,
    saldoContab,
    pendContabD: contab.entradas,
    pendContabC: contab.saidas,
    pendBancoC: banco.entradas,
    pendBancoD: banco.saidas,
    saldoCalculado,
    diferenca,
    reconciliado: diferenca === 0,
    nPendentes: pendentes.contabilidade.length + pendentes.banco.length,
    pendentes,
  });
}
