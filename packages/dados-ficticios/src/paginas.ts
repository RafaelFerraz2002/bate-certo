// Páginas de extrato sintéticas (#63): o que um leitor de PDF ou de OCR devolve de um extrato,
// palavra a palavra, com a caixa de cada palavra e a confiança, em vários layouts de banco.

import type { Aleatorio } from './aleatorio.ts';
import type { ExtratoFicticio } from './extratos.ts';

/** A largura das páginas, em píxeis (a do leitor da app Gabinete). */
export const LARGURA_PAGINA = 1656;

/** O retângulo de uma palavra na página: canto superior esquerdo (x0, y0) e inferior direito. */
export interface Caixa {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface PalavraFicticia {
  readonly texto: string;
  readonly caixa: Caixa;
  /** A confiança do OCR nesta palavra, de 0 a 1 (1 num PDF com texto). */
  readonly confianca: number;
}

export interface PaginaFicticia {
  /** A contar do 1. */
  readonly numero: number;
  readonly largura: number;
  readonly altura: number;
  /** Pela ordem de leitura: de cima para baixo e, na mesma linha, da esquerda para a direita. */
  readonly palavras: readonly PalavraFicticia[];
}

/**
 * - `debito-credito`: débito e crédito em colunas separadas, mais o saldo;
 * - `coluna-com-sinal`: uma só coluna de montante, com o sinal (−) nas saídas;
 * - `sufixo-dc`: uma só coluna, com o montante seguido de D ou C;
 * - `datas-curtas`: datas sem ano (DD-MM ou DD.MM).
 */
export type LayoutExtrato = 'debito-credito' | 'coluna-com-sinal' | 'sufixo-dc' | 'datas-curtas';

export interface OpcoesPaginas {
  readonly layout: LayoutExtrato;
  /** Quantos movimentos cabem numa página; com mais, há várias páginas, com transporte de saldo. */
  readonly movimentosPorPagina?: number;
}

export function paginasDoExtrato(
  aleatorio: Aleatorio,
  extrato: ExtratoFicticio,
  opcoes: OpcoesPaginas,
): readonly PaginaFicticia[] {
  throw new Error(`Por fazer (#63): ${[aleatorio, extrato, opcoes].length}`);
}
