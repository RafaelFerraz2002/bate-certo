import { describe, expect, it } from 'vitest';

import { criarDataCivil } from './data-civil.ts';
import { DATAS_PRIMAVERA, lerDataPrimavera } from './data-primavera.ts';

// Datas inventadas. Os números de série do Excel conferem-se com a regra do Excel: o dia 1 é
// 01/01/1900 e, a partir de março de 1900, o número é a contagem de dias desde 30/12/1899.

describe('lerDataPrimavera: datas normais', () => {
  it('lê AAAA-MM-DD e guarda o mês como período', () => {
    expect(lerDataPrimavera('2031-04-17')).toEqual({
      data: criarDataCivil(2031, 4, 17),
      periodo: 4,
    });
  });

  it('lê DD-MM-AAAA com -, / ou .', () => {
    const esperado = { data: criarDataCivil(2031, 4, 17), periodo: 4 };
    expect(lerDataPrimavera('17-04-2031')).toEqual(esperado);
    expect(lerDataPrimavera('17/04/2031')).toEqual(esperado);
    expect(lerDataPrimavera('17.04.2031')).toEqual(esperado);
  });

  it('aceita separadores misturados em DD-MM-AAAA, como a app', () => {
    expect(lerDataPrimavera('17/04.2031')?.data).toEqual(criarDataCivil(2031, 4, 17));
  });

  it('ignora os espaços à volta', () => {
    expect(lerDataPrimavera('  2031-04-17 ')?.data).toEqual(criarDataCivil(2031, 4, 17));
  });

  it('devolve um resultado congelado', () => {
    const lida = lerDataPrimavera('2031-04-17');
    expect(Object.isFrozen(lida)).toBe(true);
    expect(Object.isFrozen(lida?.data)).toBe(true);
  });
});

describe('lerDataPrimavera: meses especiais do Primavera ⚠️', () => {
  it('mês 00 (abertura) passa a 1 de janeiro, com período 0', () => {
    const esperado = { data: criarDataCivil(2031, 1, 1), periodo: 0 };
    expect(lerDataPrimavera('2031-00-31')).toEqual(esperado);
    expect(lerDataPrimavera('31-00-2031')).toEqual(esperado);
    expect(lerDataPrimavera('2031-00-00')).toEqual(esperado);
  });

  it('meses 13 a 15 (apuramento e regularizações) passam a 31 de dezembro, com o período original', () => {
    expect(lerDataPrimavera('2031-13-31')).toEqual({
      data: criarDataCivil(2031, 12, 31),
      periodo: 13,
    });
    expect(lerDataPrimavera('05-14-2031')).toEqual({
      data: criarDataCivil(2031, 12, 31),
      periodo: 14,
    });
    expect(lerDataPrimavera('2031-15-01')).toEqual({
      data: criarDataCivil(2031, 12, 31),
      periodo: 15,
    });
  });

  it('recusa um mês acima de 15', () => {
    expect(() => lerDataPrimavera('2031-16-01')).toThrow(
      'Data impossível: 01/16/2031 (o mês vai de 1 a 12).',
    );
  });
});

describe('lerDataPrimavera: número de série do Excel ⚠️', () => {
  it('converte o número de série na data, com o mês como período', () => {
    expect(lerDataPrimavera(45658)).toEqual({ data: criarDataCivil(2025, 1, 1), periodo: 1 });
    expect(lerDataPrimavera(47123)).toEqual({ data: criarDataCivil(2029, 1, 5), periodo: 1 });
  });

  it('ignora as horas (a parte decimal)', () => {
    expect(lerDataPrimavera(47000.75)?.data).toEqual(criarDataCivil(2028, 9, 4));
  });

  it('só aceita números estritamente entre 20000 e 80000, como a app', () => {
    expect(lerDataPrimavera(20000)).toBeNull();
    expect(lerDataPrimavera(20001)?.data).toEqual(criarDataCivil(1954, 10, 4));
    expect(lerDataPrimavera(79999)?.data).toEqual(criarDataCivil(2119, 1, 10));
    expect(lerDataPrimavera(80000)).toBeNull();
    expect(lerDataPrimavera(Number.NaN)).toBeNull();
  });

  it('não lê como série um número escrito em texto', () => {
    expect(lerDataPrimavera('45658')).toBeNull();
  });
});

describe('lerDataPrimavera: o que não é data', () => {
  it('devolve null quando o formato não é reconhecido', () => {
    expect(lerDataPrimavera('')).toBeNull();
    expect(lerDataPrimavera('Data')).toBeNull();
    expect(lerDataPrimavera('2031/04/17')).toBeNull();
    expect(lerDataPrimavera('17-4-2031')).toBeNull();
    expect(lerDataPrimavera('2031-04-17T10:00')).toBeNull();
  });

  it('dá erro, em português, numa data impossível num formato reconhecido', () => {
    expect(() => lerDataPrimavera('2031-02-30')).toThrow(
      'Data impossível: 30/02/2031 (o mês só tem 28 dias).',
    );
    expect(() => lerDataPrimavera('45-01-2031')).toThrow('o mês só tem 31 dias');
    expect(() => lerDataPrimavera('2031-04-00')).toThrow('o dia vai de 1 a 30');
  });
});

describe('DATAS_PRIMAVERA', () => {
  it('junta as constantes provisórias num só objeto congelado', () => {
    expect(Object.isFrozen(DATAS_PRIMAVERA)).toBe(true);
    expect(DATAS_PRIMAVERA).toEqual({
      serieExcelAcimaDe: 20000,
      serieExcelAbaixoDe: 80000,
      serieExcelDiaZero: criarDataCivil(1899, 12, 30),
      mesAbertura: 0,
      primeiroMesApuramento: 13,
      ultimoMesApuramento: 15,
    });
  });
});
