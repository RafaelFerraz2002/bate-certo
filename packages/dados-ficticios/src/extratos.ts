// Extratos bancários fictícios (#63): um extrato de uma conta num período, com movimentos plausíveis
// em português de Portugal, cujo saldo final é sempre o inicial mais a soma dos movimentos.

import type { Cents } from '@bate-certo/dinheiro';

import type { Aleatorio } from './aleatorio.ts';
import type { DataFicticia } from './datas.ts';
import type { ContaBancariaFicticia } from './gabinetes.ts';

export type TipoMovimento =
  | 'transferencia-recebida'
  | 'transferencia-emitida'
  | 'comissao'
  | 'imposto-selo'
  | 'debito-direto'
  | 'pagamento-servicos'
  | 'deposito'
  | 'levantamento';

export interface MovimentoFicticio {
  /** O dia do movimento (data de lançamento). */
  readonly dataLancamento: DataFicticia;
  /** O dia em que o dinheiro conta para os juros; igual ou poucos dias depois. */
  readonly dataValor: DataFicticia;
  /** R5: positivo é dinheiro que entra na conta; negativo, que sai. Nunca zero. */
  readonly valor: Cents;
  readonly descritivo: string;
  readonly tipo: TipoMovimento;
  /** O saldo da conta depois deste movimento. */
  readonly saldo: Cents;
}

export interface ExtratoFicticio {
  readonly conta: ContaBancariaFicticia;
  /** O primeiro e o último dia que o extrato cobre, inclusive. */
  readonly inicio: DataFicticia;
  readonly fim: DataFicticia;
  readonly saldoInicial: Cents;
  /** Sempre `saldoInicial` + Σ `movimentos[].valor`. */
  readonly saldoFinal: Cents;
  /** Por ordem de data de lançamento. */
  readonly movimentos: readonly MovimentoFicticio[];
}

export interface OpcoesExtrato {
  /** Por omissão, um mês inteiro. */
  readonly inicio?: DataFicticia;
  readonly fim?: DataFicticia;
  /** Quantos movimentos (por omissão, entre 8 e 25). */
  readonly movimentos?: number;
  readonly saldoInicial?: Cents;
  /** Quantos movimentos repetem o mesmo valor e sentido (por exemplo, salários iguais). */
  readonly valoresRepetidos?: number;
}

export interface OpcoesExtratosSeguidos extends Omit<OpcoesExtrato, 'fim'> {
  /** Quantos extratos seguidos da mesma conta. */
  readonly quantidade: number;
  /** Quantos dias cobre cada extrato (por omissão, um mês de calendário cada). */
  readonly diasPorExtrato?: number;
  /** Um buraco: falta o extrato dos dias seguintes ao extrato `depoisDe` (a contar do zero). */
  readonly falta?: { readonly depoisDe: number; readonly dias: number };
  /** Uma sobreposição: o extrato seguinte a `depoisDe` repete os últimos `dias` dias deste. */
  readonly sobreposicao?: { readonly depoisDe: number; readonly dias: number };
}

export function gerarExtrato(
  aleatorio: Aleatorio,
  conta: ContaBancariaFicticia,
  opcoes: OpcoesExtrato = {},
): ExtratoFicticio {
  throw new Error(`Por fazer (#63): ${[aleatorio, conta, opcoes].length}`);
}

export function gerarExtratosSeguidos(
  aleatorio: Aleatorio,
  conta: ContaBancariaFicticia,
  opcoes: OpcoesExtratosSeguidos,
): readonly ExtratoFicticio[] {
  throw new Error(`Por fazer (#63): ${[aleatorio, conta, opcoes].length}`);
}
