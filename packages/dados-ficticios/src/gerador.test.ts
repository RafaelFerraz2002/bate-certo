import { describe, expect, it } from 'vitest';

import {
  criarGerador,
  SEMENTE_DOS_TESTES,
  type ContaBancariaFicticia,
  type Gerador,
} from './index.ts';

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

  it('a mesma semente dá os mesmos extratos, lançamentos, páginas e ruído, pela mesma ordem', () => {
    expect(tudo(SEMENTE_DOS_TESTES)).toEqual(tudo(SEMENTE_DOS_TESTES));
    expect(tudo(SEMENTE_DOS_TESTES + 1)).not.toEqual(tudo(SEMENTE_DOS_TESTES));
  });

  it('cada chamada ao mesmo método dá dados novos', () => {
    const gerador = criarGerador(SEMENTE_DOS_TESTES);
    const [conta] = contas(gerador);
    expect(gerador.extrato(conta)).not.toEqual(gerador.extrato(conta));
  });
});

function contas(gerador: Gerador): [ContaBancariaFicticia, ...ContaBancariaFicticia[]] {
  const todas = gerador.gabinetes().flatMap((g) => g.empresas.flatMap((e) => e.contas));
  const [primeira, ...resto] = todas;
  if (primeira === undefined) throw new Error('O gerador não deu contas.');
  return [primeira, ...resto];
}

/** Uma chamada a cada método do gerador, sempre pela mesma ordem. */
function tudo(semente: number) {
  const gerador = criarGerador(semente);
  const [conta] = contas(gerador);
  const extrato = gerador.extrato(conta);
  const paginas = gerador.paginas(extrato, { layout: 'debito-credito', movimentosPorPagina: 10 });
  return {
    extrato,
    seguidos: gerador.extratosSeguidos(conta, { quantidade: 2 }),
    lancamentos: gerador.lancamentos(),
    espelho: gerador.espelhoDoExtrato(extrato, { desvios: [{ movimento: 0, desvio: 'em-falta' }] }),
    paginas,
    ruido: gerador.comRuido(paginas, { probabilidade: 0.2 }),
  };
}
