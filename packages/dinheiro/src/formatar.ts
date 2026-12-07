// Portado da app Gabinete 1.10.30: app/parser.js (fmt). Mudanças: separador de milhares e o símbolo
// do euro, com espaço inseparável, como o GL-10 manda mostrar (1 234,56 €); feito só com texto.
//
// Feito à mão, e não com Intl.NumberFormat: o resultado do Intl depende da versão do ICU instalada
// (o Windows Server do gabinete e o macOS podiam dar espaços diferentes nos milhares).

import type { Cents } from './cents.ts';

/** Espaço inseparável (U+00A0): o valor nunca se parte entre duas linhas. */
export const ESPACO_INSEPARAVEL = String.fromCodePoint(0x00a0);

/** 123456 → «1 234,56 €» (com espaços inseparáveis). */
export function formatar(valor: Cents): string {
  const negativo = valor < 0;
  const algarismos = Math.abs(valor).toString().padStart(3, '0');
  const inteiros = algarismos.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ESPACO_INSEPARAVEL);
  const centimos = algarismos.slice(-2);
  return `${negativo ? '-' : ''}${inteiros},${centimos}${ESPACO_INSEPARAVEL}€`;
}
