// Portado da app Gabinete 1.10.30: app/ccengine.js (fromSaft: as contas que entram, os NIF e as
// moradas dos terceiros) e app/contas.js (lerSaft: a regra da folha). Mudanças: a regra da folha
// sem contas GM compara as contas ordenadas, em vez de cada conta com todas (o resultado é o mesmo);
// o tipo do SAF-T (contabilidade ou faturação) decide-se pelo `TaxAccountingBasis` do cabeçalho, e
// não só pela falta de `GeneralLedgerEntries`, para aceitar o SAF-T de uma empresa parada (decisão
// do dono, 2026-12-09, no PR #108).
//
// Os lançamentos (ticket #71): app/ccengine.js (fromSaft: o período acima de 12 em 31/12; a
// abertura em addRow) e app/contas.js (lerSaft: o apuramento pelas contas 811 e 818). Mudanças: a
// abertura conta também o `Period` 0 do SAF-T, além do mês 00 da data e do descritivo (decisão do
// dono, 2026-12-09, no #71); a linha de abertura fica marcada, sem se tirar.
//
// ⚠️ Regras provisórias da leitura do SAF-T de contabilidade, todas aqui (tickets #70 e #71):
// portadas da app como estão, até serem validadas com o gabinete (docs/origem-app-gabinete.md). Fora
// daqui ficam a do saldo vazio, que conta como zero (em montante.ts, onde se lê cada valor, também
// nos totais de controlo, onde o número de lançamentos em falta também é zero: lerTotais, em
// ler-saft-contabilidade.ts, #72), e as datas do Primavera, com o mês 00 e os meses 13 a 15 escritos
// na data (no domínio, #64).

import {
  criarDataCivil,
  DATAS_PRIMAVERA,
  normalizarTexto,
  type DataCivil,
} from '@bate-certo/dominio';

/**
 * ⚠️ Constantes provisórias dos lançamentos do SAF-T, copiadas da app Gabinete 1.10.30
 * (app/ccengine.js, fromSaft e addRow; app/contas.js, lerSaft).
 */
export const LANCAMENTOS_SAFT = Object.freeze({
  /**
   * Os períodos de apuramento (`Period` 13 a 16): os lançamentos do fim do exercício que apuram o
   * resultado e fazem as regularizações. A data passa a 31/12. Como na app, conta qualquer período
   * acima de 12; num SAF-T válido, o último é o 16.
   */
  primeiroPeriodoDeApuramento: 13,
  ultimoPeriodoDeApuramento: 16,
  /**
   * As contas do apuramento do resultado: 811 (resultado antes de impostos) e 818 (resultado
   * líquido). Um lançamento com alguma linha numa delas (ou numa subconta) é de apuramento.
   */
  contasDeApuramento: Object.freeze(['811', '818']),
  /** O `Period` da abertura do exercício (os saldos que passam do ano anterior). */
  periodoDeAbertura: 0,
  /** Um descritivo com um destes textos (sem acentos, em maiúsculas) marca a linha de abertura. */
  textosDeAbertura: Object.freeze(['PASSAGEM DE ANO', 'ABERTURA']),
});

/** ⚠️ A data efetiva de um lançamento: 31/12 do mesmo ano nos períodos de apuramento. */
export function dataDoLancamento(data: DataCivil, periodo: number): DataCivil {
  return periodo >= LANCAMENTOS_SAFT.primeiroPeriodoDeApuramento
    ? criarDataCivil(data.ano, 12, 31)
    : data;
}

/** ⚠️ Um lançamento é de apuramento se alguma das suas contas for a 811 ou a 818 (ou subconta). */
export function lancamentoDeApuramento(contas: readonly string[]): boolean {
  return contas.some((conta) =>
    LANCAMENTOS_SAFT.contasDeApuramento.some((apuramento) => conta.startsWith(apuramento)),
  );
}

/**
 * ⚠️ Uma linha é de abertura se a data tiver o mês 00 escrito (`mesEscrito`, como na app), se o
 * `Period` for 0, ou se o descritivo (o da linha, ou o herdado do lançamento) tiver «PASSAGEM DE
 * ANO» ou «ABERTURA», sem contar com acentos nem maiúsculas.
 */
export function linhaDeAbertura({
  mesEscrito,
  periodo,
  descricao,
}: {
  readonly mesEscrito: number;
  readonly periodo: number;
  readonly descricao: string;
}): boolean {
  if (mesEscrito === DATAS_PRIMAVERA.mesAbertura) return true;
  if (periodo === LANCAMENTOS_SAFT.periodoDeAbertura) return true;
  const normal = normalizarTexto(descricao);
  return LANCAMENTOS_SAFT.textosDeAbertura.some((texto) => normal.includes(texto));
}

/**
 * ⚠️ Os `TaxAccountingBasis` de contabilidade: C (contabilidade) e I (contabilidade integrada com a
 * faturação). Os outros (F, P, E, S, R, T…) são de faturação, recibos ou transporte.
 */
const BASES_DE_CONTABILIDADE: ReadonlySet<string> = new Set(['C', 'I']);

/** ⚠️ A categoria das contas de movimento (`GroupingCategory`), as que recebem lançamentos. */
const CATEGORIA_DE_MOVIMENTO = 'GM';

/**
 * ⚠️ Valores que, num campo de morada de um terceiro, contam como vazios: «desconhecido», «n/a» ou
 * «na», e só traços, só zeros ou só pontos.
 */
const MORADA_VAZIA = /^(desconhecido|n\/?a|-+|0+|\.+)$/i;

/**
 * ⚠️ Se o SAF-T é de contabilidade. Decide o `TaxAccountingBasis` do cabeçalho: C ou I são de
 * contabilidade, mesmo sem lançamentos (uma empresa parada); os outros são de faturação. Sem
 * `TaxAccountingBasis` (ou vazio), fica a regra da app: é de contabilidade se tiver
 * `GeneralLedgerEntries`.
 */
export function saftDeContabilidade(base: string | null, temLancamentos: boolean): boolean {
  return base === null ? temLancamentos : BASES_DE_CONTABILIDADE.has(base);
}

/** ⚠️ Entram as contas de movimento (GM) e as que não têm categoria. */
export function contaEntra(categoria: string | null): boolean {
  return categoria === null || categoria === CATEGORIA_DE_MOVIMENTO;
}

/**
 * ⚠️ As contas «folha» (as que recebem lançamentos). Se o ficheiro tem contas GM, são as GM; se não
 * tem nenhuma, são as contas sem subcontas (nenhuma outra conta começa pelo seu número). Recebe
 * todas as contas do plano, também as que não entram.
 */
export function contasFolha(
  contas: readonly { readonly id: string; readonly categoria: string | null }[],
): ReadonlySet<string> {
  const deMovimento = contas.filter((c) => c.categoria === CATEGORIA_DE_MOVIMENTO);
  if (deMovimento.length > 0) return new Set(deMovimento.map((c) => c.id));
  // Ordenadas, as subcontas de uma conta vêm logo a seguir a ela: basta ver a conta seguinte.
  const ids = [...new Set(contas.map((c) => c.id))].sort();
  return new Set(ids.filter((id, i) => !ids[i + 1]?.startsWith(id)));
}

/** Um campo da morada de um terceiro, sem espaços à volta; vazio se for um dos `MORADA_VAZIA`. */
export function campoDeMorada(valor: string): string {
  const limpo = valor.trim();
  return MORADA_VAZIA.test(limpo) ? '' : limpo;
}

export type MoradaTerceiro = {
  /** `AddressDetail`. */
  readonly morada: string;
  /** `PostalCode` e `City`, separados por um espaço. */
  readonly localidade: string;
  /** `Country`. */
  readonly pais: string;
};

/** A ficha de um cliente ou fornecedor do SAF-T, pela sua conta. */
export type TerceiroSaft = {
  readonly conta: string;
  readonly nif: string | null;
  readonly morada: MoradaTerceiro | null;
};

/**
 * ⚠️ Junta uma ficha de cliente ou fornecedor aos terceiros. De cada ficha só conta a primeira
 * morada de faturação; cada conta fica com o primeiro NIF visto e a primeira morada com rua ou
 * localidade. Fichas sem conta, ou sem NIF nem morada, não contam.
 */
export function registarTerceiro(
  terceiros: Map<string, TerceiroSaft>,
  conta: string,
  nif: string,
  moradasDeFaturacao: readonly MoradaTerceiro[],
): void {
  const novoNif = nif === '' ? null : nif;
  const novaMorada = moradaPreenchida(moradasDeFaturacao[0] ?? null);
  if (conta === '' || (novoNif === null && novaMorada === null)) return;
  const anterior = terceiros.get(conta);
  terceiros.set(conta, {
    conta,
    nif: anterior?.nif ?? novoNif,
    morada: anterior?.morada ?? novaMorada,
  });
}

function moradaPreenchida(morada: MoradaTerceiro | null): MoradaTerceiro | null {
  return morada && (morada.morada || morada.localidade) ? morada : null;
}
