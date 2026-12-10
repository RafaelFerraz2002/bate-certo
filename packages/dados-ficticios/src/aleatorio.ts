// A fonte de aleatoriedade do gerador (ADR-005, secção 7): sempre a partir de uma semente, sem
// Math.random() nem relógio, para que uma falha num teste se possa repetir.
//
// Algoritmo: a semente passa a texto e é espalhada pelo xmur3 em quatro inteiros de 32 bits, que
// alimentam o sfc32 (dois geradores pequenos, de domínio público, com boa distribuição para testes).
// Não serve para criptografia, e não precisa.

/** Números ao acaso, sempre os mesmos para a mesma semente. */
export interface Aleatorio {
  /** Um número em [0, 1). */
  proximo(): number;
  /** Um inteiro entre `minimo` e `maximo`, os dois incluídos. */
  inteiro(minimo: number, maximo: number): number;
  /** Um elemento da lista. Recusa a lista vazia. */
  escolher<T>(opcoes: readonly T[]): T;
  /** Verdadeiro com a probabilidade dada (0 nunca, 1 sempre). */
  sorte(probabilidade: number): boolean;
  /** Uma cópia baralhada da lista. */
  baralhar<T>(lista: readonly T[]): T[];
  /**
   * Um fluxo independente, que só depende da semente de origem e do rótulo: gastar números de um
   * fluxo não muda os outros. Assim, acrescentar um campo a um gerador não muda os dados dos outros.
   */
  derivar(rotulo: string): Aleatorio;
}

export type Semente = number | string;

export function criarAleatorio(semente: Semente): Aleatorio {
  const chave = String(semente);
  const espalhar = xmur3(chave);
  const proximo = sfc32(espalhar(), espalhar(), espalhar(), espalhar());

  const inteiro = (minimo: number, maximo: number): number => {
    if (!Number.isSafeInteger(minimo) || !Number.isSafeInteger(maximo) || minimo > maximo) {
      throw new RangeError(`Limites inválidos para um inteiro ao acaso: ${minimo} a ${maximo}.`);
    }
    return minimo + Math.floor(proximo() * (maximo - minimo + 1));
  };

  return {
    proximo,
    inteiro,
    escolher<T>(opcoes: readonly T[]): T {
      if (opcoes.length === 0) throw new RangeError('Não se escolhe de uma lista vazia.');
      return opcoes[inteiro(0, opcoes.length - 1)] as T;
    },
    sorte: (probabilidade) => proximo() < probabilidade,
    baralhar<T>(lista: readonly T[]): T[] {
      const copia = [...lista];
      // Fisher–Yates.
      for (let i = copia.length - 1; i > 0; i--) {
        const j = inteiro(0, i);
        [copia[i], copia[j]] = [copia[j] as T, copia[i] as T];
      }
      return copia;
    },
    derivar: (rotulo) => criarAleatorio(`${chave}/${rotulo}`),
  };
}

function xmur3(texto: string): () => number {
  let h = 1779033703 ^ texto.length;
  for (let i = 0; i < texto.length; i++) {
    h = Math.imul(h ^ texto.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

function sfc32(a: number, b: number, c: number, d: number): () => number {
  return () => {
    a |= 0;
    b |= 0;
    c |= 0;
    d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}
