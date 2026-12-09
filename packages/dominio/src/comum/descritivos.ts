// Portado da app Gabinete 1.10.30: app/recengine.js (tokens, STOP, affinity). Mudanças: funções
// tipadas e puras; a normalização vem de texto.ts; os termos separam-se em palavras e números
// para se poderem ver à parte (#66).
//
// R6, nível provável: o desempate usa as palavras e os números comuns nos descritivos. Tudo aqui
// é provisório ⚠️, como na app, até o gabinete validar: a lista de paragem, os tamanhos mínimos
// (4 caracteres, 3 algarismos) e os pesos (2 e 1).

import { normalizarTexto, semZerosAEsquerda } from './texto.ts';

/**
 * Palavras de paragem ⚠️: palavras genéricas da língua e da banca que não ajudam a desempatar. A
 * lista completa da app; as que têm menos de 4 letras já cairiam pelo tamanho.
 */
export const PALAVRAS_DE_PARAGEM: readonly string[] = Object.freeze([
  'DE',
  'DA',
  'DO',
  'DOS',
  'DAS',
  'E',
  'A',
  'O',
  'EM',
  'PARA',
  'POR',
  'COM',
  'N',
  'NR',
  'NO',
  'TRF',
  'TRANSF',
  'TRANSFERENCIA',
  'PAGAMENTO',
  'PAG',
  'MOV',
  'REF',
  'DATA',
  'VALOR',
  'LDA',
  'SA',
  'UNIPESSOAL',
]);

/**
 * Pesos da afinidade ⚠️: cada número em comum vale 2 e cada palavra vale 1. Como na app, conta
 * como número qualquer termo que comece por algarismo (também uma palavra como «12AB»).
 */
export const PESOS_AFINIDADE = Object.freeze({ numero: 2, palavra: 1 });

/** Tamanhos mínimos ⚠️: as palavras mais curtas e os números com menos algarismos não contam. */
const MINIMO_LETRAS = 4;
const MINIMO_ALGARISMOS = 3;

const PARAGEM: ReadonlySet<string> = new Set(PALAVRAS_DE_PARAGEM);
const SEPARADORES = /[^A-Z0-9]+/;
const SO_ALGARISMOS = /^\d+$/;
const COMECA_POR_ALGARISMO = /^\d/;

/**
 * Palavras com 4 caracteres ou mais, sem acentos, em maiúsculas e fora da lista de paragem. Uma
 * palavra pode ter algarismos («FT2025A», «12AB»), desde que não seja só algarismos.
 */
export function palavrasDoDescritivo(descritivo: string): ReadonlySet<string> {
  return new Set(separar(descritivo).palavras);
}

/**
 * Números com 3 algarismos ou mais, sem os zeros à esquerda: «0788» → «788». ⚠️ Como na app, um
 * número só de zeros («000») fica vazio.
 */
export function numerosDoDescritivo(descritivo: string): ReadonlySet<string> {
  return new Set(separar(descritivo).numeros);
}

/** As palavras e os números de um descritivo, juntos: os termos que a afinidade compara. */
export function termosDoDescritivo(descritivo: string): ReadonlySet<string> {
  const { palavras, numeros } = separar(descritivo);
  return new Set([...palavras, ...numeros]);
}

/** Soma os pesos dos termos em comum. Recebe os termos já calculados, para os reaproveitar. */
export function afinidade(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  const [menor, maior] = a.size <= b.size ? [a, b] : [b, a];
  let total = 0;
  for (const termo of menor) {
    if (maior.has(termo)) total += pesoDoTermo(termo);
  }
  return total;
}

function pesoDoTermo(termo: string): number {
  return COMECA_POR_ALGARISMO.test(termo) ? PESOS_AFINIDADE.numero : PESOS_AFINIDADE.palavra;
}

/** Separa o descritivo normalizado em palavras e números, sem as palavras de paragem. */
function separar(descritivo: string): { palavras: string[]; numeros: string[] } {
  const palavras: string[] = [];
  const numeros: string[] = [];
  for (const parte of normalizarTexto(descritivo).split(SEPARADORES)) {
    if (parte === '' || PARAGEM.has(parte)) continue;
    if (SO_ALGARISMOS.test(parte)) {
      if (parte.length >= MINIMO_ALGARISMOS) numeros.push(semZerosAEsquerda(parte));
    } else if (parte.length >= MINIMO_LETRAS) {
      palavras.push(parte);
    }
  }
  return { palavras, numeros };
}
