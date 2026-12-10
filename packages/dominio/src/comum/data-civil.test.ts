import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  compararDatas,
  criarDataCivil,
  diaAnterior,
  diasEntre,
  diaSeguinte,
  fimDoMes,
  formatarData,
  somarDias,
  type DataCivil,
} from './data-civil.ts';

/** Atalho para os testes: as datas são todas inventadas. */
const d = (ano: number, mes: number, dia: number): DataCivil => criarDataCivil(ano, mes, dia);

/** Qualquer data válida entre 1900 e 2199 (cobre séculos bissextos e não bissextos). */
const dataQualquer = fc
  .record({
    ano: fc.integer({ min: 1900, max: 2199 }),
    mes: fc.integer({ min: 1, max: 12 }),
    dia: fc.integer({ min: 1, max: 31 }),
  })
  .map(({ ano, mes, dia }) => d(ano, mes, Math.min(dia, fimDoMes(d(ano, mes, 1)).dia)));

describe('criarDataCivil', () => {
  it('guarda o ano, o mês e o dia, sem hora nem fuso', () => {
    expect(d(2031, 4, 17)).toEqual({ ano: 2031, mes: 4, dia: 17 });
  });

  it('devolve uma data congelada', () => {
    expect(Object.isFrozen(d(2031, 4, 17))).toBe(true);
  });

  it('aceita o 29 de fevereiro num ano bissexto', () => {
    expect(d(2028, 2, 29)).toEqual({ ano: 2028, mes: 2, dia: 29 });
    expect(d(2000, 2, 29)).toEqual({ ano: 2000, mes: 2, dia: 29 });
  });

  it('recusa o 29 de fevereiro num ano que não é bissexto', () => {
    expect(() => d(2027, 2, 29)).toThrow('Data impossível: 29/02/2027 (o mês só tem 28 dias).');
    expect(() => d(2100, 2, 29)).toThrow('o mês só tem 28 dias');
  });

  it('recusa o dia 31 num mês de 30 dias e o dia 0', () => {
    expect(() => d(2031, 4, 31)).toThrow('o mês só tem 30 dias');
    expect(() => d(2031, 4, 0)).toThrow('Data impossível: 00/04/2031 (o dia vai de 1 a 30).');
  });

  it('recusa um mês fora de 1 a 12', () => {
    expect(() => d(2031, 0, 1)).toThrow('Data impossível: 01/00/2031 (o mês vai de 1 a 12).');
    expect(() => d(2031, 13, 1)).toThrow('o mês vai de 1 a 12');
  });

  it('recusa um ano fora de 1 a 9999', () => {
    expect(() => d(0, 1, 1)).toThrow('o ano vai de 1 a 9999');
    expect(() => d(10000, 1, 1)).toThrow('o ano vai de 1 a 9999');
  });

  it('recusa números que não são inteiros', () => {
    expect(() => d(2031, 4, 1.5)).toThrow('o dia vai de 1 a 30');
    expect(() => d(2031, Number.NaN, 1)).toThrow('o mês vai de 1 a 12');
    expect(() => d(2031.5, 4, 1)).toThrow('o ano vai de 1 a 9999');
  });
});

describe('compararDatas', () => {
  it('é negativo, zero ou positivo conforme a primeira data vem antes, é igual ou vem depois', () => {
    expect(compararDatas(d(2031, 4, 17), d(2031, 4, 18))).toBeLessThan(0);
    expect(compararDatas(d(2031, 4, 17), d(2031, 4, 17))).toBe(0);
    expect(compararDatas(d(2031, 5, 1), d(2031, 4, 30))).toBeGreaterThan(0);
    expect(compararDatas(d(2032, 1, 1), d(2031, 12, 31))).toBeGreaterThan(0);
  });

  it('serve para ordenar uma lista de datas', () => {
    const datas = [d(2031, 12, 31), d(2030, 1, 1), d(2031, 1, 31), d(2031, 1, 2)];
    expect([...datas].sort(compararDatas)).toEqual([
      d(2030, 1, 1),
      d(2031, 1, 2),
      d(2031, 1, 31),
      d(2031, 12, 31),
    ]);
  });

  it('tem o mesmo sinal que diasEntre', () => {
    fc.assert(
      fc.property(dataQualquer, dataQualquer, (a, b) => {
        expect(Math.sign(compararDatas(a, b))).toBe(-Math.sign(diasEntre(a, b)) || 0);
      }),
    );
  });
});

describe('diasEntre', () => {
  it('conta os dias da primeira data até à segunda', () => {
    expect(diasEntre(d(2031, 4, 17), d(2031, 4, 17))).toBe(0);
    expect(diasEntre(d(2031, 4, 17), d(2031, 5, 1))).toBe(14);
    expect(diasEntre(d(2031, 5, 1), d(2031, 4, 17))).toBe(-14);
  });

  it('atravessa o fim do ano e os anos bissextos', () => {
    expect(diasEntre(d(2031, 12, 31), d(2032, 1, 1))).toBe(1);
    expect(diasEntre(d(2028, 2, 28), d(2028, 3, 1))).toBe(2);
    expect(diasEntre(d(2027, 2, 28), d(2027, 3, 1))).toBe(1);
    expect(diasEntre(d(2028, 1, 1), d(2029, 1, 1))).toBe(366);
    expect(diasEntre(d(2027, 1, 1), d(2028, 1, 1))).toBe(365);
  });

  it('conta uma janela de 45 dias sem depender da hora nem do fuso', () => {
    expect(diasEntre(d(2031, 3, 1), d(2031, 4, 15))).toBe(45);
  });

  it('recusa um objeto com uma data impossível', () => {
    const impossivel = { ano: 2031, mes: 2, dia: 30 };
    expect(() => diasEntre(impossivel, d(2031, 3, 1))).toThrow('Data impossível: 30/02/2031');
  });

  it('muda de sinal quando se trocam as datas', () => {
    fc.assert(
      fc.property(dataQualquer, dataQualquer, (a, b) => {
        // `|| 0` normaliza o -0 do mesmo dia (o toBe distingue +0 de -0).
        expect(diasEntre(a, b)).toBe(-diasEntre(b, a) || 0);
      }),
      // O mesmo dia corre sempre: dá 0 nos dois sentidos.
      { examples: [[d(2031, 4, 17), d(2031, 4, 17)]] },
    );
  });
});

describe('somarDias', () => {
  it('soma e subtrai dias, mudando de mês e de ano', () => {
    expect(somarDias(d(2031, 4, 17), 0)).toEqual(d(2031, 4, 17));
    expect(somarDias(d(2031, 1, 31), 1)).toEqual(d(2031, 2, 1));
    expect(somarDias(d(2031, 12, 31), 1)).toEqual(d(2032, 1, 1));
    expect(somarDias(d(2031, 3, 1), -1)).toEqual(d(2031, 2, 28));
    expect(somarDias(d(2032, 3, 1), -1)).toEqual(d(2032, 2, 29));
    expect(somarDias(d(2031, 3, 1), 45)).toEqual(d(2031, 4, 15));
  });

  it('devolve uma data congelada', () => {
    expect(Object.isFrozen(somarDias(d(2031, 4, 17), 3))).toBe(true);
  });

  it('recusa um número de dias que não seja inteiro', () => {
    expect(() => somarDias(d(2031, 4, 17), 1.5)).toThrow(
      'O número de dias tem de ser um inteiro (veio 1.5).',
    );
  });

  it('recusa um resultado fora dos anos 1 a 9999', () => {
    expect(() => somarDias(d(9999, 12, 31), 1)).toThrow('o ano vai de 1 a 9999');
  });

  it('chega à segunda data somando os dias entre as duas', () => {
    fc.assert(
      fc.property(dataQualquer, dataQualquer, (a, b) => {
        expect(somarDias(a, diasEntre(a, b))).toEqual(b);
      }),
    );
  });

  it('desfaz uma soma com a subtração dos mesmos dias', () => {
    fc.assert(
      fc.property(dataQualquer, fc.integer({ min: -20000, max: 20000 }), (a, n) => {
        expect(diasEntre(a, somarDias(a, n))).toBe(n);
      }),
    );
  });
});

describe('diaAnterior e diaSeguinte', () => {
  it('passam o fim do mês, o 29 de fevereiro e a passagem de ano', () => {
    expect(diaSeguinte(d(2031, 4, 30))).toEqual(d(2031, 5, 1));
    expect(diaSeguinte(d(2032, 2, 28))).toEqual(d(2032, 2, 29));
    expect(diaSeguinte(d(2032, 2, 29))).toEqual(d(2032, 3, 1));
    expect(diaSeguinte(d(2031, 12, 31))).toEqual(d(2032, 1, 1));
    expect(diaAnterior(d(2032, 1, 1))).toEqual(d(2031, 12, 31));
    expect(diaAnterior(d(2032, 3, 1))).toEqual(d(2032, 2, 29));
    expect(diaAnterior(d(2031, 5, 1))).toEqual(d(2031, 4, 30));
  });

  it('um desfaz o outro', () => {
    fc.assert(
      fc.property(dataQualquer, (a) => {
        expect(diaAnterior(diaSeguinte(a))).toEqual(a);
        expect(diasEntre(a, diaSeguinte(a))).toBe(1);
      }),
    );
  });
});

describe('fimDoMes', () => {
  it('dá o último dia do mês da data', () => {
    expect(fimDoMes(d(2031, 1, 5))).toEqual(d(2031, 1, 31));
    expect(fimDoMes(d(2031, 4, 30))).toEqual(d(2031, 4, 30));
    expect(fimDoMes(d(2031, 2, 1))).toEqual(d(2031, 2, 28));
    expect(fimDoMes(d(2032, 2, 1))).toEqual(d(2032, 2, 29));
    expect(fimDoMes(d(2100, 2, 1))).toEqual(d(2100, 2, 28));
    expect(fimDoMes(d(2031, 12, 1))).toEqual(d(2031, 12, 31));
  });

  it('é sempre a véspera do dia 1 do mês seguinte', () => {
    fc.assert(
      fc.property(dataQualquer, (a) => {
        const fim = fimDoMes(a);
        expect(diaSeguinte(fim).dia).toBe(1);
        expect(fim.mes).toBe(a.mes);
        expect(fim.ano).toBe(a.ano);
      }),
    );
  });
});

describe('formatarData', () => {
  it('escreve a data como em Portugal, DD/MM/AAAA, com dois algarismos no dia e no mês', () => {
    expect(formatarData(d(2031, 3, 5))).toBe('05/03/2031');
    expect(formatarData(d(2031, 12, 31))).toBe('31/12/2031');
  });

  it('escreve o ano sempre com quatro algarismos', () => {
    expect(formatarData(d(1, 1, 1))).toBe('01/01/0001');
    expect(formatarData(d(987, 6, 7))).toBe('07/06/0987');
  });

  it('na mensagem de uma data impossível, o ano aparece como veio', () => {
    expect(() => d(-1, 1, 1)).toThrow('Data impossível: 01/01/-1 (o ano vai de 1 a 9999).');
    expect(() => d(0, 1, 1)).toThrow('Data impossível: 01/01/0000 (o ano vai de 1 a 9999).');
  });
});
