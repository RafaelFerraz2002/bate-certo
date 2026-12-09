import { describe, expect, it } from 'vitest';

import {
  campoDeMorada,
  contaEntra,
  contasFolha,
  registarTerceiro,
  saftDeContabilidade,
  type TerceiroSaft,
} from './regras-provisorias.ts';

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
