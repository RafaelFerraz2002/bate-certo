// Portado da app Gabinete 1.10.30: app/ccengine.js (docNumbers, refNumbers, fullDocNo, allNumbers,
// numMatch). Mudanças: funções tipadas e puras; a normalização vem de texto.ts (#66).
//
// Nas contas correntes, os descritivos trazem os números dos documentos («V/Fatura nº 0788»,
// «TRF FT 12/2025»). Estas funções tiram-nos do texto para se compararem. As regras são
// provisórias ⚠️, como na app, até o gabinete validar.

import { normalizarTexto, semZerosAEsquerda } from './texto.ts';

/** Os separadores dentro de uma lista de números: «12/13», «12, 13», «12; 13», «12-13». */
const SEPARADORES = /[/ ,;-]+/;

/**
 * «Nº», «N.º», «N°», «N.» ou «NO» seguido de números. ⚠️ Como na app, o N não precisa de começar
 * a palavra: em «ANO 2025», o 2025 também conta.
 */
const DEPOIS_DE_NUMERO = /N\s*[\u00baO\u00b0.]+\s*([0-9][0-9/ ,;-]*)/g;

/**
 * Um tipo de documento (FT, FA, FR, FS, FAT, Fatura, Factura, Doc…) seguido de números. Igual à
 * app, carácter a carácter, para se comparar (FACTURA já cabe em FACT).
 */
const DEPOIS_DO_TIPO =
  /\b(?:FT|FA|FR|FS|FAT|FACT\w*|FATURA\w*|FACTURA\w*|DOC\w*)\b\.?\s*(?:N\s*[\u00baO\u00b0.]*)?\s*((?:[A-Z]{0,4}\s?\d[\d/ ,;-]*)+)/g;

/** O número completo a seguir ao nº, com letras, barras, pontos e hífenes: «6180/17». */
const NUMERO_COMPLETO = /N\s*[\u00baO\u00b0.]+\s*([A-Z]{0,4}\s?[0-9][0-9A-Z/.-]*)/;

/**
 * Os números depois de «nº»: «V/Fatura nº 0788» → 788; «FT Nº 2286/2288/» → 2286 e 2288. Sem
 * zeros à esquerda; um algarismo chega.
 */
export function numerosDeDocumento(descritivo: string): string[] {
  return numerosDepois(DEPOIS_DE_NUMERO, descritivo, 1);
}

/**
 * Os números das faturas referidas numa liquidação: «Transferência FT Nº 741» → 741; «Liq. FA
 * 2025/12» → 2025 e 12. Sem as letras e os zeros à esquerda; precisa de 2 algarismos ou mais.
 */
export function numerosReferidos(descritivo: string): string[] {
  return numerosDepois(DEPOIS_DO_TIPO, descritivo, 2, (parte) => parte.replace(/^[A-Z]+/, ''));
}

/**
 * O número completo do primeiro documento depois de «nº», sem espaços e sem zeros à esquerda no
 * início e depois de cada barra: «nº 0042/2025» → «42/2025». Sem número, dá texto vazio.
 */
export function numeroCompletoDoDocumento(descritivo: string): string {
  const numero = NUMERO_COMPLETO.exec(normalizarTexto(descritivo))?.[1];
  if (numero === undefined) return '';
  return numero.replace(/\s/g, '').replace(/(^|\/)0+(?=\d)/g, '$1');
}

/** Todos os números com 2 algarismos ou mais, sem zeros à esquerda: «007» já não conta. */
export function todosOsNumeros(descritivo: string): string[] {
  return (normalizarTexto(descritivo).match(/\d{2,}/g) ?? [])
    .map(semZerosAEsquerda)
    .filter((numero) => numero.length >= 2);
}

/**
 * Dois números de documento coincidem se forem iguais, ou se um acabar no outro e os dois tiverem
 * 3 algarismos ou mais: «2025788» e «788». Um número vazio nunca coincide.
 */
export function numerosCoincidem(a: string, b: string): boolean {
  return (
    a !== '' && (a === b || (a.length >= 3 && b.length >= 3 && (a.endsWith(b) || b.endsWith(a))))
  );
}

/** As listas de números que o padrão apanha, partidas, limpas e sem zeros à esquerda. */
function numerosDepois(
  padrao: RegExp,
  descritivo: string,
  minimo: number,
  limpar = (parte: string) => parte,
): string[] {
  return [...normalizarTexto(descritivo).matchAll(padrao)]
    .flatMap(([, lista = '']) => lista.split(SEPARADORES))
    .map((parte) => semZerosAEsquerda(limpar(parte)))
    .filter((numero) => numero.length >= minimo);
}
