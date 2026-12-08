import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  numeroCompletoDoDocumento,
  numerosCoincidem,
  numerosDeDocumento,
  numerosReferidos,
  todosOsNumeros,
} from './index.ts';

// Números de documento nos descritivos das contas correntes. Regras provisórias ⚠️, como na app
// Gabinete 1.10.30 (#66). Todos os descritivos são inventados.

describe('numerosDeDocumento: o que vem depois de nº', () => {
  it.each([
    ['V/Fatura nº 0788', ['788']],
    ['N/Recibo n.º 0063', ['63']],
    ['FT Nº 3141/3142/', ['3141', '3142']],
    ['Faturas nº 12, 013; 14-15', ['12', '13', '14', '15']],
    ['Nº 5 e Nº 6', ['5', '6']], // um algarismo chega
    ['Recibo NO 12 e N°34', ['12', '34']], // NO e ° também servem
    ['Recibo n. 000', []], // só zeros: fica vazio e cai
    ['Pagamento renda', []],
    ['Renda do ano 2025', ['2025']], // ⚠️ como a app: o N não precisa de começar a palavra
  ])('«%s» → %j', (descritivo, esperado) => {
    expect(numerosDeDocumento(descritivo)).toEqual(esperado);
  });
});

describe('numerosReferidos: os números a seguir a FT, FA, Fatura, Doc…', () => {
  it.each([
    ['TRF FT 12/2025', ['12', '2025']],
    ['Transferência FT Nº 592', ['592']],
    ['Liq. FA 2024/31', ['2024', '31']],
    ['Doc. 123', ['123']],
    ['Factura 99', ['99']],
    ['Faturação 4321', ['4321']],
    ['FT A2025/77', ['2025', '77']], // as letras antes do número saem
    ['FT 12 AB34', ['12', '34']],
    ['FT 123 renda', ['123']],
    ['FT 7 e FT 07', []], // um algarismo não chega
    ['FT 70', ['70']],
    ['Pagamento renda 2025', []],
  ])('«%s» → %j', (descritivo, esperado) => {
    expect(numerosReferidos(descritivo)).toEqual(esperado);
  });
});

describe('numeroCompletoDoDocumento: o primeiro nº, por inteiro', () => {
  it.each([
    ['V/Fatura nº 5310/19', '5310/19'],
    ['Fatura n.º 0042/2025', '42/2025'],
    ['Fatura nº FT 0007/025', 'FT0007/25'], // os zeros só saem no início e depois de /
    ['Recibo nº 000', '0'],
    ['Nota nº 2025.12-A', '2025.12-A'],
    ['Renda do ano 2025', '2025'], // ⚠️ como a app
    ['Renda', ''],
  ])('«%s» → «%s»', (descritivo, esperado) => {
    expect(numeroCompletoDoDocumento(descritivo)).toBe(esperado);
  });
});

describe('todosOsNumeros: os números com 2 algarismos ou mais', () => {
  it.each([
    ['FT 12/2025 ref 007 e 5', ['12', '2025']], // 007 fica 7, curto demais
    ['A1B22C333', ['22', '333']],
    ['Recibo 0100 e 00', ['100']],
    ['Renda', []],
  ])('«%s» → %j', (descritivo, esperado) => {
    expect(todosOsNumeros(descritivo)).toEqual(esperado);
  });
});

describe('numerosCoincidem', () => {
  it.each([
    ['788', '788', true],
    ['12', '12', true], // iguais, mesmo curtos
    ['2025788', '788', true], // um acaba no outro, os dois com 3 algarismos ou mais
    ['788', '2025788', true],
    ['788', '88', false], // 88 é curto demais
    ['789', '788', false],
    ['', '', false],
    ['', '788', false],
  ])('%s e %s → %s', (a, b, esperado) => {
    expect(numerosCoincidem(a, b)).toBe(esperado);
  });

  it('é simétrica', () => {
    const numero = fc.stringMatching(/^\d{0,6}$/);
    fc.assert(
      fc.property(numero, numero, (a, b) => {
        expect(numerosCoincidem(a, b)).toBe(numerosCoincidem(b, a));
      }),
    );
  });
});
