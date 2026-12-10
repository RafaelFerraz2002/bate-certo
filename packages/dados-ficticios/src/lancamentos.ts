// Lançamentos fictícios da contabilidade (#63): sempre equilibrados (débito = crédito, R9), incluindo
// o "espelho" de um extrato na conta 12, com desvios configuráveis para os testes do emparelhamento.

import type { Cents } from '@bate-certo/dinheiro';

import type { Aleatorio } from './aleatorio.ts';
import type { DataFicticia } from './datas.ts';
import type { ExtratoFicticio } from './extratos.ts';

export interface LinhaLancamentoFicticia {
  /** A conta do SNC (por exemplo, 1201, 6241, 2211). */
  readonly conta: string;
  readonly lado: 'D' | 'C';
  /** Sempre maior do que zero; o sentido está no `lado`. */
  readonly valor: Cents;
  readonly descricao: string;
}

export interface LancamentoFicticio {
  readonly diario: string;
  readonly data: DataFicticia;
  readonly numeroDocumento: string;
  readonly descricao: string;
  /** R9: a soma das linhas a débito é igual à das linhas a crédito. */
  readonly linhas: readonly LinhaLancamentoFicticia[];
}

export interface OpcoesLancamentos {
  readonly inicio?: DataFicticia;
  readonly fim?: DataFicticia;
  /** Quantos lançamentos (por omissão, entre 5 e 15). */
  readonly quantidade?: number;
}

/**
 * Como um lançamento do espelho se afasta do movimento do extrato:
 * - `outro-mes`: lançado com a data de outro mês;
 * - `em-falta`: não foi lançado;
 * - `valor-diferente`: lançado com outro valor;
 * - `sinal-trocado`: lançado do lado contrário na conta 12.
 */
export type DesvioEspelho = 'outro-mes' | 'em-falta' | 'valor-diferente' | 'sinal-trocado';

export interface DesvioAplicado {
  /** A posição do movimento em `ExtratoFicticio.movimentos`. */
  readonly movimento: number;
  readonly desvio: DesvioEspelho;
}

export interface OpcoesEspelho {
  /** Desvios pedidos, movimento a movimento. */
  readonly desvios?: readonly DesvioAplicado[];
}

export interface EspelhoFicticio {
  readonly lancamentos: readonly LancamentoFicticio[];
  /** Os desvios aplicados, para o teste saber o que esperar. */
  readonly desvios: readonly DesvioAplicado[];
}

export function gerarLancamentos(
  aleatorio: Aleatorio,
  opcoes: OpcoesLancamentos = {},
): readonly LancamentoFicticio[] {
  throw new Error(`Por fazer (#63): ${[aleatorio, opcoes].length}`);
}

export function espelharExtrato(
  aleatorio: Aleatorio,
  extrato: ExtratoFicticio,
  opcoes: OpcoesEspelho = {},
): EspelhoFicticio {
  throw new Error(`Por fazer (#63): ${[aleatorio, extrato, opcoes].length}`);
}
