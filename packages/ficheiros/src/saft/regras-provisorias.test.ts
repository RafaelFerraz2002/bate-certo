import { criarDataCivil } from '@bate-certo/dominio';
import { describe, expect, it } from 'vitest';

import {
  campoDeMorada,
  contaEntra,
  contasFolha,
  dataDoLancamento,
  LANCAMENTOS_SAFT,
  lancamentoDeApuramento,
  linhaDeAbertura,
  registarTerceiro,
  saftDeContabilidade,
  type TerceiroSaft,
} from './regras-provisorias.ts';

describe('⚠️ lançamentos: períodos de apuramento (13 a 16)', () => {
  const { primeiroPeriodoDeApuramento, ultimoPeriodoDeApuramento } = LANCAMENTOS_SAFT;
  const periodos = Array.from(
    { length: ultimoPeriodoDeApuramento - primeiroPeriodoDeApuramento + 1 },
    (_, i) => primeiroPeriodoDeApuramento + i,
  );

  it('os períodos de apuramento são o 13, 14, 15 e 16', () => {
    expect(periodos).toStrictEqual([13, 14, 15, 16]);
  });

  it.each(periodos)('período %i → a data passa a 31/12 do mesmo ano', (periodo) => {
    expect(dataDoLancamento(criarDataCivil(2025, 6, 15), periodo)).toStrictEqual(
      criarDataCivil(2025, 12, 31),
    );
  });

  it.each([0, 1, 6, 12])('período %i → a data fica como está', (periodo) => {
    const data = criarDataCivil(2025, 6, 15);
    expect(dataDoLancamento(data, periodo)).toBe(data);
  });

  it('como a app, um período acima de 16 também passa a 31/12', () => {
    expect(dataDoLancamento(criarDataCivil(2024, 2, 29), 17)).toStrictEqual(
      criarDataCivil(2024, 12, 31),
    );
  });
});

describe('⚠️ lançamentos: apuramento (contas 811 e 818)', () => {
  it.each([
    [['1211', '811'], true],
    [['8111', '2111'], true],
    [['818', '6221'], true],
    [['81811'], true],
    [['81', '812', '8', '7811', '1811'], false],
    [[], false],
  ])('contas %j → %s', (contas, esperado) => {
    expect(lancamentoDeApuramento(contas)).toBe(esperado);
  });
});

describe('⚠️ lançamentos: linhas de abertura', () => {
  const normal = { mesEscrito: 3, periodo: 3, descricao: 'Pagamento fictício' };

  it('uma linha normal não é de abertura', () => {
    expect(linhaDeAbertura(normal)).toBe(false);
  });

  it('é de abertura com o Period 0', () => {
    expect(linhaDeAbertura({ ...normal, periodo: 0 })).toBe(true);
  });

  it('é de abertura com o mês 00 escrito na data', () => {
    expect(linhaDeAbertura({ ...normal, mesEscrito: 0 })).toBe(true);
  });

  it.each([
    'Abertura do exercício',
    'ABERTURA',
    'Lançamento de passagem de ano',
    'PASSAGEM DE ANO 2025',
    'Ábertura',
    'Reabertura de conta',
  ])('é de abertura com o descritivo «%s» (sem acentos nem maiúsculas a contar)', (descricao) => {
    expect(linhaDeAbertura({ ...normal, descricao })).toBe(true);
  });

  it.each(['Passagem do ano', 'Abert.', 'Abrir conta', ''])(
    'o descritivo «%s» não chega',
    (descricao) => {
      expect(linhaDeAbertura({ ...normal, descricao })).toBe(false);
    },
  );
});

describe('⚠️ moradas vazias', () => {
  it.each(['desconhecido', 'Desconhecido', 'DESCONHECIDO', 'n/a', 'N/A', 'na', '-', '---', '0'])(
    '«%s» conta como vazio',
    (valor) => {
      expect(campoDeMorada(valor)).toBe('');
      expect(campoDeMorada(` ${valor} `)).toBe('');
    },
  );

  it.each(['0000', '.', '...'])('«%s» também (vários zeros ou pontos)', (valor) => {
    expect(campoDeMorada(valor)).toBe('');
  });

  it.each([
    ['Rua Inventada, 1', 'Rua Inventada, 1'],
    ['  Lisboa ', 'Lisboa'],
    ['1000-001', '1000-001'],
    ['0-', '0-'],
    ['Desconhecida', 'Desconhecida'],
  ])('«%s» fica «%s»', (valor, esperado) => {
    expect(campoDeMorada(valor)).toBe(esperado);
  });
});

describe('⚠️ contas que entram', () => {
  it.each([
    ['GM', true],
    [null, true],
    ['GA', false],
    ['GR', false],
    ['AM', false],
  ])('categoria %s → %s', (categoria, entra) => {
    expect(contaEntra(categoria)).toBe(entra);
  });
});

describe('⚠️ SAF-T de contabilidade ou de faturação', () => {
  it.each([
    ['C', false, true],
    ['I', false, true],
    ['C', true, true],
    ['F', true, false],
    ['P', true, false],
    ['T', false, false],
  ])('TaxAccountingBasis %s, com lançamentos %s → %s', (base, temLancamentos, esperado) => {
    expect(saftDeContabilidade(base, temLancamentos)).toBe(esperado);
  });

  it.each([
    [true, true],
    [false, false],
  ])('sem TaxAccountingBasis, decidem os lançamentos (%s → %s)', (temLancamentos, esperado) => {
    expect(saftDeContabilidade(null, temLancamentos)).toBe(esperado);
  });
});

describe('⚠️ regra da folha', () => {
  it('com contas GM no ficheiro, as folhas são as GM', () => {
    const folhas = contasFolha([
      { id: '12', categoria: 'GA' },
      { id: '121', categoria: 'GM' },
      { id: '13', categoria: null },
      { id: '1311', categoria: 'GM' },
    ]);
    expect([...folhas].sort()).toEqual(['121', '1311']);
  });

  it('sem nenhuma GM, as folhas são as contas sem subcontas', () => {
    const folhas = contasFolha([
      { id: '2', categoria: null },
      { id: '21', categoria: null },
      { id: '211', categoria: null },
      { id: '2111', categoria: null },
      { id: '2112', categoria: null },
      { id: '212', categoria: null },
      { id: '22', categoria: null },
      { id: '3', categoria: null },
    ]);
    expect([...folhas].sort()).toEqual(['2111', '2112', '212', '22', '3']);
  });

  it('sem nenhuma GM, a ordem das contas não muda as folhas', () => {
    const folhas = contasFolha([
      { id: '2111', categoria: null },
      { id: '3', categoria: null },
      { id: '21', categoria: null },
      { id: '211', categoria: null },
    ]);
    expect([...folhas].sort()).toEqual(['2111', '3']);
  });
});

describe('⚠️ terceiros: o primeiro NIF e a primeira morada de cada conta', () => {
  it('guarda o primeiro NIF visto e a primeira morada com rua ou localidade', () => {
    const terceiros = new Map<string, TerceiroSaft>();
    registarTerceiro(terceiros, '2111', '500000001', []);
    registarTerceiro(terceiros, '2111', '500000002', [
      { morada: 'Rua A', localidade: '', pais: 'PT' },
      { morada: 'Rua Z', localidade: '', pais: 'PT' },
    ]);
    registarTerceiro(terceiros, '2111', '', [{ morada: 'Rua B', localidade: '', pais: 'PT' }]);
    registarTerceiro(terceiros, '2211', '', [
      { morada: '', localidade: '', pais: 'PT' },
      { morada: 'Rua C', localidade: '', pais: 'PT' },
    ]);
    registarTerceiro(terceiros, '', '500000003', []);
    expect([...terceiros.values()]).toEqual([
      { conta: '2111', nif: '500000001', morada: { morada: 'Rua A', localidade: '', pais: 'PT' } },
    ]);
  });
});
