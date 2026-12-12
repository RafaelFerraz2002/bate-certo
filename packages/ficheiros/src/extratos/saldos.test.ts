import { cents, type Cents } from '@bate-certo/dinheiro';
import type { LadoMovimento } from '@bate-certo/dominio';
import { describe, expect, it } from 'vitest';

import type { LinhasDoExtrato, MovimentoBruto, RotuloDeSaldo } from './movimentos.ts';
import { SALDOS_DO_EXTRATO, saldosDoExtrato } from './saldos.ts';

// Movimentos e rótulos inventados, já como o `lerLinhasDoExtrato` os devolve.

/** Um movimento lido: o montante, o lado e o saldo (cada um pode faltar), com a confiança dada. */
function movimentoLido(
  montante: number | null,
  lado: LadoMovimento | null,
  saldo: number | null,
  confianca: { montante?: number; saldo?: number } = {},
): MovimentoBruto {
  return {
    datas: [],
    descritivo: 'MOVIMENTO',
    montante:
      montante === null
        ? null
        : { valor: cents(montante), confianca: confianca.montante ?? 1, qualidade: 1 },
    lado,
    saldo:
      saldo === null
        ? null
        : { valor: cents(saldo), confianca: confianca.saldo ?? 1, qualidade: 1 },
    posicao: { pagina: 1, topo: 0, fundo: 0 },
    textoBruto: '',
    semData: false,
  };
}

/** Um rótulo de saldo lido depois de `movimentosAntes` movimentos. */
const rotuloLido = (texto: string, valor: number, movimentosAntes: number): RotuloDeSaldo => ({
  texto,
  valor: cents(valor),
  depoisDeMovimentos: movimentosAntes > 0,
  movimentosAntes,
  confianca: 1,
});

const linhasLidas = (
  movimentos: readonly MovimentoBruto[],
  rotulos: readonly RotuloDeSaldo[] = [],
  totais: LinhasDoExtrato['totais'] = null,
): LinhasDoExtrato => ({
  movimentos,
  rotulos,
  totais,
  estatisticas: { linhasComNumeros: movimentos.length, linhasComLixoNasDatas: 0 },
});

const c = (valor: number): Cents => cents(valor);

/** Dois movimentos: um débito de 30,00 € e um crédito de 50,00 €, a partir de 100,00 €. */
const DOIS = [movimentoLido(3000, 'D', 7000), movimentoLido(5000, 'C', 12_000)];

describe('SALDOS_DO_EXTRATO', () => {
  it('⚠️ é um objeto congelado, com a confiança mínima para deduzir o saldo inicial (0,4) e os avisos da app', () => {
    expect(Object.isFrozen(SALDOS_DO_EXTRATO)).toBe(true);
    expect(SALDOS_DO_EXTRATO).toMatchObject({
      confiancaParaDeduzir: 0.4,
      avisoSaldoInicialDeduzido:
        'O extrato não indica o saldo inicial; foi deduzido do primeiro movimento. Confirme-o.',
    });
  });
});

describe('saldosDoExtrato: saldo inicial', () => {
  it('lido: o último rótulo de abertura ou transporte antes do 1.º movimento', () => {
    const saldos = saldosDoExtrato(
      linhasLidas(DOIS, [
        rotuloLido('SALDO ANTERIOR 90,00', 9000, 0),
        rotuloLido('TRANSPORTE 100,00', 10_000, 0),
      ]),
    );
    expect(saldos.saldoInicial).toEqual({ valor: 10_000, origem: 'lido' });
    expect(saldos.avisos).toEqual([]);
  });

  it('o saldo inicial implícito (uma linha só com o saldo) conta como abertura', () => {
    const saldos = saldosDoExtrato(
      linhasLidas(DOIS, [rotuloLido('SALDO INICIAL (IMPLICITO)', -500, 0)]),
    );
    expect(saldos.saldoInicial).toEqual({ valor: -500, origem: 'lido' });
  });

  it('o saldo disponível, um rótulo de fecho e os rótulos depois de movimentos não são o saldo inicial', () => {
    const saldos = saldosDoExtrato(
      linhasLidas(DOIS, [
        rotuloLido('SALDO DISPONIVEL 99,00', 9900, 0),
        rotuloLido('SALDO FINAL 1,00', 100, 0),
        rotuloLido('TRANSPORTE 70,00', 7000, 1),
      ]),
    );
    expect(saldos.saldoInicial).toEqual({ valor: 10_000, origem: 'deduzido' });
  });

  it('deduzido do 1.º movimento com o saldo lido (confiança ≥ 0,4), com aviso', () => {
    const saldos = saldosDoExtrato(linhasLidas(DOIS));
    expect(saldos.saldoInicial).toEqual({ valor: 10_000, origem: 'deduzido' });
    expect(saldos.avisos).toEqual([SALDOS_DO_EXTRATO.avisoSaldoInicialDeduzido]);
  });

  it('deduzido para trás: os montantes antes do 1.º saldo contam (sem lado, como crédito)', () => {
    // 100,00 − 10,00 (D) + 5,00 (sem lado, crédito) = 95,00; depois, + 20,00 (C) = 115,00.
    const movimentos = [
      movimentoLido(1000, 'D', null),
      movimentoLido(500, null, null),
      movimentoLido(2000, 'C', 11_500),
    ];
    expect(saldosDoExtrato(linhasLidas(movimentos)).saldoInicial).toEqual({
      valor: 10_000,
      origem: 'deduzido',
    });
  });

  it('um movimento só com o saldo: o saldo inicial deduzido é esse saldo', () => {
    expect(saldosDoExtrato(linhasLidas([movimentoLido(null, null, 9000)])).saldoInicial).toEqual({
      valor: 9000,
      origem: 'deduzido',
    });
  });

  it('a confiança do saldo tem de ser 0,4 ou mais (no limite, serve)', () => {
    const movimentos = [
      movimentoLido(1000, 'D', 9000, { saldo: 0.39 }),
      movimentoLido(1000, 'D', 8000, { saldo: 0.4 }),
    ];
    expect(saldosDoExtrato(linhasLidas(movimentos)).saldoInicial).toEqual({
      valor: 10_000,
      origem: 'deduzido',
    });
  });

  it('sem saldo para deduzir, fica sem saldo inicial e sem o aviso de «deduzido» (desvio à app, #80)', () => {
    const saldos = saldosDoExtrato(linhasLidas([movimentoLido(1000, 'D', null)]));
    expect(saldos.saldoInicial).toBeUndefined();
    expect(saldos.avisos).toEqual([]);
  });

  it('sem movimentos nem rótulos, não há saldo inicial nem avisos (ficam para a reconciliação)', () => {
    const saldos = saldosDoExtrato(linhasLidas([]));
    expect(saldos.saldoInicial).toBeUndefined();
    expect(saldos.saldoFinal).toBeUndefined();
    expect(saldos.avisos).toEqual([]);
    expect(saldos.pontosDeControlo.size).toBe(0);
  });

  it('um saldo deduzido fora dos inteiros exatos não se deduz', () => {
    const movimentos = [movimentoLido(Number.MAX_SAFE_INTEGER, 'C', -Number.MAX_SAFE_INTEGER)];
    expect(saldosDoExtrato(linhasLidas(movimentos)).saldoInicial).toBeUndefined();
  });
});

describe('saldosDoExtrato: saldo final', () => {
  it('lido: o último rótulo depois do último movimento (menos «a transportar» e o disponível)', () => {
    const saldos = saldosDoExtrato(
      linhasLidas(DOIS, [
        rotuloLido('SALDO FINAL 120,00', 12_000, 2),
        rotuloLido('SALDO CONTABILISTICO 121,00', 12_100, 2),
        rotuloLido('A TRANSPORTAR 122,00', 12_200, 2),
        rotuloLido('SALDO DISPONIVEL 123,00', 12_300, 2),
      ]),
    );
    expect(saldos.saldoFinal).toEqual({ valor: 12_100, origem: 'lido' });
  });

  it('senão, o último «SALDO FINAL/ACTUAL/ATUAL», em qualquer sítio', () => {
    const saldos = saldosDoExtrato(
      linhasLidas(DOIS, [
        rotuloLido('SALDO ACTUAL 120,00', 12_000, 0),
        rotuloLido('SALDO ATUAL 119,00', 11_900, 1),
        rotuloLido('A TRANSPORTAR 122,00', 12_200, 2),
      ]),
    );
    expect(saldos.saldoFinal).toEqual({ valor: 11_900, origem: 'lido' });
  });

  it('senão, pelos totais: inicial − (total D − total C); em conta corrente, ao contrário', () => {
    const linhas = linhasLidas(DOIS, [rotuloLido('SALDO ANTERIOR 100,00', 10_000, 0)], {
      debito: c(3000),
      credito: c(5000),
    });
    expect(saldosDoExtrato(linhas).saldoFinal).toEqual({ valor: 12_000, origem: 'totais' });
    expect(saldosDoExtrato(linhas, { modo: 'contaCorrente' }).saldoFinal).toEqual({
      valor: 8000,
      origem: 'totais',
    });
  });

  it('⚠️ como na app, os totais só servem com o saldo inicial lido (não com o deduzido)', () => {
    const linhas = linhasLidas(DOIS, [], { debito: c(3000), credito: c(5000) });
    expect(saldosDoExtrato(linhas).saldoFinal).toBeUndefined();
  });

  it('um saldo pelos totais fora dos inteiros exatos não conta', () => {
    const linhas = linhasLidas(DOIS, [rotuloLido('SALDO ANTERIOR', Number.MAX_SAFE_INTEGER, 0)], {
      debito: c(0),
      credito: c(1),
    });
    expect(saldosDoExtrato(linhas).saldoFinal).toBeUndefined();
  });
});

describe('saldosDoExtrato: pontos de controlo', () => {
  it('os rótulos a meio dos movimentos, pelo índice do movimento antes deles (o último ganha), menos o saldo disponível (desvio à app, #80)', () => {
    const saldos = saldosDoExtrato(
      linhasLidas(
        [...DOIS, movimentoLido(1000, 'D', 11_000)],
        [
          rotuloLido('SALDO ANTERIOR', 10_000, 0),
          rotuloLido('A TRANSPORTAR', 6999, 1),
          rotuloLido('TRANSPORTE', 7000, 1),
          rotuloLido('SALDO DISPONIVEL', 12_000, 2),
          rotuloLido('SALDO FINAL', 11_000, 3),
        ],
      ),
    );
    expect([...saldos.pontosDeControlo]).toEqual([[0, 7000]]);
  });

  it('o saldo disponível, autorizado ou cativo não tapa o rótulo antes dele no mesmo sítio (desvio à app, #80)', () => {
    const saldos = saldosDoExtrato(
      linhasLidas(
        [...DOIS, movimentoLido(1000, 'D', 11_000)],
        [
          rotuloLido('TRANSPORTE', 7000, 1),
          rotuloLido('SALDO DISPONIVEL', 7500, 1),
          rotuloLido('SALDO AUTORIZADO', 99_000, 2),
          rotuloLido('SALDO CATIVO', 100, 2),
        ],
      ),
    );
    expect([...saldos.pontosDeControlo]).toEqual([[0, 7000]]);
  });
});
