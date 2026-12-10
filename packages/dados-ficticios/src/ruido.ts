// Ruído de OCR (#63): os erros que um OCR comete ao ler um extrato, aplicados com a semente, para os
// testes do leitor verem as correções e os estados `auto` e `rever`.

import type { Aleatorio } from './aleatorio.ts';
import type { PaginaFicticia } from './paginas.ts';

/**
 * - `caracter-trocado`: letras parecidas trocadas (O↔0, l↔1, S↔5, B↔8, rn↔m);
 * - `menos-como-aspas`: o `-` de um montante lido como `«`;
 * - `separador-perdido`: o separador decimal desaparece (12,34 → 1234);
 * - `algarismo-trocado`: um algarismo de um montante trocado por outro;
 * - `confianca-baixa`: a palavra fica igual, mas com confiança baixa.
 */
export type TipoRuido =
  | 'caracter-trocado'
  | 'menos-como-aspas'
  | 'separador-perdido'
  | 'algarismo-trocado'
  | 'confianca-baixa';

export interface OpcoesRuido {
  /** A probabilidade de cada palavra ser alterada (por omissão, 0,05). */
  readonly probabilidade?: number;
  /** Os tipos de ruído permitidos (por omissão, todos). */
  readonly tipos?: readonly TipoRuido[];
}

export interface AlteracaoRuido {
  /** A posição da página na lista e a da palavra na página. */
  readonly pagina: number;
  readonly palavra: number;
  readonly tipo: TipoRuido;
  readonly original: string;
}

export interface PaginasComRuido {
  readonly paginas: readonly PaginaFicticia[];
  /** O que mudou, para o teste saber o que esperar. */
  readonly alteracoes: readonly AlteracaoRuido[];
}

export function comRuidoOcr(
  aleatorio: Aleatorio,
  paginas: readonly PaginaFicticia[],
  opcoes: OpcoesRuido = {},
): PaginasComRuido {
  throw new Error(`Por fazer (#63): ${[aleatorio, paginas, opcoes].length}`);
}
