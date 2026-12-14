// Portado da app Gabinete 1.10.30: app/ccengine.js (docNumbers, refNumbers, fullDocNo, allNumbers,
// numMatch). Mudanças: funções tipadas e puras; a normalização vem de texto.ts (#66). O «nº» só
// se reconhece no início de uma palavra, e o «O» no lugar do «º» só com um «.» ou um algarismo
// colado (erro da app; decisão do dono, #112): a app lia «ANO 2025», «pago NO 15» e «NOTA 2025».
//
// Nas contas correntes, os descritivos trazem os números dos documentos («V/Fatura nº 0788»,
// «TRF FT 12/2025»). Estas funções tiram-nos do texto para se compararem. As regras são
// provisórias ⚠️, como na app, até o gabinete validar.

import { normalizarTexto, semZerosAEsquerda } from './texto.ts';

/** Os separadores dentro de uma lista de números: «12/13», «12, 13», «12; 13», «12-13». */
const SEPARADORES = /[/ ,;-]+/;

/**
 * O «nº» («Nº», «N.º», «N°», «N.», «N.O», «NO.15»…), como na app, mas só no início de uma palavra
 * e sem um «O» logo a seguir ao N que não tenha um «.» ou um algarismo colado. ⚠️ Não contam «ANO
 * 2025», «pago no 15» nem «NOTA 2025» (#112).
 */
const NUMERO = String.raw`\bN\s*(?!O(?![.\d]))[\u00baO\u00b0.]+`;

/** O «nº» seguido de números. */
const DEPOIS_DE_NUMERO = new RegExp(String.raw`${NUMERO}\s*([0-9][0-9/ ,;-]*)`, 'g');

/**
 * Um tipo de documento (FT, FA, FR, FS, FAT, Fatura, Factura, Doc…) seguido de números. Igual à
 * app, carácter a carácter, para se comparar (FACTURA já cabe em FACT). O N a seguir ao tipo, com
 * ou sem «º», não usa o `NUMERO`: aí o N já começa sempre a palavra e as letras antes do número
 * saem, por isso o #112 não muda nada; com o `NUMERO`, «FT N   592» deixava de dar 592.
 */
const DEPOIS_DO_TIPO =
  /\b(?:FT|FA|FR|FS|FAT|FACT\w*|FATURA\w*|FACTURA\w*|DOC\w*)\b\.?\s*(?:N\s*[\u00baO\u00b0.]*)?\s*((?:[A-Z]{0,4}\s?\d[\d/ ,;-]*)+)/g;

/** O número completo a seguir ao nº, com letras, barras, pontos e hífenes: «5310/19». */
const NUMERO_COMPLETO = new RegExp(String.raw`${NUMERO}\s*([A-Z]{0,4}\s?[0-9][0-9A-Z/.-]*)`);

/**
 * Os números depois de «nº»: «V/Fatura nº 0788» → 788; «FT Nº 3141/3142/» → 3141 e 3142. Sem
 * zeros à esquerda; um algarismo chega.
 */
export function numerosDeDocumento(descritivo: string): string[] {
  return numerosDepois(DEPOIS_DE_NUMERO, descritivo, 1);
}

/**
 * Os números das faturas referidas numa liquidação: «Transferência FT Nº 592» → 592; «Liq. FA
 * 2024/31» → 2024 e 31. Sem as letras e os zeros à esquerda; precisa de 2 algarismos ou mais.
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
 * 3 caracteres ou mais (num número completo, todos contam, letras e barras também): «2025788» e «788». Um número vazio
 * nunca coincide.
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
