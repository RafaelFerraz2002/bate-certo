import { describe, expect, it } from 'vitest';

import { criarGerador, SEMENTE_DOS_TESTES } from './index.ts';

// ADR-005, secção 7: um só gerador, com semente fixa. A mesma semente dá sempre os mesmos dados.

describe('criarGerador', () => {
  it('a mesma semente dá os mesmos gabinetes; outra semente, outros', () => {
    const a = criarGerador(SEMENTE_DOS_TESTES).gabinetes();
    expect(criarGerador(SEMENTE_DOS_TESTES).gabinetes()).toEqual(a);
    expect(criarGerador(SEMENTE_DOS_TESTES + 1).gabinetes()).not.toEqual(a);
  });

  it('os gabinetes de um gerador são sempre os mesmos, chamados as vezes que forem', () => {
    const gerador = criarGerador(SEMENTE_DOS_TESTES);
    expect(gerador.gabinetes()).toEqual(gerador.gabinetes());
  });

  it('guarda a semente, para a mensagem de um teste que falha', () => {
    expect(criarGerador(42).semente).toBe(42);
  });

  it('os dados devolvidos estão congelados', () => {
    const [gabinete] = criarGerador(SEMENTE_DOS_TESTES).gabinetes();
    expect(Object.isFrozen(gabinete)).toBe(true);
    expect(Object.isFrozen(gabinete?.empresas)).toBe(true);
  });
});
