import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { cents, formatar, lerValor, percentagem, somar, type Cents } from './index.ts';

// ADR-001, secção 2: cêntimos inteiros, conversão por texto, percentagens com decimal.js e uma
// só regra de arredondamento (ROUND_HALF_UP provisório, #48).

const NBSP = '\u00a0';
const valorSeguro = fc.integer({ min: -Number.MAX_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER });

describe('cents', () => {
  it('aceita inteiros dentro do limite seguro', () => {
    expect(cents(1234)).toBe(1234);
  });

  it.each([1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    'recusa o que não é um inteiro seguro: %s',
    (n) => {
      expect(() => cents(n)).toThrow('Os cêntimos têm de ser um número inteiro');
    },
  );
});

describe('formatar', () => {
  it.each([
    [123456, `1${NBSP}234,56${NBSP}€`],
    [7, `0,07${NBSP}€`],
    [0, `0,00${NBSP}€`],
    [-123456, `-1${NBSP}234,56${NBSP}€`],
    [123456789012, `1${NBSP}234${NBSP}567${NBSP}890,12${NBSP}€`],
    [100, `1,00${NBSP}€`],
  ])('%s cêntimos → «%s» (espaço inseparável nos milhares e antes do €)', (valor, texto) => {
    expect(formatar(cents(valor))).toBe(texto);
  });
});

describe('somar', () => {
  it('soma cêntimos e devolve cêntimos', () => {
    expect(somar([cents(10), cents(20), cents(-5)])).toBe(25);
    expect(somar([])).toBe(0);
  });

  it('a ordem das parcelas não muda a soma, mesmo a passar pelo limite a meio (CodeRabbit)', () => {
    const maximo = cents(Number.MAX_SAFE_INTEGER);
    expect(somar([maximo, cents(1), cents(-1)])).toBe(Number.MAX_SAFE_INTEGER);
    expect(somar([maximo, cents(-1), cents(1)])).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('recusa uma soma que sai do limite exato', () => {
    expect(() => somar([cents(Number.MAX_SAFE_INTEGER), cents(1)])).toThrow(
      'A soma sai do limite exato',
    );
  });
});

describe('percentagem (decimal.js, ROUND_HALF_UP provisório)', () => {
  it.each([
    [10000, '23', 2300],
    [1234, '23', 284],
    [1000, '1.5', 15],
    [1, '50', 1],
    [3, '50', 2],
    [-3, '50', -2],
    [-1, '50', -1],
    [99, '0', 0],
  ])('%s cêntimos × %s %% → %s cêntimos', (valor, taxa, esperado) => {
    expect(percentagem(cents(valor), taxa)).toBe(esperado);
  });

  it('não arredonda a meio da conta, mesmo com muitas casas na taxa (CodeRabbit CLI)', () => {
    expect(percentagem(cents(1), '49.9999999999999999999')).toBe(0);
    expect(percentagem(cents(1), '50')).toBe(1);
  });

  it('aceita a taxa com vírgula', () => {
    expect(percentagem(cents(1000), '1,5')).toBe(15);
  });

  it.each(['', 'abc', '1e2', '12%'])('recusa uma taxa que não é um número: «%s»', (taxa) => {
    expect(() => percentagem(cents(100), taxa)).toThrow('Taxa inválida');
  });
});

describe('invariantes (fast-check)', () => {
  it('ler o que se formatou devolve o mesmo valor', () => {
    fc.assert(
      fc.property(valorSeguro, (n) => {
        const resultado = lerValor(formatar(cents(n)));
        expect(resultado).toEqual({ ok: true, valor: n });
      }),
    );
  });

  it('a ordem das parcelas não muda a soma, e a soma é exata', () => {
    const parcela = fc.integer({ min: -1_000_000_000, max: 1_000_000_000 });
    fc.assert(
      fc.property(fc.array(parcela, { maxLength: 50 }), (lista) => {
        const valores = lista.map((n) => cents(n));
        const total = somar(valores);
        expect(somar([...valores].reverse())).toBe(total);
        expect(BigInt(total)).toBe(lista.reduce((t, n) => t + BigInt(n), 0n));
      }),
    );
  });

  it('a percentagem dá sempre cêntimos inteiros, e 100 % devolve o valor', () => {
    const taxa = fc.integer({ min: 0, max: 10_000 }).map((t) => (t / 100).toString());
    fc.assert(
      fc.property(fc.integer({ min: -10_000_000, max: 10_000_000 }), taxa, (n, t) => {
        const resultado: Cents = percentagem(cents(n), t);
        expect(Number.isSafeInteger(resultado)).toBe(true);
        expect(percentagem(cents(n), '100')).toBe(n);
      }),
    );
  });
});
