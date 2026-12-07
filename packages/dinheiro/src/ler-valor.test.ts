import { describe, expect, it } from 'vitest';

import { lerValor } from './ler-valor.ts';

// GL-10 (Notion): como as pessoas do gabinete escrevem valores. Mais os casos que o GL-10 não
// cobre, aprovados pelo dono a 2026-12-07 (ticket #48).

function valor(texto: string): number {
  const resultado = lerValor(texto);
  if (!resultado.ok)
    throw new Error(`esperava um valor para «${texto}», veio o erro: ${resultado.erro}`);
  return resultado.valor;
}

function erro(texto: string): string {
  const resultado = lerValor(texto);
  if (resultado.ok) throw new Error(`esperava um erro para «${texto}», veio ${resultado.valor}`);
  return resultado.erro;
}

describe('GL-10: separadores', () => {
  it.each([
    ['1 234,56', 123456],
    ['1234.56', 123456],
    ['1234,5', 123450],
    ['1234.5', 123450],
    ['0,07', 7],
    ['12', 1200],
    ['1\u00a0234,56', 123456],
  ])('GL-10 o espaço separa os milhares e a vírgula ou o ponto os cêntimos: %s', (texto, cents) => {
    expect(valor(texto)).toBe(cents);
  });

  it.each([
    ['1.234,56', 123456],
    ['1,234.56', 123456],
    ['12.345.678,90', 1234567890],
  ])('GL-10 com ponto e vírgula, o último separa os cêntimos: %s', (texto, cents) => {
    expect(valor(texto)).toBe(cents);
  });

  it('GL-10 um ponto seguido de exatamente 3 algarismos é de milhares: 1.234 = 1 234,00 €', () => {
    expect(valor('1.234')).toBe(123400);
  });

  it('vários pontos de milhares: 1.234.567 = 1 234 567,00 €', () => {
    expect(valor('1.234.567')).toBe(123456700);
  });

  it('GL-10 uma vírgula seguida de 3 algarismos dá erro', () => {
    expect(erro('1,234')).toBe('Um valor só tem 2 casas decimais.');
  });

  it('um ponto seguido de 4 ou mais algarismos dá erro', () => {
    expect(erro('1.2345')).toBe('Um valor só tem 2 casas decimais.');
  });

  it('o espaço só separa grupos de 3 algarismos', () => {
    expect(erro('12 34')).toBe('Os milhares separam-se de 3 em 3 algarismos.');
    expect(erro('1 23,45')).toBe('Os milhares separam-se de 3 em 3 algarismos.');
  });

  it('pontos de milhares têm de estar todos certos', () => {
    expect(erro('1.23.456')).toBe('Os milhares separam-se de 3 em 3 algarismos.');
  });

  it('grupos de milhares vazios dão erro (CodeRabbit CLI)', () => {
    expect(erro('12..')).toBe('Os milhares separam-se de 3 em 3 algarismos.');
    expect(erro('1..234')).toBe('Os milhares separam-se de 3 em 3 algarismos.');
    expect(erro('1.234..')).toBe('Os milhares separam-se de 3 em 3 algarismos.');
  });
});

describe('sinais e símbolo do euro', () => {
  it.each([
    ['-12,34', -1234],
    ['\u221212,34', -1234],
    ['\u201312,34', -1234],
    ['+12,34', 1234],
    ['- 12,34', -1234],
  ])('aceita o sinal no início: %s', (texto, cents) => {
    expect(valor(texto)).toBe(cents);
  });

  it.each([
    ['12,34 €', 1234],
    ['€ 12,34', 1234],
    ['12,34€', 1234],
    ['-1 234,56 €', -123456],
  ])('ignora o símbolo do euro antes ou depois: %s', (texto, cents) => {
    expect(valor(texto)).toBe(cents);
  });

  it.each(['12€345', '1 €234,56', '12,€34'])(
    'um € no meio do valor dá erro (CodeRabbit): %s',
    (texto) => {
      expect(erro(texto)).toBe('Não é um valor em euros (por exemplo, 1 234,56).');
    },
  );

  it('zero negativo é zero', () => {
    expect(Object.is(valor('-0,00'), 0)).toBe(true);
  });
});

describe('erros', () => {
  it.each(['', '   ', '€'])('vazio: «%s»', (texto) => {
    expect(erro(texto)).toBe('Escreve um valor.');
  });

  it.each([',50', '12,', '12.', 'abc', '12a', '1,2,3', '--12', '12-', '(12,34)', '1e5'])(
    'texto que não é um valor: «%s»',
    (texto) => {
      expect(erro(texto)).toBe('Não é um valor em euros (por exemplo, 1 234,56).');
    },
  );

  it('valor acima do limite exato dos inteiros', () => {
    expect(erro('99 999 999 999 999,99')).toBe('Valor demasiado grande.');
  });

  it('o maior valor aceite ainda se lê exato', () => {
    expect(valor('90 071 992 547 409,91')).toBe(Number.MAX_SAFE_INTEGER);
  });
});
