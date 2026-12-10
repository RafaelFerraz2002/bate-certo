import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { compararDatas, data, diasEntre, diasNoMes, somarDias } from './datas.ts';

describe('datas do gerador', () => {
  it('diasNoMes conta os anos bissextos', () => {
    expect(diasNoMes(2026, 2)).toBe(28);
    expect(diasNoMes(2028, 2)).toBe(29);
    expect(diasNoMes(2100, 2)).toBe(28);
    expect(diasNoMes(2000, 2)).toBe(29);
    expect(diasNoMes(2026, 4)).toBe(30);
    expect(diasNoMes(2026, 12)).toBe(31);
  });

  it('data recusa dias que não existem', () => {
    expect(() => data(2026, 2, 29)).toThrow(RangeError);
    expect(() => data(2026, 13, 1)).toThrow(RangeError);
    expect(() => data(2026, 1, 0)).toThrow(RangeError);
    expect(data(2028, 2, 29)).toEqual({ ano: 2028, mes: 2, dia: 29 });
  });

  it('somarDias atravessa o mês, o ano e o 29 de fevereiro', () => {
    expect(somarDias(data(2026, 1, 31), 1)).toEqual(data(2026, 2, 1));
    expect(somarDias(data(2026, 12, 31), 1)).toEqual(data(2027, 1, 1));
    expect(somarDias(data(2028, 2, 28), 1)).toEqual(data(2028, 2, 29));
    expect(somarDias(data(2027, 1, 1), -1)).toEqual(data(2026, 12, 31));
  });

  it('diasEntre é o inverso de somarDias', () => {
    fc.assert(
      fc.property(fc.integer({ min: -800, max: 800 }), (dias) => {
        const inicio = data(2026, 3, 15);
        expect(diasEntre(inicio, somarDias(inicio, dias))).toBe(dias);
      }),
    );
  });

  it('compararDatas ordena por ano, mês e dia', () => {
    expect(compararDatas(data(2026, 1, 2), data(2026, 1, 1))).toBeGreaterThan(0);
    expect(compararDatas(data(2025, 12, 31), data(2026, 1, 1))).toBeLessThan(0);
    expect(compararDatas(data(2026, 5, 5), data(2026, 5, 5))).toBe(0);
  });
});

describe('anos das datas do gerador', () => {
  it('só aceita anos de 4 algarismos (o Date.UTC passa os anos 0 a 99 para 1900)', () => {
    expect(() => data(50, 1, 1)).toThrow(RangeError);
    expect(() => data(999, 12, 31)).toThrow(RangeError);
    expect(() => data(10_000, 1, 1)).toThrow(RangeError);
    expect(somarDias(data(1000, 1, 1), 0)).toEqual(data(1000, 1, 1));
  });
});
