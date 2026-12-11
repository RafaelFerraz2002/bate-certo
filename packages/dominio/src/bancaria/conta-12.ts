// Portado da app Gabinete 1.10.30: app/recengine.js (bankBalanceAt, ledgerRows, ledgerBalanceAt,
// ledgerRange, e a janela de procura e os avisos da contabilidade no passo 1 de reconcile).
// Mudanças: funções puras e tipadas; Cents; datas civis de comum em vez de Date.UTC; as linhas da
// conta recebem os lançamentos (lidos do SAF-T, #71) e o número da conta, em vez da conta já
// montada; as linhas sem data não existem aqui (o leitor do SAF-T recusa um lançamento sem data);
// os avisos levam o tipo e as datas, além do texto. As regras ficam iguais, menos uma.
// Desvio à app (erro da app; decisão do dono, 2026-12-11, no #89, coerente com o #87): o saldo do
// banco a uma data é o do movimento de data mais recente até essa data (no mesmo dia, o último pela
// ordem da sequência), e não o do último movimento pela ordem da sequência, que com um extrato
// contido noutro podia recuar.

import { cents, somar, type Cents } from '@bate-certo/dinheiro';

import {
  compararDatas,
  compararLinhasDeLancamento,
  diasEntre,
  formatarData,
  somarDias,
  type DataCivil,
  type LancamentoContabilistico,
  type LinhaDeLancamento,
} from '../comum/index.ts';
import type { ExtratosJuntos, MovimentoJunto } from './juntar-extratos.ts';

/**
 * ⚠️ Provisório (como a app; mais tarde, nas definições do gabinete): os dias à volta do período
 * onde se procuram as linhas da conta 12 para emparelhar. Antes do início, para os pendentes que
 * vêm de trás (por exemplo, um cheque passado no ano anterior); depois da data de referência, para
 * o que só se lançou mais tarde.
 */
export const JANELA_DE_PROCURA = Object.freeze({
  diasAntesDoInicio: 90,
  diasDepoisDaReferencia: 45,
});

/**
 * ⚠️ Provisório (como a app; mais tarde, nas definições do gabinete): quando a contabilidade da
 * conta 12 não cobre o período a reconciliar.
 * - `diasAntesDaReferencia`: o último movimento pode ser até tantos dias antes da data de
 *   referência; mais do que isso, a reconciliação fica incompleta;
 * - `diasDepoisDoInicio`: o primeiro movimento pode ser até tantos dias depois do início.
 */
export const LIMITES_AVISOS_CONTABILIDADE = Object.freeze({
  diasAntesDaReferencia: 20,
  diasDepoisDoInicio: 31,
});

/** Os dias, do primeiro ao último, inclusive, onde se procuram as linhas da conta 12. */
export interface JanelaDeProcura {
  readonly inicio: DataCivil;
  readonly fim: DataCivil;
}

/** O que se reconcilia: do início da sequência de extratos à data de referência. */
export interface PeriodoAReconciliar {
  readonly inicio: DataCivil;
  readonly referencia: DataCivil;
}

/** Uma linha da conta 12, pronta a emparelhar com os movimentos do banco. */
export interface LinhaDaConta {
  readonly data: DataCivil;
  /**
   * R5: débito menos crédito, nunca zero. Positivo, entrou dinheiro (débito na conta 12, crédito no
   * extrato); negativo, saiu.
   */
  readonly valor: Cents;
  readonly descricao: string;
  readonly diario: string;
  /** O número do lançamento (`TransactionID`). */
  readonly lancamento: string;
  readonly numeroDocumento: string;
  /** O número da linha no lançamento (`RecordID`). */
  readonly recordId: string;
}

/** Uma conta da contabilidade com o saldo de abertura (por exemplo, uma conta lida do SAF-T). */
export interface ContaComAbertura {
  /** O número da conta do SNC. */
  readonly id: string;
  /** Débito menos crédito de abertura (`OpeningDebitBalance` − `OpeningCreditBalance`). */
  readonly saldoAbertura: Cents;
}

/**
 * ⚠️ Provisório (como a app): o que pode faltar na contabilidade da conta 12.
 * - `contabilidade-incompleta`: o último movimento é de mais de 20 dias antes da data de referência;
 * - `contabilidade-comeca-tarde`: o primeiro movimento é de mais de 31 dias depois do início;
 * - `contabilidade-sem-movimentos`: a conta não tem movimentos (só, talvez, linhas de abertura).
 */
export type AvisoContabilidade =
  | {
      readonly tipo: 'contabilidade-incompleta';
      readonly ultimoMovimento: DataCivil;
      readonly referencia: DataCivil;
      readonly texto: string;
    }
  | {
      readonly tipo: 'contabilidade-comeca-tarde';
      readonly primeiroMovimento: DataCivil;
      readonly inicio: DataCivil;
      readonly texto: string;
    }
  | {
      readonly tipo: 'contabilidade-sem-movimentos';
      readonly conta: string;
      readonly texto: string;
    };

/** R5: o valor da linha na conta, débito menos crédito. */
const valorNaConta = ({ lado, valor }: LinhaDeLancamento): Cents =>
  lado === 'D' ? valor : cents(0 - valor);

const dentro = (data: DataCivil, { inicio, fim }: JanelaDeProcura): boolean =>
  compararDatas(data, inicio) >= 0 && compararDatas(data, fim) <= 0;

/**
 * ⚠️ Provisório (como a app): a janela de procura das linhas da conta 12, de 90 dias antes do
 * `inicio` a 45 dias depois da `referencia`, inclusive.
 */
export function janelaDeProcura(inicio: DataCivil, referencia: DataCivil): JanelaDeProcura {
  return Object.freeze({
    inicio: somarDias(inicio, -JANELA_DE_PROCURA.diasAntesDoInicio),
    fim: somarDias(referencia, JANELA_DE_PROCURA.diasDepoisDaReferencia),
  });
}

/**
 * As linhas da `conta` (pelo número exato) com data no `intervalo`, sem as de abertura e sem as de
 * valor zero, com o valor do R5 (débito menos crédito). Ordenadas como na app: a data, o período, o
 * número do lançamento e o número da linha.
 */
export function linhasDaConta(
  lancamentos: readonly LancamentoContabilistico[],
  conta: string,
  intervalo: JanelaDeProcura,
): readonly LinhaDaConta[] {
  // Filtra-se antes de ordenar: a ordem das linhas que ficam é a mesma (a ordenação é estável).
  const linhas = lancamentos
    .flatMap((lancamento) =>
      dentro(lancamento.data, intervalo)
        ? lancamento.linhas
            .filter((l) => l.conta === conta && !l.abertura && l.valor !== 0)
            .map((linha) => ({ lancamento, linha }))
        : [],
    )
    .sort(compararLinhasDeLancamento)
    .map(({ lancamento, linha }) =>
      Object.freeze({
        data: lancamento.data,
        valor: valorNaConta(linha),
        descricao: linha.descricao,
        diario: lancamento.diario,
        lancamento: lancamento.id,
        numeroDocumento: lancamento.numeroDocumento,
        recordId: linha.recordId,
      }),
    );
  return Object.freeze(linhas);
}

/**
 * O saldo do banco ao fim do dia `data`: o saldo depois do movimento de data mais recente até
 * `data`; no mesmo dia, o último pela ordem da sequência. Não é como na app, que tomava o último pela
 * ordem da sequência: com um extrato contido noutro, o saldo podia recuar (erro da app; decisão do
 * dono, 2026-12-11, no #89). Sem nenhum movimento até `data`, o saldo inicial do último extrato que
 * começa até `data`. ⚠️ Como na app, um movimento de um extrato anterior conta antes do saldo
 * inicial de um extrato seguinte sem movimentos até `data` (dá o mesmo quando os saldos continuam,
 * R4). Antes do primeiro extrato, não há saldo (`undefined`).
 */
export function saldoBancoEm(
  sequencia: Pick<ExtratosJuntos, 'extratos' | 'movimentos'>,
  data: DataCivil,
): Cents | undefined {
  let maisRecente: MovimentoJunto | undefined;
  for (const junto of sequencia.movimentos) {
    if (compararDatas(junto.movimento.data, data) > 0) continue;
    if (
      maisRecente === undefined ||
      compararDatas(junto.movimento.data, maisRecente.movimento.data) >= 0
    )
      maisRecente = junto;
  }
  if (maisRecente !== undefined) return maisRecente.saldo;
  return sequencia.extratos.findLast(({ periodo }) => compararDatas(periodo.inicio, data) <= 0)
    ?.saldoInicial;
}

/**
 * O saldo da `conta` na contabilidade ao fim do dia `data`, como na app: o saldo de abertura mais
 * todas as linhas da conta (pelo número exato) com data até `data`, e as de abertura sempre,
 * qualquer que seja a sua data. ⚠️ Se o SAF-T trouxer a abertura no saldo da conta e também em
 * linhas de abertura, conta duas vezes, como na app (por confirmar no SAF-T da empresa de
 * demonstração do Primavera, docs/modelo-dominio.md).
 */
export function saldoContabilidadeEm(
  conta: ContaComAbertura,
  lancamentos: readonly LancamentoContabilistico[],
  data: DataCivil,
): Cents {
  const linhas = lancamentos.flatMap((lancamento) =>
    lancamento.linhas.filter(
      (linha) =>
        linha.conta === conta.id && (linha.abertura || compararDatas(lancamento.data, data) <= 0),
    ),
  );
  return somar([conta.saldoAbertura, ...linhas.map(valorNaConta)]);
}

/** O primeiro e o último dia com movimentos na conta (sem a abertura, com os de valor zero). */
function datasDosMovimentos(
  lancamentos: readonly LancamentoContabilistico[],
  conta: string,
): { readonly primeiro: DataCivil; readonly ultimo: DataCivil } | undefined {
  let datas: { primeiro: DataCivil; ultimo: DataCivil } | undefined;
  for (const { data, linhas } of lancamentos) {
    if (!linhas.some((l) => l.conta === conta && !l.abertura)) continue;
    if (datas === undefined) datas = { primeiro: data, ultimo: data };
    else if (compararDatas(data, datas.primeiro) < 0) datas.primeiro = data;
    else if (compararDatas(data, datas.ultimo) > 0) datas.ultimo = data;
  }
  return datas;
}

/**
 * ⚠️ Provisório (como a app): avisa se a contabilidade da `conta` não cobre o período a
 * reconciliar. Olha para todos os movimentos da conta (sem a abertura), também os de fora da
 * janela de procura e os de valor zero. Pela ordem da app: a contabilidade incompleta, a que começa
 * tarde; sem movimentos, só esse aviso.
 */
export function avisosDaContabilidade(
  lancamentos: readonly LancamentoContabilistico[],
  conta: string,
  { inicio, referencia }: PeriodoAReconciliar,
): readonly AvisoContabilidade[] {
  const datas = datasDosMovimentos(lancamentos, conta);
  if (datas === undefined) {
    const texto = `A conta ${conta} não tem movimentos na contabilidade.`;
    return Object.freeze([Object.freeze({ tipo: 'contabilidade-sem-movimentos', conta, texto })]);
  }
  const { primeiro, ultimo } = datas;
  const avisos: AvisoContabilidade[] = [];
  if (diasEntre(ultimo, referencia) > LIMITES_AVISOS_CONTABILIDADE.diasAntesDaReferencia) {
    const texto = `A contabilidade só tem movimentos até ${formatarData(ultimo)}: a reconciliação a ${formatarData(referencia)} ficará incompleta.`;
    avisos.push(
      Object.freeze({
        tipo: 'contabilidade-incompleta',
        ultimoMovimento: ultimo,
        referencia,
        texto,
      }),
    );
  }
  if (diasEntre(inicio, primeiro) > LIMITES_AVISOS_CONTABILIDADE.diasDepoisDoInicio) {
    const texto = `A contabilidade só começa em ${formatarData(primeiro)}.`;
    avisos.push(
      Object.freeze({
        tipo: 'contabilidade-comeca-tarde',
        primeiroMovimento: primeiro,
        inicio,
        texto,
      }),
    );
  }
  return Object.freeze(avisos);
}
