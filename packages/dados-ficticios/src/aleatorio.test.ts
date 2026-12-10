import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { criarAleatorio } from './aleatorio.ts';

// ADR-005, secção 7: a mesma semente dá sempre os mesmos dados, sem Math.random() nem relógio.

const sequencia = (semente: number | string, n = 20) => {
  const aleatorio = criarAleatorio(semente);
  return Array.from({ length: n }, () => aleatorio.proximo());
};

describe('criarAleatorio', () => {
  it('a mesma semente dá a mesma sequência', () => {
    fc.assert(
      fc.property(fc.oneof(fc.integer(), fc.string()), (semente) => {
        expect(sequencia(semente)).toEqual(sequencia(semente));
      }),
    );
  });

  it('sementes diferentes dão sequências diferentes', () => {
    expect(sequencia(1)).not.toEqual(sequencia(2));
    expect(sequencia('a')).not.toEqual(sequencia('b'));
  });

  it('a semente numérica e a mesma em texto não se confundem com outras', () => {
    expect(sequencia(12)).not.toEqual(sequencia(21));
  });

  it('proximo dá sempre um número em [0, 1)', () => {
    const valores = sequencia(7, 5000);
    expect(valores.every((v) => v >= 0 && v < 1)).toBe(true);
  });

  it('inteiro inclui os dois extremos e não sai deles', () => {
    const aleatorio = criarAleatorio(3);
    const vistos = new Set(Array.from({ length: 500 }, () => aleatorio.inteiro(-2, 2)));
    expect([...vistos].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
  });

  it('inteiro recusa limites trocados ou com casas decimais', () => {
    const aleatorio = criarAleatorio(3);
    expect(() => aleatorio.inteiro(5, 1)).toThrow(RangeError);
    expect(() => aleatorio.inteiro(0.5, 1)).toThrow(RangeError);
  });

  it('escolher devolve um elemento da lista e recusa a lista vazia', () => {
    const aleatorio = criarAleatorio(4);
    const opcoes = ['a', 'b', 'c'] as const;
    for (let i = 0; i < 50; i++) expect(opcoes).toContain(aleatorio.escolher(opcoes));
    expect(() => aleatorio.escolher([])).toThrow(RangeError);
  });

  it('sorte(0) nunca acontece e sorte(1) acontece sempre', () => {
    const aleatorio = criarAleatorio(5);
    for (let i = 0; i < 50; i++) {
      expect(aleatorio.sorte(0)).toBe(false);
      expect(aleatorio.sorte(1)).toBe(true);
    }
  });

  it('baralhar devolve os mesmos elementos noutra lista, sem mexer na original', () => {
    const original = [1, 2, 3, 4, 5, 6, 7, 8];
    const baralhada = criarAleatorio(6).baralhar(original);
    expect(original).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...baralhada].sort((a, b) => a - b)).toEqual(original);
  });

  it('derivar dá o mesmo fluxo para o mesmo rótulo, gaste-se ou não o fluxo de origem', () => {
    const a = criarAleatorio(8);
    const antes = a.derivar('extrato').proximo();
    a.proximo();
    a.proximo();
    expect(a.derivar('extrato').proximo()).toBe(antes);
    expect(criarAleatorio(8).derivar('extrato').proximo()).toBe(antes);
  });

  it('derivar com rótulos diferentes dá fluxos diferentes', () => {
    const a = criarAleatorio(9);
    expect(a.derivar('x').proximo()).not.toBe(a.derivar('y').proximo());
  });
});
