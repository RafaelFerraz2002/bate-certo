// Portado da app Gabinete 1.10.30: app/ccengine.js (fromSaft: a ordem das linhas). Mudanças: a
// comparação passou do pacote `ficheiros` (#71) para aqui, para o domínio ordenar as linhas de uma
// conta sem importar o leitor (o `ficheiros` importa o domínio, e não o contrário; #89); o
// `ficheiros` continua a exportá-la, igual, e usa daqui o `lerInteiro` (para o `Period`).

import type { Cents } from '@bate-certo/dinheiro';

import type { Lado } from './contas-snc.ts';
import { compararDatas, type DataCivil } from './data-civil.ts';

/**
 * Uma linha de um lançamento da contabilidade, com o que o domínio usa. Os lançamentos lidos do
 * SAF-T (`lerLancamentos`, no pacote `ficheiros`) servem tal como saem.
 */
export interface LinhaDeLancamento {
  /** O número da conta do SNC (`AccountID`). */
  readonly conta: string;
  readonly lado: Lado;
  /** O montante da linha; o sentido está no `lado`. */
  readonly valor: Cents;
  readonly descricao: string;
  /** O número da linha no lançamento (`RecordID`), como vem no ficheiro. */
  readonly recordId: string;
  /** ⚠️ Se é uma linha de abertura (os saldos que passam do ano anterior). */
  readonly abertura: boolean;
}

/** Um lançamento da contabilidade, com o que o domínio usa. */
export interface LancamentoContabilistico {
  /** O diário (`JournalID`). */
  readonly diario: string;
  /** O número do lançamento (`TransactionID`). */
  readonly id: string;
  /** O período do SAF-T (0 na abertura, 1 a 12 os meses, 13 a 16 o apuramento). */
  readonly periodo: number;
  /** A data efetiva do lançamento. */
  readonly data: DataCivil;
  /** O número do documento (`DocArchivalNumber`). */
  readonly numeroDocumento: string;
  readonly linhas: readonly LinhaDeLancamento[];
}

/** Uma linha com o lançamento a que pertence: o que se ordena ao juntar linhas de vários lançamentos. */
export type LinhaComLancamento = {
  readonly lancamento: Pick<LancamentoContabilistico, 'data' | 'periodo' | 'id'>;
  readonly linha: Pick<LinhaDeLancamento, 'recordId'>;
};

/**
 * ⚠️ Provisória (como a app; docs/modelo-dominio.md, «Lançamentos do SAF-T»): a ordem das linhas
 * da app: a data efetiva, depois o período, o `TransactionID` (como texto) e o `RecordID` (como
 * número; se não for um número inteiro, conta como 0). Serve para `Array.prototype.sort`, a quem
 * junta as linhas de vários lançamentos (por exemplo, para calcular o saldo linha a linha de uma
 * conta).
 */
export function compararLinhasDeLancamento(a: LinhaComLancamento, b: LinhaComLancamento): number {
  return (
    compararDatas(a.lancamento.data, b.lancamento.data) ||
    a.lancamento.periodo - b.lancamento.periodo ||
    compararTexto(a.lancamento.id, b.lancamento.id) ||
    (lerInteiro(a.linha.recordId) ?? 0) - (lerInteiro(b.linha.recordId) ?? 0)
  );
}

/** Como a app: pelos códigos dos caracteres, sem regras da língua. */
function compararTexto(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Um número inteiro sem sinal, escrito só com algarismos, ou `null`: como se leem o `RecordID` (na
 * ordem das linhas) e o `Period` de um lançamento do SAF-T.
 */
export function lerInteiro(texto: string): number | null {
  return /^\d+$/.test(texto) ? Number.parseInt(texto, 10) : null;
}
