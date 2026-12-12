import {
  criarGerador,
  data,
  type DataFicticia,
  type ExtratoFicticio,
} from '@bate-certo/dados-ficticios';
import { cents, somar } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { criarDataCivil, type DataCivil } from '../comum/index.ts';
import type { Movimento } from './extrato-lido.ts';
import {
  coberturaPorMes,
  dividirPorMes,
  TOLERANCIA_DA_COBERTURA,
  type ExtratoParaCobertura,
  type ExtratoParaDividir,
} from './por-mes.ts';

// Os extratos vêm do gerador de dados fictícios (#63) ou são inventados aqui, com valores pequenos.

const dataCivil = ({ ano, mes, dia }: DataFicticia): DataCivil => criarDataCivil(ano, mes, dia);

function doGerador(extrato: ExtratoFicticio, nome: string): ExtratoParaDividir {
  return {
    nome,
    exportavel: true,
    periodo: { inicio: dataCivil(extrato.inicio), fim: dataCivil(extrato.fim) },
    saldoInicial: extrato.saldoInicial,
    saldoFinal: extrato.saldoFinal,
    movimentos: extrato.movimentos.map((m) => ({
      data: dataCivil(m.dataLancamento),
      dataValor: dataCivil(m.dataValor),
      valor: m.valor,
      descritivo: m.descritivo,
    })),
  };
}

const d = (ano: number, mes: number, dia: number): DataCivil => criarDataCivil(ano, mes, dia);

const movimento = (dia: DataCivil, valor: number, dataValor: DataCivil = dia): Movimento => ({
  data: dia,
  dataValor,
  valor: cents(valor),
  descritivo: 'MOVIMENTO FICTICIO',
});

function extrato(
  nome: string,
  inicio: DataCivil,
  fim: DataCivil,
  saldoInicial: number,
  movimentos: readonly Movimento[] = [],
): ExtratoParaDividir {
  return {
    nome,
    exportavel: true,
    periodo: { inicio, fim },
    saldoInicial: cents(saldoInicial),
    saldoFinal: somar([cents(saldoInicial), ...movimentos.map((m) => m.valor)]),
    movimentos,
  };
}

const tipos = (avisos: readonly { readonly tipo: string }[]) => avisos.map((a) => a.tipo);

describe('dividirPorMes', () => {
  it('R10: um extrato de 15/01 a 15/02 dá janeiro e fevereiro, parciais, e fevereiro abre com o saldo do fim de janeiro', () => {
    const divisao = dividirPorMes([
      extrato('jan-fev.pdf', d(2031, 1, 15), d(2031, 2, 15), 1000, [
        movimento(d(2031, 1, 20), 300),
        movimento(d(2031, 2, 3), -50),
      ]),
    ]);

    expect(divisao.cancelada).toBe(false);
    expect(divisao.avisos).toEqual([]);
    const [janeiro, fevereiro] = divisao.meses;
    expect(divisao.meses).toHaveLength(2);
    expect(janeiro).toMatchObject({
      ano: 2031,
      mes: 1,
      nome: '2031-01',
      numeroExtrato: '1',
      periodo: { inicio: d(2031, 1, 15), fim: d(2031, 1, 31) },
      parcial: true,
      saldoInicial: 1000,
      saldoFinal: 1300,
    });
    expect(fevereiro).toMatchObject({
      numeroExtrato: '2',
      periodo: { inicio: d(2031, 2, 1), fim: d(2031, 2, 15) },
      parcial: true,
      saldoInicial: 1300,
      saldoFinal: 1250,
    });
    expect(fevereiro?.movimentos).toEqual([movimento(d(2031, 2, 3), -50)]);
  });

  it('R10: o mês é o da data de lançamento, mesmo com a data-valor no mês seguinte', () => {
    const { meses } = dividirPorMes([
      extrato('jan-fev.pdf', d(2031, 1, 1), d(2031, 2, 28), 0, [
        movimento(d(2031, 1, 31), 70, d(2031, 2, 2)),
      ]),
    ]);

    expect(meses.map((m) => m.movimentos.length)).toEqual([1, 0]);
    expect(meses[0]?.parcial).toBe(false);
    expect(meses[1]).toMatchObject({ parcial: false, saldoInicial: 70, saldoFinal: 70 });
  });

  it('um extrato de vários meses atravessa o fim do ano e o 29 de fevereiro, com os meses sem movimentos', () => {
    const { meses } = dividirPorMes([
      extrato('trimestre.pdf', d(2031, 12, 10), d(2032, 2, 29), 500, [
        movimento(d(2032, 2, 29), 25),
      ]),
    ]);

    expect(meses.map((m) => m.nome)).toEqual(['2031-12', '2032-01', '2032-02']);
    expect(meses.map((m) => m.parcial)).toEqual([true, false, false]);
    expect(meses.map((m) => m.saldoFinal)).toEqual([500, 500, 525]);
  });

  it('extratos seguidos da mesma conta juntam-se antes de se dividirem', () => {
    const { meses } = dividirPorMes([
      extrato('b.pdf', d(2031, 1, 16), d(2031, 2, 28), 110, [movimento(d(2031, 2, 1), 5)]),
      extrato('a.pdf', d(2031, 1, 1), d(2031, 1, 15), 100, [movimento(d(2031, 1, 2), 10)]),
    ]);

    expect(meses.map((m) => [m.saldoInicial, m.saldoFinal, m.parcial])).toEqual([
      [100, 110, false],
      [110, 115, false],
    ]);
  });

  it('um extrato coberto por outro (contido ou repetido) é ignorado, com o aviso, pela ordem de juntarExtratos', () => {
    const divisao = dividirPorMes([
      extrato('janeiro.pdf', d(2031, 1, 1), d(2031, 1, 31), 0, [movimento(d(2031, 1, 5), 9)]),
      extrato('quinzena.pdf', d(2031, 1, 1), d(2031, 1, 15), 0, [movimento(d(2031, 1, 5), 9)]),
      extrato('repetido.pdf', d(2031, 1, 1), d(2031, 1, 31), 0, [movimento(d(2031, 1, 5), 9)]),
    ]);

    expect(divisao.cancelada).toBe(false);
    expect(divisao.avisos.map((a) => [a.tipo, a.texto])).toEqual([
      ['ignorado', 'repetido.pdf: período já coberto por outro extrato. Fica de fora.'],
      ['ignorado', 'quinzena.pdf: período já coberto por outro extrato. Fica de fora.'],
    ]);
    expect(divisao.meses.map((m) => m.saldoFinal)).toEqual([9]);
  });

  it.each([
    [
      'uma sobreposição parcial',
      extrato('fevereiro.pdf', d(2031, 1, 25), d(2031, 2, 28), 0),
      'sobreposicao',
      'fevereiro.pdf sobrepõe-se ao extrato anterior: retire um deles.',
    ],
    [
      'um buraco',
      extrato('fevereiro.pdf', d(2031, 2, 3), d(2031, 2, 28), 0),
      'falta',
      'Falta o extrato entre o anterior e fevereiro.pdf.',
    ],
    [
      'um saldo inicial que não continua',
      extrato('fevereiro.pdf', d(2031, 2, 1), d(2031, 2, 28), 1),
      'saldo',
      'O saldo inicial de fevereiro.pdf não continua o anterior (ou falta um extrato pelo meio).',
    ],
  ])('%s cancela a conta, com a mensagem', (_caso, seguinte, motivo, texto) => {
    const divisao = dividirPorMes([
      extrato('janeiro.pdf', d(2031, 1, 1), d(2031, 1, 31), 0),
      seguinte,
    ]);

    expect(divisao.cancelada).toBe(true);
    expect(divisao.meses).toEqual([]);
    expect(divisao.avisos).toEqual([
      { tipo: 'cancelada', motivo, extrato: 'fevereiro.pdf', texto },
    ]);
  });

  it('só os extratos exportáveis contam: o que fica de fora pode deixar um buraco', () => {
    const divisao = dividirPorMes([
      extrato('janeiro.pdf', d(2031, 1, 1), d(2031, 1, 31), 0),
      { ...extrato('fevereiro.pdf', d(2031, 2, 1), d(2031, 2, 28), 0), exportavel: false },
      extrato('marco.pdf', d(2031, 3, 1), d(2031, 3, 31), 0),
    ]);

    expect(tipos(divisao.avisos)).toEqual(['naoExportaveis', 'cancelada']);
    expect(divisao.avisos[0]).toMatchObject({
      extratos: ['fevereiro.pdf'],
      texto: '1 extrato(s) que não se podem exportar ficaram de fora.',
    });
  });

  it('os extratos sem período ficam de fora, com o aviso', () => {
    const divisao = dividirPorMes([
      {
        nome: 'x.pdf',
        exportavel: true,
        saldoInicial: cents(0),
        saldoFinal: cents(0),
        movimentos: [],
      },
    ]);

    expect(divisao).toEqual({
      meses: [],
      cancelada: false,
      avisos: [
        { tipo: 'semPeriodo', extrato: 'x.pdf', texto: 'x.pdf: sem período. Fica de fora.' },
      ],
    });
  });

  it('um movimento com a data fora dos meses dos extratos cancela a conta, em vez de se perder', () => {
    const divisao = dividirPorMes([
      extrato('janeiro.pdf', d(2031, 1, 1), d(2031, 1, 31), 0, [movimento(d(2031, 3, 2), 4)]),
    ]);

    expect(divisao.cancelada).toBe(true);
    expect(divisao.avisos).toEqual([
      {
        tipo: 'cancelada',
        motivo: 'movimentoForaDosMeses',
        extrato: 'janeiro.pdf',
        texto: 'janeiro.pdf tem um movimento de 02/03/2031, fora dos meses dos extratos.',
      },
    ]);
  });

  it('os extremos do calendário (ano 0001 e ano 9999) não dão erro', () => {
    const { meses } = dividirPorMes([
      extrato('inicio.pdf', d(1, 1, 1), d(1, 2, 3), 0),
      extrato('fim.pdf', d(9999, 12, 1), d(9999, 12, 31), 0),
    ]);
    expect(meses).toEqual([]); // há um buraco: a conta é cancelada

    const ultimo = dividirPorMes([extrato('fim.pdf', d(9999, 11, 20), d(9999, 12, 31), 0)]);
    expect(ultimo.meses.map((m) => m.nome)).toEqual(['9999-11', '9999-12']);
  });

  it('sem extratos, não há meses nem avisos; o resultado fica congelado', () => {
    const divisao = dividirPorMes([]);
    expect(divisao).toEqual({ meses: [], cancelada: false, avisos: [] });
    expect(Object.isFrozen(divisao)).toBe(true);
    const mes = dividirPorMes([extrato('a.pdf', d(2031, 1, 1), d(2031, 1, 31), 0)]).meses[0];
    expect(Object.isFrozen(mes)).toBe(true);
    expect(Object.isFrozen(mes?.movimentos)).toBe(true);
  });

  it('R10 e R4: a soma dos meses é a dos extratos, e cada mês abre com o saldo do anterior (fast-check, com o gerador)', () => {
    fc.assert(
      fc.property(
        fc.integer(),
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 70 }),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 28 }),
        (semente, quantidade, diasPorExtrato, mes, dia) => {
          const gerador = criarGerador(semente);
          const conta = gerador.gabinetes()[0]?.empresas[0]?.contas[0];
          if (conta === undefined) throw new Error('O gerador não deu nenhuma conta.');
          const ficticios = gerador.extratosSeguidos(conta, {
            quantidade,
            diasPorExtrato,
            inicio: data(2031, mes, dia),
          });
          const divisao = dividirPorMes(ficticios.map((e, i) => doGerador(e, `${i}.pdf`)));
          const todos = ficticios.flatMap((e) => e.movimentos.map((m) => m.valor));
          const dosMeses = divisao.meses.flatMap((m) => m.movimentos.map((x) => x.valor));

          expect(divisao.avisos).toEqual([]);
          expect(somar(dosMeses)).toBe(somar(todos));
          expect(dosMeses).toHaveLength(todos.length);
          expect(divisao.meses[0]?.saldoInicial).toBe(ficticios[0]?.saldoInicial);
          expect(divisao.meses.at(-1)?.saldoFinal).toBe(ficticios.at(-1)?.saldoFinal);
          divisao.meses.forEach((m, i) => {
            expect(m.saldoFinal).toBe(somar([m.saldoInicial, ...m.movimentos.map((x) => x.valor)]));
            expect(m.movimentos.every((x) => x.data.ano === m.ano && x.data.mes === m.mes)).toBe(
              true,
            );
            const seguinte = divisao.meses[i + 1];
            if (seguinte !== undefined) expect(seguinte.saldoInicial).toBe(m.saldoFinal);
          });
        },
      ),
    );
  });
});

describe('coberturaPorMes', () => {
  const comEstado = (
    inicio: DataCivil,
    fim: DataCivil,
    estado: ExtratoParaCobertura['estado'] = 'confere',
  ): ExtratoParaCobertura => ({ periodo: { inicio, fim }, estado });

  it(`R10: um mês está coberto com pelo menos (dias do mês − ${TOLERANCIA_DA_COBERTURA}) dias cobertos (31 dias)`, () => {
    const cobertura = coberturaPorMes([
      comEstado(d(2031, 1, 4), d(2031, 2, 3)),
      comEstado(d(2031, 3, 1), d(2031, 3, 27)),
    ]);

    expect(cobertura).toEqual([
      { ano: 2031, mes: 1, diasCobertos: 28, diasDoMes: 31, coberto: true },
      { ano: 2031, mes: 2, diasCobertos: 3, diasDoMes: 28, coberto: false },
      { ano: 2031, mes: 3, diasCobertos: 27, diasDoMes: 31, coberto: false },
    ]);
  });

  it('R10: fevereiro de um ano bissexto tem 29 dias, e os dias de extratos sobrepostos contam uma vez', () => {
    const cobertura = coberturaPorMes([
      comEstado(d(2032, 2, 4), d(2032, 2, 20)),
      comEstado(d(2032, 2, 10), d(2032, 2, 29), 'avisos'),
    ]);
    expect(cobertura).toEqual([
      { ano: 2032, mes: 2, diasCobertos: 26, diasDoMes: 29, coberto: true },
    ]);
  });

  it('os extratos que não conferem não contam (mas o mês aparece), e os sem período ficam de fora', () => {
    const cobertura = coberturaPorMes([
      comEstado(d(2031, 4, 1), d(2031, 4, 30), 'nao_confere'),
      comEstado(d(2031, 6, 1), d(2031, 6, 30), 'sem_saldo_final'),
      { estado: 'confere' },
    ]);
    expect(cobertura.map((m) => [m.mes, m.diasCobertos, m.coberto])).toEqual([
      [4, 0, false],
      [5, 0, false],
      [6, 30, true],
    ]);
  });

  it('nos extremos do calendário não dá erro; sem extratos, não há meses', () => {
    expect(coberturaPorMes([])).toEqual([]);
    expect(coberturaPorMes([comEstado(d(1, 1, 1), d(1, 1, 31))])).toEqual([
      { ano: 1, mes: 1, diasCobertos: 31, diasDoMes: 31, coberto: true },
    ]);
    expect(coberturaPorMes([comEstado(d(9999, 12, 5), d(9999, 12, 31))])).toEqual([
      { ano: 9999, mes: 12, diasCobertos: 27, diasDoMes: 31, coberto: false },
    ]);
  });
});
