import { describe, expect, it } from 'vitest';
import { ESPERA_MAXIMA_MS, esperaDepoisDeFalhas, esperaQueFalta } from './espera.ts';

const SEGUNDO = 1000;
const QUANDO = new Date('2031-03-14T10:00:00.000Z');
const depois = (ms: number): Date => new Date(QUANDO.getTime() + ms);

describe('esperaDepoisDeFalhas (ADR-004, secção 9: espera crescente depois de várias falhas)', () => {
  it('não espera até à 4.ª falha seguida', () => {
    for (const falhas of [0, 1, 2, 3, 4]) expect(esperaDepoisDeFalhas(falhas)).toBe(0);
  });

  it('a partir da 5.ª falha espera 2^(falhas − 5) segundos: 1 s, 2 s, 4 s…', () => {
    expect(esperaDepoisDeFalhas(5)).toBe(1 * SEGUNDO);
    expect(esperaDepoisDeFalhas(6)).toBe(2 * SEGUNDO);
    expect(esperaDepoisDeFalhas(7)).toBe(4 * SEGUNDO);
    expect(esperaDepoisDeFalhas(14)).toBe(512 * SEGUNDO);
  });

  it('nunca passa de 15 minutos', () => {
    expect(ESPERA_MAXIMA_MS).toBe(15 * 60 * SEGUNDO);
    expect(esperaDepoisDeFalhas(15)).toBe(ESPERA_MAXIMA_MS); // 1024 s > 900 s
    expect(esperaDepoisDeFalhas(1_000)).toBe(ESPERA_MAXIMA_MS);
  });

  it('com uma contagem enorme ou fora do intervalo seguro, o 2^n não rebenta: fica o teto', () => {
    for (const falhas of [2 ** 31 - 1, Number.MAX_SAFE_INTEGER, Number.MAX_VALUE, Infinity]) {
      expect(esperaDepoisDeFalhas(falhas)).toBe(ESPERA_MAXIMA_MS);
    }
  });

  it('uma contagem que não é um número espera o teto (falha fechada); uma negativa não espera', () => {
    expect(esperaDepoisDeFalhas(Number.NaN)).toBe(ESPERA_MAXIMA_MS);
    expect(esperaDepoisDeFalhas(-1)).toBe(0);
    expect(esperaDepoisDeFalhas(-Infinity)).toBe(0);
  });
});

describe('esperaQueFalta', () => {
  it('sem falhas registadas não espera', () => {
    expect(esperaQueFalta(9, null, QUANDO)).toBe(0);
  });

  it('conta a espera a partir da última falha e acaba no instante exato', () => {
    expect(esperaQueFalta(6, QUANDO, QUANDO)).toBe(2 * SEGUNDO);
    expect(esperaQueFalta(6, QUANDO, depois(1_500))).toBe(500);
    expect(esperaQueFalta(6, QUANDO, depois(2 * SEGUNDO - 1))).toBe(1);
    expect(esperaQueFalta(6, QUANDO, depois(2 * SEGUNDO))).toBe(0);
    expect(esperaQueFalta(6, QUANDO, depois(60 * SEGUNDO))).toBe(0);
  });

  it('com o relógio para trás (antes da última falha), não prende a conta: deixa tentar', () => {
    expect(esperaQueFalta(20, QUANDO, depois(-60 * 60 * SEGUNDO))).toBe(0);
    expect(esperaQueFalta(20, QUANDO, depois(-1))).toBe(0);
  });

  it('nunca falta mais do que o teto', () => {
    expect(esperaQueFalta(2 ** 31 - 1, QUANDO, QUANDO)).toBe(ESPERA_MAXIMA_MS);
  });
});
