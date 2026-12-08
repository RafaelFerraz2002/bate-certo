import { describe, expect, it } from 'vitest';

import { lerMontante } from './montante.ts';

describe('lerMontante: valores do SAF-T (decimal do XML, ponto decimal, até 2 casas)', () => {
  it.each([
    ['1234.56', 123456],
    ['1234.5', 123450],
    ['1234', 123400],
    ['0.07', 7],
    ['0.00', 0],
    ['-0.00', 0],
    ['-12.30', -1230],
    ['+5', 500],
    ['.5', 50],
    ['-.05', -5],
    ['5.', 500],
    ['  250.10\n', 25010],
    ['0012.30', 1230],
    ['1234.500', 123450],
    ['0.000', 0],
    ['-7.1000', -710],
    ['1.234', null],
    ['1.2301', null],
    ['1,23', null],
    ['1 234.00', null],
    ['12.345', null],
    ['abc', null],
    ['1e3', null],
    ['.', null],
    ['-', null],
    ['99999999999999999.99', null],
  ])('%j → %s', (texto, esperado) => {
    expect(lerMontante(texto)).toBe(esperado);
  });

  it('sem valor conta como zero, como a app', () => {
    expect(lerMontante('')).toBe(0);
    expect(lerMontante('  ')).toBe(0);
  });
});
