import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { criarAleatorio } from './aleatorio.ts';
import {
  BANCOS,
  digitoControloNif,
  ibanFicticio,
  ibanPassaControlo,
  nifFicticio,
  referenciaFicticia,
} from './identificadores.ts';

// ADR-004 e CLAUDE.md: os NIFs e IBANs gerados têm o dígito de controlo inválido, para nunca serem
// os de uma pessoa ou empresa real. A mesma regra do `pnpm verificar:dados-reais` confere-se também
// em scripts/src/dados-ficticios.test.ts, com o próprio check.

const semente = fc.integer();

describe('NIF fictício', () => {
  it('tem 9 algarismos, começa pelo prefixo pedido e o dígito de controlo nunca está certo', () => {
    fc.assert(
      fc.property(semente, fc.constantFrom('5', '1', '2', '9'), (s, prefixo) => {
        const nif = nifFicticio(criarAleatorio(s), prefixo);
        expect(nif).toMatch(/^\d{9}$/);
        expect(nif.startsWith(prefixo)).toBe(true);
        expect(Number.parseInt(nif.charAt(8), 10)).not.toBe(digitoControloNif(nif.slice(0, 8)));
      }),
      { numRuns: 1000 },
    );
  });

  it('o dígito de controlo segue a regra da AT: 11 − (Σ dᵢ·(9−i) mod 11), e 0 quando dá 10 ou 11', () => {
    // 1·9 + 2·8 + 3·7 + 4·6 + 5·5 + 6·4 + 7·3 + 8·2 = 156; 156 mod 11 = 2; 11 − 2 = 9.
    expect(digitoControloNif('12345678')).toBe(9);
    // Soma 0: o resto 0 dá 11, que passa a 0.
    expect(digitoControloNif('00000000')).toBe(0);
    // 1·9 = 9; resto 9; 11 − 9 = 2.
    expect(digitoControloNif('10000000')).toBe(2);
    // 1·9 + 1·2 = 11: resto 0, controlo 11, que passa a 0. 1·9 + 1·3 = 12: resto 1, controlo 10, 0.
    expect(digitoControloNif('10000001')).toBe(0);
    expect(digitoControloNif('10000010')).toBe(0);
    // 6·3 = 18: resto 7; 11 − 7 = 4.
    expect(digitoControloNif('00000060')).toBe(4);
  });

  it('recusa um prefixo que não é um algarismo', () => {
    expect(() => nifFicticio(criarAleatorio(1), 'x')).toThrow(RangeError);
  });
});

describe('IBAN fictício', () => {
  it('é PT50 com 21 algarismos, começa pelo código do banco e nunca passa no mod 97', () => {
    fc.assert(
      fc.property(semente, fc.constantFrom(...BANCOS), (s, banco) => {
        const iban = ibanFicticio(criarAleatorio(s), banco.codigo);
        expect(iban).toMatch(/^PT50\d{21}$/);
        expect(iban.slice(4, 8)).toBe(banco.codigo);
        expect(ibanPassaControlo(iban)).toBe(false);
      }),
      { numRuns: 1000 },
    );
  });

  it('ibanPassaControlo aceita um IBAN que só existe durante o teste', () => {
    // Constrói-se um IBAN com o controlo certo a partir de um fictício: entre as 100 hipóteses para
    // os dois últimos algarismos, há sempre uma que passa (o resto mod 97 percorre todos os valores).
    // Nunca fica escrito no código (o verificar:dados-reais apanhava-o).
    const base = ibanFicticio(criarAleatorio(10), '0000').slice(0, -2);
    const finais = Array.from({ length: 100 }, (_, i) => i.toString().padStart(2, '0'));
    const validos = finais.map((f) => `${base}${f}`).filter((iban) => ibanPassaControlo(iban));
    expect(validos.length).toBeGreaterThan(0);
    expect(validos.length).toBeLessThan(100);
    expect(ibanPassaControlo('PT50 0000')).toBe(false);
    expect(ibanPassaControlo('não é um iban')).toBe(false);
  });

  it('recusa um código de banco que não tem 4 algarismos', () => {
    expect(() => ibanFicticio(criarAleatorio(1), '12')).toThrow(RangeError);
  });
});

describe('referência fictícia', () => {
  it('tem 9 algarismos e nunca passa por um NIF válido, para o verificar:dados-reais não a apanhar', () => {
    fc.assert(
      fc.property(semente, (s) => {
        const referencia = referenciaFicticia(criarAleatorio(s));
        expect(referencia).toMatch(/^\d{9}$/);
        expect(Number.parseInt(referencia.charAt(8), 10)).not.toBe(
          digitoControloNif(referencia.slice(0, 8)),
        );
      }),
      { numRuns: 1000 },
    );
  });
});
