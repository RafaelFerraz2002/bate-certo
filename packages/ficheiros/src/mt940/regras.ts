// Portado da app Gabinete 1.10.30: app/parser.js (fmt, yymmdd, ascii e as escolhas fixas de toMT940).
// Mudanças: as escolhas do formato num só objeto congelado; dinheiro em Cents, com a divisão por 100
// exata.

import type { Cents } from '@bate-certo/dinheiro';
import type { DataCivil } from '@bate-certo/dominio';

/**
 * ⚠️ Provisório (como a app): a forma do MT940 que o Bate Certo escreve. Linhas com CRLF, sem os
 * blocos SWIFT `{1:}{2:}{4:}`, a acabar em `-`; moeda sempre `EUR`; `NONREF` como referência; o
 * descritivo (`:86:`) numa só linha, com os primeiros 65 caracteres (o Primavera só guarda uma linha,
 * #156), e `MOVIMENTO` se ficar vazio. A validação aceita o `:86:` em até 6 linhas, como a app.
 */
export const MT940 = Object.freeze({
  fimDeLinha: '\r\n',
  fimDoExtrato: '-',
  moeda: 'EUR',
  referencia: 'NONREF',
  /** O comprimento máximo de uma linha, sem contar o prefixo `:86:` da primeira do descritivo. */
  larguraDaLinha: 65,
  /** As linhas do `:86:` que a validação aceita (o escritor só escreve uma, #156). */
  linhasDoDescritivo: 6,
  descritivoVazio: 'MOVIMENTO',
  /** O que não é do conjunto de caracteres SWIFT que a app usa. */
  foraDoConjuntoSwift: /[^A-Za-z0-9/\-?:().,'+ ]/,
});

/** Um MT940 que não se escreve ou não se lê. A mensagem diz a linha, sem citar o conteúdo. */
export class ErroMt940 extends Error {
  override readonly name = 'ErroMt940';
}

const doisAlgarismos = (n: number): string => String(n).padStart(2, '0');

/** O dia em `AAMMDD`, com os dois últimos algarismos do ano. */
export const aammdd = ({ ano, mes, dia }: DataCivil): string =>
  `${doisAlgarismos(ano % 100)}${doisAlgarismos(mes)}${doisAlgarismos(dia)}`;

/** O dia em `AAAAMMDD`, com o ano sempre em 4 algarismos. */
export const aaaammdd = (data: DataCivil): string =>
  `${String(data.ano).padStart(4, '0')}${aammdd(data).slice(2)}`;

/** `1234,56`: sem milhares e sem sinal (o sinal vai no C/D). */
export function escreverMontante(valor: Cents): string {
  const absoluto = Math.abs(valor);
  const centimos = absoluto % 100;
  return `${(absoluto - centimos) / 100},${doisAlgarismos(centimos)}`;
}

/** As marcas dos acentos e da cedilha, depois de separadas da letra pela forma NFD. */
const ACENTOS = /[\u0300-\u036f]/g;
const FORA_DO_CONJUNTO_SWIFT = new RegExp(MT940.foraDoConjuntoSwift.source, 'g');

/** O texto no conjunto SWIFT da app: sem acentos, o resto passa a espaço, espaços seguidos juntos. */
export function textoSwift(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(ACENTOS, '')
    .replace(FORA_DO_CONJUNTO_SWIFT, ' ')
    .replace(/ +/g, ' ')
    .trim();
}
