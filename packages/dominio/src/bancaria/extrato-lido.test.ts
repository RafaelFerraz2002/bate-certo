import { cents, type Cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { criarDataCivil } from '../comum/index.ts';
import {
  paraMovimento,
  type CorrecaoMovimento,
  type ExtratoLido,
  type LadoMovimento,
  type Movimento,
  type MovimentoLido,
  type SaldoFinal,
  type SaldoInicial,
} from './extrato-lido.ts';

// Os descritivos e os valores são todos inventados.

const movimentoLido = (alteracoes: Partial<MovimentoLido> = {}): MovimentoLido => ({
  dataLancamento: criarDataCivil(2031, 3, 31),
  dataValor: criarDataCivil(2031, 4, 1),
  valor: cents(1234),
  lado: 'C',
  descritivo: 'TRF DE EXEMPLO FICTICIO',
  confianca: 1,
  estado: 'ok',
  dataPreenchida: false,
  ...alteracoes,
});

describe('paraMovimento', () => {
  it('R5: um crédito no extrato é dinheiro que entra na conta, com valor positivo', () => {
    expect(paraMovimento(movimentoLido({ valor: cents(1234), lado: 'C' })).valor).toBe(1234);
  });

  it('R5: um débito no extrato é dinheiro que sai da conta, com valor negativo', () => {
    expect(paraMovimento(movimentoLido({ valor: cents(1234), lado: 'D' })).valor).toBe(-1234);
  });

  it('R5: um só cêntimo conserva o sinal nos dois lados', () => {
    expect(paraMovimento(movimentoLido({ valor: cents(1), lado: 'C' })).valor).toBe(1);
    expect(paraMovimento(movimentoLido({ valor: cents(1), lado: 'D' })).valor).toBe(-1);
  });

  it('R5: o sinal e o valor absoluto conservam-se para qualquer valor e lado', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
        fc.constantFrom<LadoMovimento>('D', 'C'),
        (valor, lado) => {
          const movimento = paraMovimento(movimentoLido({ valor: cents(valor), lado }));
          expect(Math.abs(movimento.valor)).toBe(valor);
          expect(movimento.valor > 0).toBe(lado === 'C');
        },
      ),
    );
  });

  it('leva as datas e o descritivo do movimento lido', () => {
    const lido = movimentoLido({
      dataLancamento: criarDataCivil(2032, 2, 29),
      dataValor: criarDataCivil(2032, 3, 1),
      descritivo: 'COMISSAO INVENTADA',
    });
    expect(paraMovimento(lido)).toEqual({
      data: criarDataCivil(2032, 2, 29),
      dataValor: criarDataCivil(2032, 3, 1),
      valor: 1234,
      descritivo: 'COMISSAO INVENTADA',
    });
  });

  it('devolve um movimento congelado', () => {
    expect(Object.isFrozen(paraMovimento(movimentoLido()))).toBe(true);
  });

  it.each([0, -1234])(
    'recusa um valor lido que não é positivo (%s cêntimos): o sentido vem do lado',
    (valor) => {
      expect(() => paraMovimento(movimentoLido({ valor: cents(valor) }))).toThrow(
        'O valor de um movimento lido tem de ser positivo',
      );
    },
  );

  it.each(['C', 'D'] as const)(
    'recusa um valor lido que não é um número inteiro de cêntimos, nos dois lados (lado %s)',
    (lado) => {
      // A linha pode chegar de fora (JSON, base de dados) sem passar pelo `cents`.
      const lido = { ...movimentoLido({ lado }), valor: 1.5 } as unknown as MovimentoLido;
      expect(() => paraMovimento(lido)).toThrow('Os cêntimos têm de ser um número inteiro seguro');
    },
  );

  it.each(['c', 'Cr', ''])(
    'recusa um lado que não é D nem C («%s»), em vez de o tratar como débito (/code-review)',
    (lado) => {
      const lido = { ...movimentoLido(), lado } as unknown as MovimentoLido;
      expect(() => paraMovimento(lido)).toThrow('O lado de um movimento lido é D ou C');
    },
  );
});

describe('tipos do extrato lido', () => {
  it('um extrato lido junta os metadados, o período, os saldos com a origem, os movimentos e os avisos', () => {
    const extrato: ExtratoLido = {
      metadados: { banco: 'Banco Inventado', numeroExtrato: '3/2031' },
      periodo: { inicio: criarDataCivil(2031, 3, 1), fim: criarDataCivil(2031, 3, 31) },
      saldoInicial: { valor: cents(-500), origem: 'deduzido' },
      saldoFinal: { valor: cents(734), origem: 'totais' },
      movimentos: [movimentoLido({ posicao: { pagina: 1, topo: 120, fundo: 132 } })],
      avisos: ['O saldo inicial foi deduzido do primeiro movimento.'],
    };
    expect(extrato.movimentos.map(paraMovimento).map((m) => m.valor)).toEqual([1234]);
  });

  it('o saldo inicial não vem da linha de totais, e o final não se deduz do primeiro movimento', () => {
    expectTypeOf({ valor: cents(1), origem: 'totais' as const }).not.toExtend<SaldoInicial>();
    expectTypeOf({ valor: cents(1), origem: 'deduzido' as const }).not.toExtend<SaldoFinal>();
  });

  it('o dinheiro é sempre Cents: um número qualquer não entra (verificado pelo pnpm typecheck)', () => {
    expectTypeOf<MovimentoLido['valor']>().toEqualTypeOf<Cents>();
    expectTypeOf<Movimento['valor']>().toEqualTypeOf<Cents>();
    expectTypeOf({ ...movimentoLido(), valor: 1234 }).not.toExtend<MovimentoLido>();
    expectTypeOf({ ...movimentoLido(), saldoLido: 1234 }).not.toExtend<MovimentoLido>();
  });

  it('os tipos são readonly (verificado pelo pnpm typecheck)', () => {
    expectTypeOf<ExtratoLido['movimentos']>().toEqualTypeOf<readonly MovimentoLido[]>();
    expectTypeOf<ExtratoLido['avisos']>().toEqualTypeOf<readonly string[]>();

    const lido = movimentoLido();
    const movimento = paraMovimento(lido);
    expectTypeOf(() => {
      // @ts-expect-error o movimento lido não se altera: corrige-se com uma CorrecaoMovimento
      lido.valor = cents(1);
      // @ts-expect-error o movimento do domínio também é readonly
      movimento.valor = cents(1);
    }).toBeFunction();
  });

  it('uma correção guarda o campo, o valor lido e o valor novo, do mesmo tipo do campo', () => {
    const correcoes: readonly CorrecaoMovimento[] = [
      { movimento: 0, campo: 'valor', valorLido: cents(1234), valorNovo: cents(1243) },
      { movimento: 0, campo: 'lado', valorLido: 'C', valorNovo: 'D' },
      {
        movimento: 1,
        campo: 'dataLancamento',
        valorLido: criarDataCivil(2031, 3, 13),
        valorNovo: criarDataCivil(2031, 3, 31),
      },
      {
        movimento: 1,
        campo: 'descritivo',
        valorLido: 'RENDA FICT1CIA',
        valorNovo: 'RENDA FICTICIA',
      },
      { movimento: 2, campo: 'saldoLido', valorLido: undefined, valorNovo: cents(-50) },
    ];
    expect(correcoes.map((c) => c.campo)).toEqual([
      'valor',
      'lado',
      'dataLancamento',
      'descritivo',
      'saldoLido',
    ]);

    expectTypeOf({
      movimento: 0,
      campo: 'valor' as const,
      valorLido: cents(1),
      valorNovo: 'D' as const,
    }).not.toExtend<CorrecaoMovimento>();
  });
});
