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
// Gabinete 1.10.30 (#66; R17 no modelo de domínio). Todos os descritivos são inventados.

describe('numerosDeDocumento (R17): o que vem depois de nº', () => {
  it.each([
    ['V/Fatura nº 0788', ['788']],
    ['N/Recibo n.º 0063', ['63']],
    ['FT Nº 3141/3142/', ['3141', '3142']],
    ['Faturas nº 12, 013; 14-15', ['12', '13', '14', '15']],
    ['Nº 5 e Nº 6', ['5', '6']], // um algarismo chega
    // Mudou no #112: a app dava ['12', '34'], mas «NO 12» é a palavra «no»; o «O» no lugar do «º»
    // só conta com um «.» ou um algarismo colado.
    ['Recibo NO 12 e N°34', ['34']],
    ['Recibo NO.12 e N°34', ['12', '34']], // NO. e ° também servem
    ['Recibo n. 000', []], // só zeros: fica vazio e cai
    ['Pagamento renda', []],
  ])('«%s» → %j', (descritivo, esperado) => {
    expect(numerosDeDocumento(descritivo)).toEqual(esperado);
  });
});

describe('numerosReferidos (R17): os números a seguir a FT, FA, Fatura, Doc…', () => {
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

describe('numeroCompletoDoDocumento (R17): o primeiro nº, por inteiro', () => {
  it.each([
    ['V/Fatura nº 5310/19', '5310/19'],
    ['Fatura n.º 0042/2025', '42/2025'],
    ['Fatura nº FT 0007/025', 'FT0007/25'], // os zeros só saem no início e depois de /
    ['Recibo nº 000', '0'],
    ['Nota nº 2025.12-A', '2025.12-A'],
    ['Fatura nº 2025-0042', '2025-0042'], // depois de um hífen, os zeros ficam
    ['Renda', ''],
  ])('«%s» → «%s»', (descritivo, esperado) => {
    expect(numeroCompletoDoDocumento(descritivo)).toBe(esperado);
  });
});

// ⚠️ Desvio à app (#112): o «nº» só se reconhece no início de uma palavra, e o «O» no lugar do «º»
// só conta com um «.» ou um algarismo colado. A app dava 2025 em «Renda do ano 2025» (o caso saiu
// das duas tabelas acima, onde estava com o resultado da app, e passou para aqui), 15 em «Pago no
// 15» e «TA2025» em «Nota 2025 nº 5310/19». O resto do «nº» fica como na app («n.o», «NO.º»).
describe('R17: o «nº» só no início de uma palavra (#112)', () => {
  it.each([
    ['Renda do ano 2025', [], ''],
    ['Pago no 15', [], ''],
    ['PAGO NO 15', [], ''],
    ['Nota 2025', [], ''],
    ['Nota 2025 nº 5310/19', ['5310', '19'], '5310/19'],
    ['Recibo 12Nº 15', [], ''], // colado a um algarismo, o N não começa a palavra
    ['NO.15', ['15'], '15'],
    ['NO. 15', ['15'], '15'],
    ['NO15', ['15'], '15'],
    ['No.15', ['15'], '15'],
    ['nº 15', ['15'], '15'],
    ['N.º 15', ['15'], '15'],
    ['n° 15', ['15'], '15'],
    ['n.° 15', ['15'], '15'],
    ['V/Nº 15', ['15'], '15'], // a barra também separa palavras
    ['Fatura n.o 15', ['15'], '15'], // o «O» depois do ponto, como na app
    ['Fatura N.O 0788', ['788'], '788'],
    ['NO.º 15', ['15'], '15'],
    ['V/FTNº 0788', [], ''], // ⚠️ colado ao tipo, o N não começa a palavra
  ])('«%s» → %j e «%s»', (descritivo, numeros, completo) => {
    expect(numerosDeDocumento(descritivo)).toEqual(numeros);
    expect(numeroCompletoDoDocumento(descritivo)).toBe(completo);
  });

  // Nas referências, o N a seguir ao tipo fica como na app, com ou sem «º»: o #112 não o muda.
  it.each([
    ['FT No.592', ['592']],
    ['FT no 592', ['592']],
    ['FT N 592', ['592']],
    ['FT N   592', ['592']], // o N sozinho, com vários espaços
    ['FT N A2025/77', ['2025', '77']], // o N sozinho antes de uma série
    ['FT NO   15', ['15']],
  ])('nas referências: «%s» → %j', (descritivo, esperado) => {
    expect(numerosReferidos(descritivo)).toEqual(esperado);
  });
});

describe('todosOsNumeros (R17): os números com 2 algarismos ou mais', () => {
  it.each([
    ['FT 12/2025 ref 007 e 5', ['12', '2025']], // 007 fica 7, curto demais
    ['A1B22C333', ['22', '333']],
    ['Recibo 0100 e 00', ['100']],
    ['Renda', []],
    ['Pago no 15', ['15']], // sem «nº» (#112), mas a procura de todos os números vê-o
  ])('«%s» → %j', (descritivo, esperado) => {
    expect(todosOsNumeros(descritivo)).toEqual(esperado);
  });
});

describe('numerosCoincidem (R17)', () => {
  it.each([
    ['788', '788', true],
    ['12', '12', true], // iguais, mesmo curtos
    ['2025788', '788', true], // um acaba no outro, os dois com 3 caracteres ou mais
    ['788', '2025788', true],
    ['788', '88', false], // 88 é curto demais
    ['789', '788', false],
    ['12/3', '2/3', true], // contam os caracteres, com a barra, e não só os algarismos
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
