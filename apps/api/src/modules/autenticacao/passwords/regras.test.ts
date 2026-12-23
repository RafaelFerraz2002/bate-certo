import { COMPRIMENTO_MAXIMO_DA_PASSWORD, pedidoEntrar } from '@bate-certo/contratos';
import { describe, expect, it } from 'vitest';

import { PASSWORDS_CONHECIDAS } from './passwords-conhecidas.ts';
import { COMPRIMENTO_MINIMO, validarPasswordNova } from './regras.ts';

// Passwords fictícias, inventadas para os testes. As "conhecidas" vêm da lista pública (SecLists).
const BOA = 'gato-laranja-no-telhado-azul';
const CONHECIDA = 'password123456789';

const MENSAGEM_CURTA = 'A password tem de ter pelo menos 15 caracteres.';
const MENSAGEM_LONGA = `A password pode ter até ${COMPRIMENTO_MAXIMO_DA_PASSWORD} caracteres.`;
const MENSAGEM_SO_ESPACOS = 'A password não pode ter só espaços.';
const MENSAGEM_CONHECIDA =
  'Esta password está numa lista de passwords conhecidas e fáceis de adivinhar. Escolha outra.';

describe('validarPasswordNova', () => {
  it('aceita uma password com 15 ou mais caracteres que não está na lista', () => {
    expect(COMPRIMENTO_MINIMO).toBe(15);
    expect(validarPasswordNova(BOA)).toEqual({ valida: true });
    expect(validarPasswordNova('abcdefghij-1234')).toEqual({ valida: true });
  });

  it('recusa menos de 15 caracteres, com a mensagem em português (ADR-004, secção 9)', () => {
    for (const curta of ['', 'a', 'abcdefghij-123', ' '.repeat(14)]) {
      expect(validarPasswordNova(curta)).toEqual({
        valida: false,
        motivo: 'curta',
        mensagem: MENSAGEM_CURTA,
      });
    }
  });

  it('sem regras de composição: só letras minúsculas ou só algarismos servem (NIST)', () => {
    expect(validarPasswordNova('cavaloazulnocampo')).toEqual({ valida: true });
    expect(validarPasswordNova('739184620573918')).toEqual({ valida: true });
  });

  it('conta caracteres e não unidades de UTF-16: um emoji conta como um', () => {
    const quatorzeComEmoji = `${'a'.repeat(13)}🔑`; // 14 caracteres, 15 unidades de UTF-16
    expect(quatorzeComEmoji).toHaveLength(15);
    expect(validarPasswordNova(quatorzeComEmoji)).toMatchObject({ valida: false, motivo: 'curta' });
    expect(validarPasswordNova(`${quatorzeComEmoji}🔑`)).toEqual({ valida: true });
    expect(validarPasswordNova('ção-ção-ção-ção')).toEqual({ valida: true });
  });

  it('conta os caracteres na forma NFKC: um acento decomposto não conta a mais', () => {
    const quatorze = 'ção-ção-ção-çã'; // 14 caracteres
    expect([...quatorze.normalize('NFD')].length).toBeGreaterThanOrEqual(15);
    expect(validarPasswordNova(quatorze.normalize('NFD'))).toMatchObject({ motivo: 'curta' });
  });

  it('recusa uma password acima do máximo do contrato (1024): a que se cria serve para entrar', () => {
    const maxima = 'a'.repeat(COMPRIMENTO_MAXIMO_DA_PASSWORD);
    expect(validarPasswordNova(maxima)).toEqual({ valida: true });
    expect(validarPasswordNova(`${maxima}a`)).toEqual({
      valida: false,
      motivo: 'longa',
      mensagem: MENSAGEM_LONGA,
    });
  });

  it('o máximo conta como o contrato (pontos de código, antes do NFKC), também com vários bytes', () => {
    const maximo = COMPRIMENTO_MAXIMO_DA_PASSWORD;
    const casos = [
      // Um emoji são duas unidades de UTF-16, e conta como um.
      ['🔑'.repeat(maximo), true],
      ['🔑'.repeat(maximo + 1), false],
      ['ç'.repeat(maximo), true],
      ['ç'.repeat(maximo + 1), false],
      // 'ﬃ' passa a três caracteres ('ffi') no NFKC: conta como um, como chega.
      ['ﬃ'.repeat(maximo), true],
      ['ﬃ'.repeat(maximo + 1), false],
      // Um acento decomposto (e + ´) são dois.
      ['e\u0301'.repeat(maximo / 2), true],
      [`${'e\u0301'.repeat(maximo / 2)}e`, false],
    ] as const;
    for (const [password, cabe] of casos) {
      const entrar = pedidoEntrar.safeParse({ nomeUtilizador: 'pessoa.ficticia', password });
      expect(entrar.success, `${[...password].length} caracteres no login`).toBe(cabe);
      expect(validarPasswordNova(password).valida, `${[...password].length} caracteres`).toBe(cabe);
    }
  });

  it('não corta os espaços: contam como caracteres', () => {
    expect(validarPasswordNova(`  ${'a'.repeat(13)}`)).toEqual({ valida: true });
  });

  it('recusa uma password só com espaços, de qualquer tipo (decisão do dono, 2026-12-23)', () => {
    for (const espacos of [
      ' '.repeat(15),
      '\t'.repeat(15),
      '\u00a0'.repeat(20), // espaço inseparável
      `${' '.repeat(10)}\u3000\n\t\u2003 `, // espaços de vários tipos
      '\u200b'.repeat(15), // de largura zero: não se vê
    ]) {
      expect(validarPasswordNova(espacos), JSON.stringify(espacos)).toEqual({
        valida: false,
        motivo: 'so_espacos',
        mensagem: MENSAGEM_SO_ESPACOS,
      });
    }
    // Basta um carácter que não seja um espaço.
    expect(validarPasswordNova(`${' '.repeat(14)}a`)).toEqual({ valida: true });
  });

  it('recusa as passwords da lista de conhecidas (ADR-004, secção 9)', () => {
    expect(validarPasswordNova(CONHECIDA)).toEqual({
      valida: false,
      motivo: 'conhecida',
      mensagem: MENSAGEM_CONHECIDA,
    });
  });

  it('recusa as da lista também com maiúsculas diferentes', () => {
    for (const variante of [
      'PASSWORD123456789',
      'Password123456789',
      'pAsSwOrD123456789',
      'ｐａｓｓｗｏｒｄ１２３４５６７８９', // a mesma, em caracteres de largura total (NFKC)
    ]) {
      expect(validarPasswordNova(variante)).toMatchObject({ valida: false, motivo: 'conhecida' });
    }
  });

  it('só recusa a entrada inteira, não um texto que a contenha', () => {
    expect(validarPasswordNova(`${CONHECIDA}-gato-azul`)).toEqual({ valida: true });
  });
});

describe('PASSWORDS_CONHECIDAS', () => {
  it('tem só entradas com 15 ou mais caracteres, em minúsculas, na forma NFKC e sem repetidas', () => {
    expect(PASSWORDS_CONHECIDAS.length).toBeGreaterThan(300);
    expect(new Set(PASSWORDS_CONHECIDAS).size).toBe(PASSWORDS_CONHECIDAS.length);
    for (const entrada of PASSWORDS_CONHECIDAS) {
      expect([...entrada].length, entrada).toBeGreaterThanOrEqual(COMPRIMENTO_MINIMO);
      expect(entrada, entrada).toBe(entrada.normalize('NFKC').toLowerCase());
    }
  });

  it('cada entrada da lista é recusada', () => {
    for (const entrada of PASSWORDS_CONHECIDAS) {
      expect(validarPasswordNova(entrada), entrada).toMatchObject({ motivo: 'conhecida' });
    }
  });
});
