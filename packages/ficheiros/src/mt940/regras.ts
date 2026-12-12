// Portado da app Gabinete 1.10.30: app/parser.js (fmt, yymmdd, ascii e as escolhas fixas de toMT940).
// Mudanças: as escolhas do formato num só objeto congelado; dinheiro em Cents, com a divisão por 100
// exata; o montante lido do texto em Cents, sem vírgula flutuante (R5).

import { cents, type Cents } from '@bate-certo/dinheiro';
import type { DataCivil } from '@bate-certo/dominio';

/**
 * ⚠️ Provisório (como a app): a forma do MT940 que o Bate Certo escreve. Linhas com CRLF, sem os
 * blocos SWIFT `{1:}{2:}{4:}`, a acabar em `-`; moeda sempre `EUR`; `NONREF` como referência; o
 * descritivo (`:86:`) em pedaços de 65 caracteres, no máximo 6, e `MOVIMENTO` se ficar vazio.
 */
export const MT940 = Object.freeze({
  fimDeLinha: '\r\n',
  fimDoExtrato: '-',
  moeda: 'EUR',
  referencia: 'NONREF',
  /** O comprimento máximo de uma linha, sem contar o prefixo `:86:` da primeira do descritivo. */
  larguraDaLinha: 65,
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

/** `1234,56`: sem milhares e sem sinal (o sinal vai no C/D). */
export function escreverMontante(valor: Cents): string {
  const absoluto = Math.abs(valor);
  const centimos = absoluto % 100;
  return `${(absoluto - centimos) / 100},${doisAlgarismos(centimos)}`;
}

/**
 * Os cêntimos de um montante já separado em euros e casas decimais (até 2), com contas inteiras;
 * `undefined` se sai do limite exato dos inteiros.
 */
export function centimosDoTexto(euros: string, decimais: string): Cents | undefined {
  const total = BigInt(euros) * 100n + BigInt(decimais.padEnd(2, '0'));
  return total > BigInt(Number.MAX_SAFE_INTEGER)
    ? undefined
    : cents(Number.parseInt(total.toString(), 10));
}

/** O texto no conjunto SWIFT da app: sem acentos, o resto passa a espaço, espaços seguidos juntos. */
export function textoSwift(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(new RegExp(MT940.foraDoConjuntoSwift.source, 'g'), ' ')
    .replace(/ +/g, ' ')
    .trim();
}
