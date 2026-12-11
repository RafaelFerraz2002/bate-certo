import {
  criarGerador,
  SEMENTE_DOS_TESTES,
  type DataFicticia,
  type ExtratoFicticio,
} from '@bate-certo/dados-ficticios';
import { cents, formatar, somar, type Cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { criarDataCivil, type DataCivil } from '../comum/index.ts';
import type {
  CorrecaoMovimento,
  EstadoLeitura,
  ExtratoLido,
  LadoMovimento,
  MovimentoLido,
} from './extrato-lido.ts';
import {
  aplicarCorrecoes,
  desfazerMarcacao,
  marcarTodasVerificadas,
  motivoParaNaoExportar,
  verificarExtrato,
  type AvisoExtrato,
} from './verificar-extrato.ts';

// Os extratos vêm do gerador de dados fictícios (#63) ou são inventados aqui, com valores pequenos.

// --- Helpers de teste: o gerador não importa o domínio (#63), por isso converte-se aqui.

const dataCivil = ({ ano, mes, dia }: DataFicticia): DataCivil => criarDataCivil(ano, mes, dia);

/** Um extrato fictício como um leitor sem erros o deixaria: todas as linhas `ok`, com o saldo. */
function lidoDoGerador(extrato: ExtratoFicticio): ExtratoLido {
  return {
    metadados: { iban: extrato.conta.iban, ibanValido: true },
    periodo: { inicio: dataCivil(extrato.inicio), fim: dataCivil(extrato.fim) },
    saldoInicial: { valor: extrato.saldoInicial, origem: 'lido' },
    saldoFinal: { valor: extrato.saldoFinal, origem: 'lido' },
    movimentos: extrato.movimentos.map((m) => ({
      dataLancamento: dataCivil(m.dataLancamento),
      dataValor: dataCivil(m.dataValor),
      valor: cents(Math.abs(m.valor)),
      lado: m.valor > 0 ? 'C' : 'D',
      descritivo: m.descritivo,
      saldoLido: m.saldo,
      confianca: 1,
      estado: 'ok',
      dataPreenchida: false,
    })),
    avisos: [],
  };
}

function extratoDoGerador(semente: number, movimentos = 12): ExtratoLido {
  const gerador = criarGerador(semente);
  const conta = gerador.gabinetes()[0]?.empresas[0]?.contas[0];
  if (conta === undefined) throw new Error('O gerador não deu nenhuma conta.');
  return lidoDoGerador(gerador.extrato(conta, { movimentos }));
}

const DIA = criarDataCivil(2031, 3, 3);

const movimento = (alteracoes: Partial<MovimentoLido> = {}): MovimentoLido => ({
  dataLancamento: DIA,
  dataValor: DIA,
  valor: cents(1000),
  lado: 'C',
  descritivo: 'TRF DE EXEMPLO FICTICIO',
  confianca: 1,
  estado: 'ok',
  dataPreenchida: false,
  ...alteracoes,
});

/**
 * Um extrato pequeno e certo: saldo inicial 100,00 €, +10,00 €, −2,50 €, +5,00 €, saldo final
 * 112,50 €.
 */
function extratoPequeno(alteracoes: Partial<ExtratoLido> = {}): ExtratoLido {
  return {
    metadados: { iban: 'PT50IBANFICTICIO', ibanValido: true },
    saldoInicial: { valor: cents(10000), origem: 'lido' },
    saldoFinal: { valor: cents(11250), origem: 'lido' },
    movimentos: [
      movimento({ valor: cents(1000), lado: 'C', saldoLido: cents(11000), descritivo: 'RENDA A' }),
      movimento({ valor: cents(250), lado: 'D', saldoLido: cents(10750), descritivo: 'COMISSAO' }),
      movimento({ valor: cents(500), lado: 'C', saldoLido: cents(11250), descritivo: 'RENDA B' }),
    ],
    avisos: [],
    ...alteracoes,
  };
}

const comEstados = (extrato: ExtratoLido, estados: readonly EstadoLeitura[]): ExtratoLido => ({
  ...extrato,
  movimentos: extrato.movimentos.map((m, i) => ({ ...m, estado: estados[i] ?? m.estado })),
});

const semSaldoInicial = ({
  metadados,
  saldoFinal,
  movimentos,
  avisos,
}: ExtratoLido): ExtratoLido =>
  saldoFinal === undefined
    ? { metadados, movimentos, avisos }
    : { metadados, saldoFinal, movimentos, avisos };

const semSaldoFinal = ({
  metadados,
  saldoInicial,
  movimentos,
  avisos,
}: ExtratoLido): ExtratoLido =>
  saldoInicial === undefined
    ? { metadados, movimentos, avisos }
    : { metadados, saldoInicial, movimentos, avisos };

const tipos = (avisos: readonly AvisoExtrato[]) => avisos.map((aviso) => aviso.tipo);

// --- Arbitrárias do fast-check.

const ladoArb = fc.constantFrom<LadoMovimento>('D', 'C');
const valorArb = fc.integer({ min: 1, max: 1_000_000_000 }).map(cents);
const saldoArb = fc.integer({ min: -1_000_000_000_000, max: 1_000_000_000_000 }).map(cents);
const movimentoArb = fc
  .record({ valor: valorArb, lado: ladoArb, saldoLido: fc.option(saldoArb, { nil: undefined }) })
  .map(({ valor, lado, saldoLido }) =>
    movimento(saldoLido === undefined ? { valor, lado } : { valor, lado, saldoLido }),
  );

const comSinal = (m: MovimentoLido): Cents => (m.lado === 'C' ? m.valor : cents(0 - m.valor));

describe('verificarExtrato', () => {
  it('R4: um extrato fictício lido sem erros confere e exporta-se', () => {
    const extrato = extratoDoGerador(SEMENTE_DOS_TESTES);
    const verificacao = verificarExtrato(extrato);
    expect(verificacao).toEqual({
      linhasComErro: [],
      porVerificar: [],
      saldoFinalCalculado: extrato.saldoFinal?.valor,
      saldoFinalBate: true,
      exportavel: true,
      estado: 'confere',
      avisos: [],
    });
    expect(motivoParaNaoExportar(verificacao)).toBeNull();
  });

  it('R4: o saldo final calculado é o saldo inicial mais os movimentos, por qualquer ordem', () => {
    fc.assert(
      fc.property(
        saldoArb,
        fc.array(movimentoArb, { maxLength: 40 }).chain((movimentos) =>
          fc.tuple(
            fc.constant(movimentos),
            fc.shuffledSubarray(movimentos, {
              minLength: movimentos.length,
              maxLength: movimentos.length,
            }),
          ),
        ),
        (inicial, [movimentos, baralhados]) => {
          const esperado = somar([inicial, ...movimentos.map(comSinal)]);
          const base = extratoPequeno({ saldoInicial: { valor: inicial, origem: 'lido' } });
          // Os saldos lidos ao acaso dão linhas com erro, mas não mudam o saldo calculado.
          expect(verificarExtrato({ ...base, movimentos }).saldoFinalCalculado).toBe(esperado);
          expect(verificarExtrato({ ...base, movimentos: baralhados }).saldoFinalCalculado).toBe(
            esperado,
          );
        },
      ),
    );
  });

  it('R4: sem movimentos, o saldo final calculado é o saldo inicial', () => {
    const verificacao = verificarExtrato(
      extratoPequeno({ movimentos: [], saldoFinal: { valor: cents(10000), origem: 'lido' } }),
    );
    expect(verificacao.saldoFinalCalculado).toBe(10000);
    expect(verificacao.estado).toBe('confere');
  });

  it('R4: sem saldo inicial, a cadeia parte do zero (como a app)', () => {
    const semInicial = semSaldoInicial(extratoPequeno());
    const verificacao = verificarExtrato(semInicial);
    expect(verificacao.saldoFinalCalculado).toBe(1250);
    // A primeira linha mostra 110,00 € e a cadeia dá 10,00 €: erro.
    expect(verificacao.linhasComErro).toEqual([
      { movimento: 0, saldoEsperado: 1000, saldoDoExtrato: 11000 },
    ]);
  });

  it('R4: uma linha sem saldo lido não se confere, e a seguinte confere-se com o saldo esperado', () => {
    const base = extratoPequeno();
    const [primeiro, segundo, terceiro] = base.movimentos;
    if (!primeiro || !segundo || !terceiro) throw new Error('Faltam movimentos.');
    const segundoSemSaldo = movimento({ valor: segundo.valor, lado: segundo.lado });
    const verificacao = verificarExtrato({
      ...base,
      movimentos: [primeiro, segundoSemSaldo, terceiro],
    });
    expect(verificacao.linhasComErro).toEqual([]);
    expect(verificacao.estado).toBe('confere');
  });

  it('R4: o erro de uma linha compara-se com o saldo do extrato da linha anterior, não com o calculado', () => {
    // A segunda linha mostra 107,00 € em vez de 107,50 €: erro nela; a terceira continua dos
    // 107,00 € que o extrato mostra, por isso também não bate (107,00 + 5,00 ≠ 112,50).
    const base = extratoPequeno();
    const verificacao = verificarExtrato({
      ...base,
      movimentos: base.movimentos.map((m, i) => (i === 1 ? { ...m, saldoLido: cents(10700) } : m)),
    });
    expect(verificacao.linhasComErro).toEqual([
      { movimento: 1, saldoEsperado: 10750, saldoDoExtrato: 10700 },
      { movimento: 2, saldoEsperado: 11200, saldoDoExtrato: 11250 },
    ]);
    expect(verificacao.saldoFinalCalculado).toBe(11250);
    expect(verificacao.saldoFinalBate).toBe(true);
    expect(verificacao.estado).toBe('nao_confere');
    expect(verificacao.exportavel).toBe(false);
  });

  it('R4: saldo final diferente do calculado → nao_confere, não exportável e com aviso da diferença', () => {
    const verificacao = verificarExtrato(
      extratoPequeno({ saldoFinal: { valor: cents(11200), origem: 'lido' } }),
    );
    expect(verificacao.linhasComErro).toEqual([]);
    expect(verificacao.saldoFinalBate).toBe(false);
    expect(verificacao.estado).toBe('nao_confere');
    expect(verificacao.exportavel).toBe(false);
    expect(verificacao.avisos).toEqual([
      {
        tipo: 'saldoFinalDiferente',
        saldoFinal: 11200,
        saldoFinalCalculado: 11250,
        diferenca: 50,
        texto: `O saldo final calculado (${formatar(cents(11250))}) não é o saldo final do extrato (${formatar(cents(11200))}): a diferença é de ${formatar(cents(50))}.`,
      },
    ]);
    expect(motivoParaNaoExportar(verificacao)).toBe(
      `Não se pode exportar: o saldo final calculado (${formatar(cents(11250))}) não é o saldo final do extrato.`,
    );
  });

  it('R4: sem saldo final → sem_saldo_final, mas exporta-se (⚠️ como a app)', () => {
    const semFinal = semSaldoFinal(extratoPequeno());
    const verificacao = verificarExtrato(semFinal);
    expect(verificacao.saldoFinalBate).toBeNull();
    expect(verificacao.estado).toBe('sem_saldo_final');
    expect(verificacao.exportavel).toBe(true);
    expect(motivoParaNaoExportar(verificacao)).toBeNull();
    // R4: quando falta o saldo final, avisa-se.
    expect(verificacao.avisos).toEqual([
      {
        tipo: 'saldoFinalEmFalta',
        saldoFinalCalculado: 11250,
        texto: `O extrato não tem saldo final, por isso a cadeia de saldos não se confirma (o saldo final calculado é ${formatar(cents(11250))}). Se o souber, indique-o.`,
      },
    ]);
  });

  it('R4: sem saldo inicial → sem_saldo_inicial («a confirmar») e não se exporta, mesmo que o saldo final bata (decisão do dono, #84)', () => {
    // +10,00 € sem saldo na linha e saldo final de 10,00 €: a conta bate, mas a partir de um zero
    // presumido.
    const verificacao = verificarExtrato(
      semSaldoInicial(
        extratoPequeno({
          saldoFinal: { valor: cents(1000), origem: 'lido' },
          movimentos: [movimento({ valor: cents(1000), lado: 'C' })],
        }),
      ),
    );
    expect(verificacao.linhasComErro).toEqual([]);
    expect(verificacao.saldoFinalBate).toBe(true);
    expect(verificacao.estado).toBe('sem_saldo_inicial');
    expect(verificacao.exportavel).toBe(false);
    expect(motivoParaNaoExportar(verificacao)).toBe(
      'Não se pode exportar: o extrato não tem saldo inicial. Indique-o para confirmar a cadeia de saldos.',
    );
  });

  it('R4: com o saldo inicial indicado, a verificação volta a correr e pode dar confere (decisão do dono, #84)', () => {
    const semInicial = semSaldoInicial(
      extratoPequeno({
        saldoFinal: { valor: cents(1000), origem: 'lido' },
        movimentos: [movimento({ valor: cents(1000), lado: 'C' })],
      }),
    );
    // Um saldo inicial de zero indicado por uma pessoa conta como saldo inicial.
    const comZero = verificarExtrato({
      ...semInicial,
      saldoInicial: { valor: cents(0), origem: 'indicado' },
    });
    expect(comZero.estado).toBe('confere');
    expect(comZero.exportavel).toBe(true);
    expect(comZero.avisos).toEqual([]);
    expect(motivoParaNaoExportar(comZero)).toBeNull();
    // O extrato pequeno sem saldo inicial tem um erro na primeira linha; com os 100,00 € indicados,
    // a cadeia bate.
    const comCem = verificarExtrato({
      ...semSaldoInicial(extratoPequeno()),
      saldoInicial: { valor: cents(10000), origem: 'indicado' },
    });
    expect(comCem.linhasComErro).toEqual([]);
    expect(comCem.estado).toBe('confere');
  });

  it('R4: sem saldo inicial, o estado sem_saldo_inicial vem antes de sem_saldo_final e de avisos (#84)', () => {
    const semNenhum = verificarExtrato(
      semSaldoFinal(
        semSaldoInicial(comEstados(extratoPequeno({ movimentos: [movimento()] }), ['rever'])),
      ),
    );
    expect(semNenhum.porVerificar).toEqual([0]);
    expect(semNenhum.saldoFinalBate).toBeNull();
    expect(semNenhum.estado).toBe('sem_saldo_inicial');
    expect(semNenhum.exportavel).toBe(false);
    expect(tipos(semNenhum.avisos)).toEqual(['saldoInicialEmFalta', 'saldoFinalEmFalta']);
  });

  it('sem saldo final e com linhas com erro → nao_confere e não exportável', () => {
    const semFinal = semSaldoFinal(extratoPequeno());
    const verificacao = verificarExtrato({
      ...semFinal,
      movimentos: semFinal.movimentos.map((m, i) => (i === 2 ? { ...m, saldoLido: cents(1) } : m)),
    });
    expect(verificacao.estado).toBe('nao_confere');
    expect(verificacao.exportavel).toBe(false);
    expect(motivoParaNaoExportar(verificacao)).toBe(
      'Não se pode exportar: 1 linha onde o saldo anterior mais ou menos o montante não dá o saldo do extrato. Corrija o montante, o lado ou o saldo.',
    );
  });

  it('as linhas que o leitor não deu como ok ficam por verificar, e o extrato fica com avisos', () => {
    const verificacao = verificarExtrato(comEstados(extratoPequeno(), ['ok', 'auto', 'rever']));
    expect(verificacao.porVerificar).toEqual([1, 2]);
    expect(verificacao.estado).toBe('avisos');
    expect(verificacao.exportavel).toBe(true);
  });

  it('uma linha com erro conta como erro e não como por verificar', () => {
    const base = comEstados(extratoPequeno(), ['ok', 'ok', 'rever']);
    const verificacao = verificarExtrato({
      ...base,
      movimentos: base.movimentos.map((m, i) => (i === 2 ? { ...m, saldoLido: cents(1) } : m)),
    });
    expect(verificacao.porVerificar).toEqual([]);
    expect(verificacao.linhasComErro.map((linha) => linha.movimento)).toEqual([2]);
  });

  it('sem saldo final, as linhas por verificar não mudam o estado sem_saldo_final', () => {
    const semFinal = semSaldoFinal(comEstados(extratoPequeno(), ['rever']));
    const verificacao = verificarExtrato(semFinal);
    expect(verificacao.porVerificar).toEqual([0]);
    expect(verificacao.estado).toBe('sem_saldo_final');
  });

  it('valida os movimentos como o paraMovimento: um valor que não é positivo dá erro', () => {
    const base = extratoPequeno();
    expect(() =>
      verificarExtrato({ ...base, movimentos: [movimento({ valor: cents(0) })] }),
    ).toThrow(RangeError);
  });
});

describe('verificarExtrato: avisos', () => {
  it('saldo inicial deduzido', () => {
    const verificacao = verificarExtrato(
      extratoPequeno({ saldoInicial: { valor: cents(10000), origem: 'deduzido' } }),
    );
    expect(verificacao.avisos).toEqual([
      {
        tipo: 'saldoInicialDeduzido',
        texto:
          'O saldo inicial não vem no extrato e foi calculado a partir do primeiro movimento: confirme-o.',
      },
    ]);
    expect(verificacao.estado).toBe('confere');
  });

  it('R4: saldo inicial em falta (a cadeia parte do zero e só pode bater por acaso)', () => {
    // +10,00 € sem saldo na linha e saldo final de 10,00 €: a conta bate, mas a partir de um zero
    // presumido.
    const extrato = semSaldoInicial(
      extratoPequeno({
        saldoFinal: { valor: cents(1000), origem: 'lido' },
        movimentos: [movimento({ valor: cents(1000), lado: 'C' })],
      }),
    );
    const verificacao = verificarExtrato(extrato);
    expect(verificacao.saldoFinalBate).toBe(true);
    expect(verificacao.avisos).toEqual([
      {
        tipo: 'saldoInicialEmFalta',
        texto:
          'O extrato não tem saldo inicial, por isso a cadeia de saldos partiu do zero e não se confirma: indique o saldo inicial para a verificar e poder exportar.',
      },
    ]);
  });

  it('IBAN inválido ou em falta (o número da conta não chega)', () => {
    expect(
      verificarExtrato(
        extratoPequeno({ metadados: { iban: 'PT50IBANFICTICIO', ibanValido: false } }),
      ).avisos,
    ).toEqual([
      {
        tipo: 'ibanInvalido',
        texto: 'O dígito de controlo do IBAN lido não bate: confirme o IBAN.',
      },
    ]);
    expect(
      verificarExtrato(extratoPequeno({ metadados: { numeroConta: '0000000000' } })).avisos,
    ).toEqual([{ tipo: 'ibanEmFalta', texto: 'O extrato não tem IBAN: indique-o.' }]);
    // Sem saber se o IBAN é válido, não se avisa.
    expect(
      verificarExtrato(extratoPequeno({ metadados: { iban: 'PT50IBANFICTICIO' } })).avisos,
    ).toEqual([]);
  });

  it('R4: movimentos repetidos dão um aviso, sem se tirarem', () => {
    // Duas transferências de 10,00 € no mesmo dia, com o mesmo descritivo (em maiúsculas ou não),
    // continuam a ser duas.
    const extrato = extratoPequeno({
      saldoFinal: { valor: cents(12000), origem: 'lido' },
      movimentos: [
        movimento({ valor: cents(1000), saldoLido: cents(11000), descritivo: 'Trf de exemplo' }),
        movimento({ valor: cents(1000), saldoLido: cents(12000), descritivo: 'TRF DE EXEMPLO' }),
      ],
    });
    const verificacao = verificarExtrato(extrato);
    expect(verificacao.saldoFinalCalculado).toBe(12000);
    expect(verificacao.estado).toBe('confere');
    expect(verificacao.avisos).toEqual([
      {
        tipo: 'movimentosRepetidos',
        movimentos: [1],
        texto:
          '1 movimento tem a mesma data, lado, valor e descritivo de outro: confirme que não é uma linha repetida.',
      },
    ]);
  });

  it('R4: só é repetido com a mesma data, lado, valor e descritivo', () => {
    const outroDia = criarDataCivil(2031, 3, 4);
    const igual = { valor: cents(1000), lado: 'C', descritivo: 'TRF' } as const;
    // Sem saldo final, para só haver o aviso dos repetidos.
    const extrato = semSaldoFinal(
      extratoPequeno({
        movimentos: [
          movimento(igual),
          movimento({ ...igual, dataLancamento: outroDia }),
          movimento({ ...igual, lado: 'D' }),
          movimento({ ...igual, valor: cents(1001) }),
          movimento({ ...igual, descritivo: 'TRF 2' }),
          // A data-valor não conta.
          movimento({ ...igual, dataValor: outroDia }),
          movimento(igual),
        ],
      }),
    );
    expect(
      verificarExtrato(extrato).avisos.filter((aviso) => aviso.tipo === 'movimentosRepetidos'),
    ).toEqual([
      {
        tipo: 'movimentosRepetidos',
        movimentos: [5, 6],
        texto:
          '2 movimentos têm a mesma data, lado, valor e descritivo de outro: confirme que não são linhas repetidas.',
      },
    ]);
  });

  it('R4: as datas que se confundem num número sem zeros (11/01 e 01/11) não são a mesma data', () => {
    const extrato = extratoPequeno({
      movimentos: [
        movimento({ dataLancamento: criarDataCivil(2031, 1, 11) }),
        movimento({ dataLancamento: criarDataCivil(2031, 11, 1) }),
      ],
    });
    expect(tipos(verificarExtrato(extrato).avisos)).not.toContain('movimentosRepetidos');
  });

  it('datas preenchidas pelo leitor', () => {
    const base = extratoPequeno();
    const verificacao = verificarExtrato({
      ...base,
      movimentos: base.movimentos.map((m, i) => (i === 0 ? m : { ...m, dataPreenchida: true })),
    });
    expect(verificacao.avisos).toEqual([
      {
        tipo: 'datasPreenchidas',
        movimentos: [1, 2],
        texto:
          '2 datas não se leram e foram preenchidas pelo leitor (por exemplo, com a do movimento anterior): confirme-as.',
      },
    ]);
  });

  it('os avisos vêm todos, por esta ordem, e não mudam o estado', () => {
    const base = extratoPequeno({
      metadados: {},
      saldoInicial: { valor: cents(10000), origem: 'deduzido' },
      saldoFinal: { valor: cents(1), origem: 'lido' },
    });
    const verificacao = verificarExtrato({
      ...base,
      movimentos: [
        ...base.movimentos,
        movimento({ valor: cents(1), lado: 'D', dataPreenchida: true }),
        movimento({ valor: cents(1), lado: 'D' }),
      ],
    });
    expect(tipos(verificacao.avisos)).toEqual([
      'saldoInicialDeduzido',
      'saldoFinalDiferente',
      'ibanEmFalta',
      'movimentosRepetidos',
      'datasPreenchidas',
    ]);
    expect(verificacao.avisos.find((aviso) => aviso.tipo === 'datasPreenchidas')?.texto).toBe(
      '1 data não se leu e foi preenchida pelo leitor (por exemplo, com a do movimento anterior): confirme-a.',
    );
    expect(verificacao.avisos.find((aviso) => aviso.tipo === 'movimentosRepetidos')).toMatchObject({
      movimentos: [4],
    });
  });
});

describe('aplicarCorrecoes', () => {
  it('R4: uma correção de montante que parte a cadeia dá erro; corrigir de volta volta a confere', () => {
    const extrato = extratoDoGerador(SEMENTE_DOS_TESTES);
    const lido = extrato.movimentos[3];
    if (lido === undefined) throw new Error('Faltam movimentos.');
    const errada: CorrecaoMovimento = {
      movimento: 3,
      campo: 'valor',
      valorLido: lido.valor,
      valorNovo: cents(lido.valor + 1),
    };

    const partido = verificarExtrato(aplicarCorrecoes(extrato, [errada]));
    expect(partido.linhasComErro.map((linha) => linha.movimento)).toEqual([3]);
    expect(partido.exportavel).toBe(false);
    expect(partido.estado).toBe('nao_confere');
    expect(motivoParaNaoExportar(partido)).toMatch(/^Não se pode exportar: 1 linha /);

    const deVolta: CorrecaoMovimento = { ...errada, valorNovo: lido.valor };
    const corrigido = verificarExtrato(aplicarCorrecoes(extrato, [errada, deVolta]));
    expect(corrigido.estado).toBe('confere');
    expect(corrigido.exportavel).toBe(true);
  });

  it('R4: fast-check: mudar um montante parte a cadeia nessa linha e só nela; desfazer volta a confere', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1000 }),
        fc.nat(),
        fc.integer({ min: 1, max: 100_000 }),
        (semente, posicao, desvio) => {
          const extrato = extratoDoGerador(semente, 6);
          const i = posicao % extrato.movimentos.length;
          const lido = extrato.movimentos[i];
          if (lido === undefined) throw new Error('Faltam movimentos.');
          const correcao: CorrecaoMovimento = {
            movimento: i,
            campo: 'valor',
            valorLido: lido.valor,
            valorNovo: cents(lido.valor + desvio),
          };
          const partido = verificarExtrato(aplicarCorrecoes(extrato, [correcao]));
          expect(partido.linhasComErro.map((linha) => linha.movimento)).toEqual([i]);
          expect(partido.exportavel).toBe(false);
          const desfeito = aplicarCorrecoes(extrato, [
            correcao,
            { ...correcao, valorNovo: lido.valor },
          ]);
          expect(verificarExtrato(desfeito).estado).toBe('confere');
        },
      ),
    );
  });

  it('R2: a correção guarda o valor lido e o novo; o extrato lido não muda', () => {
    const extrato = extratoPequeno();
    const antes = extratoPequeno();
    const correcoes: readonly CorrecaoMovimento[] = [
      { movimento: 1, campo: 'lado', valorLido: 'D', valorNovo: 'C' },
      { movimento: 1, campo: 'saldoLido', valorLido: cents(10750), valorNovo: cents(11250) },
      { movimento: 2, campo: 'saldoLido', valorLido: cents(11250), valorNovo: cents(11750) },
      { movimento: 0, campo: 'descritivo', valorLido: 'RENDA A', valorNovo: 'RENDA DE MARCO' },
    ];
    const corrigido = aplicarCorrecoes(extrato, correcoes);

    expect(extrato).toEqual(antes);
    expect(corrigido).not.toBe(extrato);
    expect(corrigido.movimentos[0]?.descritivo).toBe('RENDA DE MARCO');
    expect(corrigido.movimentos[1]).toMatchObject({ lado: 'C', saldoLido: 11250 });
    expect(corrigido.movimentos[2]?.saldoLido).toBe(11750);
    expect(correcoes[1]).toMatchObject({ valorLido: 10750, valorNovo: 11250 });

    const verificacao = verificarExtrato(corrigido);
    expect(verificacao.linhasComErro).toEqual([]);
    expect(verificacao.saldoFinalCalculado).toBe(11750);
    expect(verificacao.estado).toBe('nao_confere');
  });

  it('R2: depois de corrigir o montante, o lado ou o saldo, a linha fica verificada se a cadeia bater (como a app)', () => {
    const extrato = comEstados(extratoPequeno(), ['ok', 'rever', 'auto']);
    const verificacao = (correcoes: readonly CorrecaoMovimento[]) =>
      verificarExtrato(aplicarCorrecoes(extrato, correcoes));

    // Corrigir o saldo da linha 1 para o mesmo valor bate: fica verificada.
    expect(
      verificacao([
        { movimento: 1, campo: 'saldoLido', valorLido: cents(10750), valorNovo: cents(10750) },
      ]).porVerificar,
    ).toEqual([2]);
    // Corrigir o montante da linha 2 para um que não bate: fica com erro e não verificada; e,
    // corrigido depois para o certo, fica verificada.
    const errada: CorrecaoMovimento = {
      movimento: 2,
      campo: 'valor',
      valorLido: cents(500),
      valorNovo: cents(501),
    };
    expect(verificacao([errada]).linhasComErro.map((linha) => linha.movimento)).toEqual([2]);
    const deVolta = verificacao([errada, { ...errada, valorNovo: cents(500) }]);
    expect(deVolta.linhasComErro).toEqual([]);
    expect(deVolta.porVerificar).toEqual([1]);
    // Mudar o lado da linha 2 parte a cadeia: não fica verificada.
    const lado = verificacao([{ movimento: 2, campo: 'lado', valorLido: 'C', valorNovo: 'D' }]);
    expect(lado.porVerificar).toEqual([1]);
    expect(lado.linhasComErro.map((linha) => linha.movimento)).toEqual([2]);
  });

  it('R2: corrigir o descritivo ou as datas não verifica a linha (como a app)', () => {
    const extrato = comEstados(extratoPequeno(), ['rever', 'rever', 'ok']);
    const outroDia = criarDataCivil(2031, 3, 5);
    const verificacao = verificarExtrato(
      aplicarCorrecoes(extrato, [
        { movimento: 0, campo: 'descritivo', valorLido: 'RENDA A', valorNovo: 'RENDA' },
        { movimento: 1, campo: 'dataLancamento', valorLido: DIA, valorNovo: outroDia },
        { movimento: 1, campo: 'dataValor', valorLido: DIA, valorNovo: outroDia },
      ]),
    );
    expect(verificacao.porVerificar).toEqual([0, 1]);
  });

  it('R2: uma verificação feita ao corrigir desfaz-se com uma correção do estado', () => {
    const extrato = comEstados(extratoPequeno(), ['ok', 'rever', 'ok']);
    const corrigido = aplicarCorrecoes(extrato, [
      { movimento: 1, campo: 'saldoLido', valorLido: cents(10750), valorNovo: cents(10750) },
      { movimento: 1, campo: 'estado', valorLido: 'rever', valorNovo: 'rever' },
    ]);
    expect(verificarExtrato(corrigido).porVerificar).toEqual([1]);
  });

  it('recusa logo um montante que não é positivo ou um lado que não é D nem C', () => {
    const extrato = extratoPequeno();
    expect(() =>
      aplicarCorrecoes(extrato, [
        { movimento: 0, campo: 'valor', valorLido: cents(1000), valorNovo: cents(0) },
      ]),
    ).toThrow(RangeError);
    expect(() =>
      aplicarCorrecoes(extrato, [
        { movimento: 0, campo: 'valor', valorLido: cents(1000), valorNovo: cents(-1000) },
      ]),
    ).toThrow(RangeError);
    expect(() =>
      aplicarCorrecoes(extrato, [
        // Um lado que só chega de fora (JSON, base de dados), fora do tipo.
        { movimento: 0, campo: 'lado', valorLido: 'C', valorNovo: 'X' as LadoMovimento },
      ]),
    ).toThrow(RangeError);
  });

  it('sem correções, devolve um extrato igual', () => {
    const extrato = extratoPequeno();
    expect(aplicarCorrecoes(extrato, [])).toEqual(extrato);
  });

  it('a última correção de um campo é a que conta', () => {
    const extrato = extratoPequeno();
    const corrigido = aplicarCorrecoes(extrato, [
      { movimento: 0, campo: 'valor', valorLido: cents(1000), valorNovo: cents(2000) },
      { movimento: 0, campo: 'valor', valorLido: cents(1000), valorNovo: cents(1500) },
    ]);
    expect(corrigido.movimentos[0]?.valor).toBe(1500);
  });

  it('corrigir a data de lançamento tira a marca de data preenchida; a data-valor não', () => {
    const base = extratoPequeno();
    const extrato = {
      ...base,
      movimentos: base.movimentos.map((m) => ({ ...m, dataPreenchida: true })),
    };
    const novoDia = criarDataCivil(2031, 3, 5);
    const corrigido = aplicarCorrecoes(extrato, [
      { movimento: 0, campo: 'dataLancamento', valorLido: DIA, valorNovo: novoDia },
      { movimento: 1, campo: 'dataValor', valorLido: DIA, valorNovo: novoDia },
    ]);
    expect(corrigido.movimentos.map((m) => m.dataPreenchida)).toEqual([false, true, true]);
    expect(corrigido.movimentos[0]?.dataLancamento).toEqual(novoDia);
    expect(corrigido.movimentos[1]?.dataValor).toEqual(novoDia);
    expect(verificarExtrato(corrigido).avisos).toMatchObject([
      { tipo: 'datasPreenchidas', movimentos: [1, 2] },
    ]);
  });

  it('recusa uma correção de um movimento que não existe', () => {
    const extrato = extratoPequeno();
    for (const posicao of [-1, 3, 1.5]) {
      expect(() =>
        aplicarCorrecoes(extrato, [
          { movimento: posicao, campo: 'descritivo', valorLido: 'X', valorNovo: 'Y' },
        ]),
      ).toThrow(
        `A correção refere o movimento ${posicao}, que não existe no extrato (tem 3 movimentos).`,
      );
    }
  });

  it('recusa uma correção cujo valor lido não é o do extrato (é de outro extrato)', () => {
    const extrato = extratoPequeno();
    expect(() =>
      aplicarCorrecoes(extrato, [
        { movimento: 0, campo: 'valor', valorLido: cents(999), valorNovo: cents(1000) },
      ]),
    ).toThrow('O valor lido da correção ao campo «valor» do movimento 0 não é o do extrato.');
    expect(() =>
      aplicarCorrecoes(extrato, [
        {
          movimento: 0,
          campo: 'dataLancamento',
          valorLido: criarDataCivil(2031, 3, 4),
          valorNovo: DIA,
        },
      ]),
    ).toThrow(/campo «dataLancamento» do movimento 0/);
    // Uma data igual, noutro objeto, é a mesma data.
    expect(() =>
      aplicarCorrecoes(extrato, [
        {
          movimento: 0,
          campo: 'dataLancamento',
          valorLido: criarDataCivil(2031, 3, 3),
          valorNovo: criarDataCivil(2031, 3, 4),
        },
      ]),
    ).not.toThrow();
  });
});

describe('marcarTodasVerificadas', () => {
  it('R2: dá uma correção do estado por cada linha por verificar e sem erro, e o extrato confere', () => {
    const extrato = comEstados(extratoPequeno(), ['ok', 'auto', 'rever']);
    const marcadas = marcarTodasVerificadas(extrato, []);
    expect(marcadas).toEqual([
      { movimento: 1, campo: 'estado', valorLido: 'auto', valorNovo: 'ok' },
      { movimento: 2, campo: 'estado', valorLido: 'rever', valorNovo: 'ok' },
    ]);
    expect(verificarExtrato(aplicarCorrecoes(extrato, marcadas)).estado).toBe('confere');
  });

  it('R2: desfaz-se com as correções de desfazerMarcacao, ou tirando-a do registo', () => {
    const extrato = comEstados(extratoPequeno(), ['ok', 'auto', 'rever']);
    const marcadas = marcarTodasVerificadas(extrato, []);
    const desfeitas = desfazerMarcacao(extrato, [], marcadas);
    const deVolta = verificarExtrato(aplicarCorrecoes(extrato, [...marcadas, ...desfeitas]));
    expect(deVolta.porVerificar).toEqual([1, 2]);
    expect(deVolta.estado).toBe('avisos');
    expect(verificarExtrato(aplicarCorrecoes(extrato, marcadas.slice(1))).porVerificar).toEqual([
      1,
    ]);
  });

  it('R2: desfazer volta ao estado que a linha tinha antes de marcada, mesmo com correções anteriores', () => {
    const extrato = comEstados(extratoPequeno(), ['ok', 'ok', 'rever']);
    // Uma pessoa pôs a linha 1, que o leitor deu como ok, a rever.
    const anteriores: readonly CorrecaoMovimento[] = [
      { movimento: 1, campo: 'estado', valorLido: 'ok', valorNovo: 'rever' },
    ];
    const marcadas = marcarTodasVerificadas(extrato, anteriores);
    expect(marcadas).toEqual([
      { movimento: 1, campo: 'estado', valorLido: 'ok', valorNovo: 'ok' },
      { movimento: 2, campo: 'estado', valorLido: 'rever', valorNovo: 'ok' },
    ]);
    const desfeitas = desfazerMarcacao(extrato, anteriores, marcadas);
    expect(desfeitas).toEqual([
      { movimento: 1, campo: 'estado', valorLido: 'ok', valorNovo: 'rever' },
      { movimento: 2, campo: 'estado', valorLido: 'rever', valorNovo: 'rever' },
    ]);
    const deVolta = aplicarCorrecoes(extrato, [...anteriores, ...marcadas, ...desfeitas]);
    expect(deVolta).toEqual(aplicarCorrecoes(extrato, anteriores));
    expect(verificarExtrato(deVolta).porVerificar).toEqual([1, 2]);
  });

  it('desfazerMarcacao recusa uma correção que não é do estado para ok ou de um movimento que não existe', () => {
    const extrato = comEstados(extratoPequeno(), ['ok', 'auto', 'rever']);
    expect(() =>
      desfazerMarcacao(
        extrato,
        [],
        [{ movimento: 3, campo: 'estado', valorLido: 'ok', valorNovo: 'ok' }],
      ),
    ).toThrow('A correção refere o movimento 3, que não existe no extrato (tem 3 movimentos).');
    expect(() =>
      desfazerMarcacao(
        extrato,
        [],
        [{ movimento: 1, campo: 'estado', valorLido: 'auto', valorNovo: 'rever' }],
      ),
    ).toThrow(
      'A correção ao movimento 1 não marca a linha como verificada (o estado novo não é ok).',
    );
  });

  it('não marca as linhas com erro nem as já verificadas, e conta as correções anteriores', () => {
    const base = comEstados(extratoPequeno(), ['rever', 'rever', 'rever']);
    const anteriores: readonly CorrecaoMovimento[] = [
      // A linha 0 já foi verificada por uma pessoa.
      { movimento: 0, campo: 'estado', valorLido: 'rever', valorNovo: 'ok' },
      // A linha 2 passa a ter erro.
      { movimento: 2, campo: 'saldoLido', valorLido: cents(11250), valorNovo: cents(1) },
    ];
    expect(marcarTodasVerificadas(base, anteriores)).toEqual([
      { movimento: 1, campo: 'estado', valorLido: 'rever', valorNovo: 'ok' },
    ]);
  });

  it('sem nada por verificar, não dá correções', () => {
    expect(marcarTodasVerificadas(extratoPequeno(), [])).toEqual([]);
  });
});
