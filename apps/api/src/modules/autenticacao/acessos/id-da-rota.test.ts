// Um identificador no caminho da API (#52): só algarismos, sem zeros à esquerda, e um inteiro seguro.

import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { IdDaRota, lerIdDaRota } from './id-da-rota.ts';

describe('lerIdDaRota', () => {
  it('lê um inteiro positivo, até 15 algarismos', () => {
    expect(lerIdDaRota('1')).toBe(1);
    expect(lerIdDaRota('12')).toBe(12);
    expect(lerIdDaRota('9'.repeat(15))).toBe(999_999_999_999_999);
  });

  it('recusa o resto: zero, sinal, zeros à esquerda, decimais, expoentes, espaços, longo demais ou não texto', () => {
    for (const texto of [
      '',
      '0',
      '-1',
      '+1',
      '01',
      '1.5',
      '1e3',
      ' 1',
      '1 ',
      'abc',
      '9'.repeat(16),
    ]) {
      expect(lerIdDaRota(texto), texto).toBeUndefined();
    }
    for (const valor of [undefined, null, 1, ['1']]) {
      expect(lerIdDaRota(valor)).toBeUndefined();
    }
  });
});

describe('IdDaRota', () => {
  it('dá o número, ou o 400 com o corpo do Nest', () => {
    const pipe = new IdDaRota();
    expect(pipe.transform('42')).toBe(42);
    expect(() => pipe.transform('abc')).toThrow(BadRequestException);
  });
});
