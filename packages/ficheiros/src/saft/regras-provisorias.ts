// Portado da app Gabinete 1.10.30: app/ccengine.js (fromSaft: as contas que entram, os NIF e as
// moradas dos terceiros) e app/contas.js (lerSaft: a regra da folha). Mudanças: a regra da folha
// sem contas GM compara as contas ordenadas, em vez de cada conta com todas (o resultado é o mesmo);
// o tipo do SAF-T (contabilidade ou faturação) decide-se pelo `TaxAccountingBasis` do cabeçalho, e
// não só pela falta de `GeneralLedgerEntries`, para aceitar o SAF-T de uma empresa parada (decisão
// do dono, 2026-12-09, no PR #108).
//
// ⚠️ Regras provisórias da leitura do SAF-T de contabilidade, todas aqui (ticket #70): portadas da
// app como estão, até serem validadas com o gabinete (docs/origem-app-gabinete.md). A única fora
// daqui é a do saldo vazio, que conta como zero: fica em montante.ts, onde se lê cada valor.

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
