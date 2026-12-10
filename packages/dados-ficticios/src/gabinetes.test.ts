import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { criarAleatorio } from './aleatorio.ts';
import { gerarGabinetes, MAXIMO_EMPRESAS_POR_GABINETE } from './gabinetes.ts';

// ADR-005, secção 7: sempre dois gabinetes e, em cada um, pelo menos duas empresas, para que "A não
// vê nada de B" seja sempre testável (R3).

const semente = fc.integer();

describe('gerarGabinetes', () => {
  it('R3: dá sempre dois gabinetes, cada um com pelo menos duas empresas com contas', () => {
    fc.assert(
      fc.property(semente, (s) => {
        const gabinetes = gerarGabinetes(criarAleatorio(s));
        expect(gabinetes).toHaveLength(2);
        for (const gabinete of gabinetes) {
          expect(gabinete.empresas.length).toBeGreaterThanOrEqual(2);
          for (const empresa of gabinete.empresas) {
            expect(empresa.nome).not.toBe('');
            expect(empresa.contas.length).toBeGreaterThanOrEqual(1);
          }
        }
      }),
    );
  });

  it('respeita o número de empresas pedido, sem descer de duas', () => {
    const gabinetes = gerarGabinetes(criarAleatorio(1), { empresasPorGabinete: 4 });
    expect(gabinetes.map((g) => g.empresas.length)).toEqual([4, 4]);
    expect(() => gerarGabinetes(criarAleatorio(1), { empresasPorGabinete: 1 })).toThrow(RangeError);
  });

  it.each([Number.NaN, 2.5, MAXIMO_EMPRESAS_POR_GABINETE + 1])(
    'recusa um número de empresas que não é um inteiro entre 2 e o máximo: %s',
    (empresasPorGabinete) => {
      expect(() => gerarGabinetes(criarAleatorio(1), { empresasPorGabinete })).toThrow(RangeError);
    },
  );

  it('com o máximo de empresas, os nomes continuam todos diferentes', () => {
    const gabinetes = gerarGabinetes(criarAleatorio(4), {
      empresasPorGabinete: MAXIMO_EMPRESAS_POR_GABINETE,
    });
    const nomes = gabinetes.flatMap((g) => g.empresas.map((e) => e.nome));
    expect(new Set(nomes).size).toBe(2 * MAXIMO_EMPRESAS_POR_GABINETE);
  });

  it('os identificadores, os NIFs e os IBANs não se repetem', () => {
    fc.assert(
      fc.property(semente, (s) => {
        const gabinetes = gerarGabinetes(criarAleatorio(s), { empresasPorGabinete: 5 });
        const empresas = gabinetes.flatMap((g) => g.empresas);
        const contas = empresas.flatMap((e) => e.contas);
        const nifs = [...gabinetes, ...empresas].map((x) => x.nif);
        const ids = [...gabinetes, ...empresas, ...contas].map((x) => x.id);
        expect(new Set(nifs).size).toBe(nifs.length);
        expect(new Set(ids).size).toBe(ids.length);
        expect(new Set(contas.map((c) => c.iban)).size).toBe(contas.length);
      }),
    );
  });

  it('cada conta bancária tem banco, BIC e uma subconta da 12 própria da empresa', () => {
    for (const empresa of gerarGabinetes(criarAleatorio(2)).flatMap((g) => g.empresas)) {
      const subcontas = empresa.contas.map((c) => c.contaContabilistica);
      expect(new Set(subcontas).size).toBe(subcontas.length);
      for (const conta of empresa.contas) {
        expect(conta.contaContabilistica).toMatch(/^12\d+$/);
        expect(conta.iban.slice(4, 8)).toBe(conta.banco.codigo);
        expect(conta.banco.nome).not.toBe('');
        expect(conta.banco.bic).toMatch(/^[A-Z]{6}[A-Z0-9]{2}$/);
      }
    }
  });

  it('os NIFs das empresas e dos gabinetes começam por 5 (pessoas coletivas)', () => {
    const gabinetes = gerarGabinetes(criarAleatorio(3));
    const nifs = [...gabinetes, ...gabinetes.flatMap((g) => g.empresas)].map((x) => x.nif);
    expect(nifs.every((nif) => nif.startsWith('5'))).toBe(true);
  });
});
