import { describe, expect, it } from 'vitest';

import { validarMt940 } from './validar.ts';

// A validação por releitura do MT940 (#85), como a app. Conta e valores inventados.

const CONTA = ':25:12345678901';

/** Um MT940 na forma da app, com as linhas dadas entre o :60F: e o :62F:. */
const mt940 = (
  meio: readonly string[],
  { inicial = 'C310228EUR10,00', final = 'C310331EUR10,00' } = {},
): string =>
  [
    ':20:STMT20310331',
    CONTA,
    ':28C:3/1',
    `:60F:${inicial}`,
    ...meio,
    `:62F:${final}`,
    `:64:${final}`,
    '-',
    '',
  ].join('\r\n');

const erros = (texto: string): readonly string[] => validarMt940(texto).erros;

describe('validarMt940', () => {
  it('um MT940 certo, sem movimentos', () => {
    expect(validarMt940(mt940([]))).toEqual({ ok: true, erros: [], movimentos: 0 });
  });

  it('saldo inicial + Σ :61: = saldo final, com débitos e créditos', () => {
    const texto = mt940(
      [
        ':61:3103020302C5,00NTRFNONREF//0001',
        ':86:A',
        ':61:3103030303D15,50NCHGNONREF//0002',
        ':86:B',
      ],
      { final: 'D310331EUR0,50' },
    );
    expect(validarMt940(texto)).toEqual({ ok: true, erros: [], movimentos: 2 });
  });

  it('o saldo final que não confere', () => {
    expect(erros(mt940([':61:3103020302C5,00NTRFNONREF//0001', ':86:A']))).toEqual([
      'O saldo inicial mais os movimentos (15,00\u00a0€) não dá o saldo final (10,00\u00a0€).',
    ]);
  });

  it('pela norma SWIFT, RC (estorno de crédito) subtrai e RD (estorno de débito) soma (erro da app, decisão do dono no PR #148)', () => {
    expect(
      erros(mt940([':61:3103020302RC5,00NTRFNONREF//0001'], { final: 'C310331EUR5,00' })),
    ).toEqual([]);
    expect(
      erros(mt940([':61:3103020302RD5,00NTRFNONREF//0001'], { final: 'C310331EUR15,00' })),
    ).toEqual([]);
    expect(
      erros(mt940([':61:3103020302RC5,00NTRFNONREF//0001'], { final: 'C310331EUR15,00' })),
    ).toEqual(['O saldo inicial mais os movimentos (5,00 €) não dá o saldo final (15,00 €).']);
  });

  it('uma linha a zero, ou com o montante mal formado, bloqueia', () => {
    expect(erros(mt940([':61:3103020302C0,00NMSCNONREF//0001', ':86:A']))).toEqual([
      'Linha 5: o montante do movimento tem de ser maior do que zero.',
    ]);
    expect(erros(mt940([':61:3103020302C5,0NMSCNONREF//0001']))[0]).toBe(
      'Linha 5: o montante do movimento tem de ser maior do que zero.',
    );
  });

  it('datas com o mês ou o dia fora do intervalo', () => {
    expect(erros(mt940([':61:3113020302C5,00NMSC'], { final: 'C310331EUR15,00' }))).toEqual([
      'Linha 5: data inválida no :61:.',
    ]);
    expect(erros(mt940([':61:3103320302C5,00NMSC'], { final: 'C310331EUR15,00' }))).toEqual([
      'Linha 5: data inválida no :61:.',
    ]);
  });

  it(':61: mal formado', () => {
    expect(erros(mt940([':61:310302C5,00XMSC']))).toEqual(['Linha 5: :61: mal formado.']);
  });

  it('caracteres fora do conjunto SWIFT e linhas compridas', () => {
    expect(
      erros(mt940([':61:3103020302C5,00NMSC', ':86:ÁGUA'], { final: 'C310331EUR15,00' })),
    ).toEqual(['Linha 6: caracteres fora do conjunto SWIFT.']);
    expect(
      erros(
        mt940([':61:3103020302C5,00NMSC', `:86:${'A'.repeat(66)}`], { final: 'C310331EUR15,00' }),
      ),
    ).toEqual(['Linha 6: o :86: tem mais de 65 caracteres.']);
    expect(
      erros(
        `:20:${'A'.repeat(62)}\r\n${CONTA}\r\n:60F:C310228EUR0,00\r\n:62F:C310331EUR0,00\r\n-\r\n`,
      ),
    ).toEqual(['Linha 1: mais de 65 caracteres.']);
  });

  it(':86: com até 6 linhas de 65 caracteres', () => {
    const descritivo = (n: number, largura = 65): string[] => [
      `:86:${'A'.repeat(65)}`,
      ...Array.from({ length: n - 1 }, () => 'B'.repeat(largura)),
    ];
    const com = (linhas: string[]): readonly string[] =>
      erros(mt940([':61:3103020302C5,00NMSC', ...linhas], { final: 'C310331EUR15,00' }));
    expect(com(descritivo(6))).toEqual([]);
    expect(com(descritivo(7))).toEqual([
      'Linha 12: o :86: tem mais de 6 linhas ou uma linha comprida.',
    ]);
    expect(com(descritivo(2, 66))).toEqual([
      'Linha 7: mais de 65 caracteres.',
      'Linha 7: o :86: tem mais de 6 linhas ou uma linha comprida.',
    ]);
  });

  it('linhas que não se reconhecem, ficheiro sem «-» no fim, saldos e conta em falta', () => {
    expect(erros(mt940(['QUALQUER COISA']))).toEqual(['Linha 5 não se reconhece.']);
    expect(erros(mt940([]).replace(/-\r\n$/, ''))).toEqual(['O ficheiro não termina com «-».']);
    expect(erros(mt940([]).replace(CONTA, ':25:'))).toEqual([
      'Falta a referência (:20:) ou o IBAN ou a conta (:25:).',
    ]);
    expect(erros(mt940([]).replace(/:62F:.*\r\n/, ''))).toEqual([
      'Falta o saldo inicial (:60F:) ou o final (:62F:).',
    ]);
    expect(erros(mt940([], { inicial: 'C310228EUR1,5' }))).toEqual([
      'Linha 4: o montante do saldo está mal formado.',
      'Falta o saldo inicial (:60F:) ou o final (:62F:).',
    ]);
  });

  it('uma soma fora do limite exato dos inteiros dá um erro, e não uma exceção', () => {
    const enorme = `${Math.floor(Number.MAX_SAFE_INTEGER / 100)},00`;
    expect(erros(mt940([`:61:3103020302C${enorme}NMSC`, `:61:3103020302C${enorme}NMSC`]))).toEqual([
      'A soma dos movimentos sai do limite exato dos inteiros.',
    ]);
  });

  it('texto vazio', () => {
    expect(validarMt940('')).toEqual({
      ok: false,
      erros: [
        'O ficheiro não termina com «-».',
        'Falta a referência (:20:) ou o IBAN ou a conta (:25:).',
        'Falta o saldo inicial (:60F:) ou o final (:62F:).',
      ],
      movimentos: 0,
    });
  });
});
