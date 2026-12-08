import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  afinidade,
  normalizarTexto,
  numerosDoDescritivo,
  palavrasDoDescritivo,
  PALAVRAS_DE_PARAGEM,
  PESOS_AFINIDADE,
  termosDoDescritivo,
} from './index.ts';

// R6 (nível provável): o desempate usa as palavras e os números comuns no descritivo. Regras
// provisórias ⚠️, como na app Gabinete 1.10.30 (#66). Todos os descritivos são inventados.

const ordenado = (termos: ReadonlySet<string>) => [...termos].sort();

describe('normalizarTexto', () => {
  it.each([
    ['Transferência', 'TRANSFERENCIA'],
    ['Açores Água Março', 'ACORES AGUA MARCO'],
    ['já está', 'JA ESTA'],
    ['V/Fatura nº 0788', 'V/FATURA Nº 0788'],
    ['', ''],
  ])('«%s» → «%s» (sem acentos, em maiúsculas)', (texto, esperado) => {
    expect(normalizarTexto(texto)).toBe(esperado);
  });
});

describe('palavrasDoDescritivo (R6)', () => {
  it.each([
    ['Renda armazém 0788', ['ARMAZEM', 'RENDA']],
    ['Loja da Rua', ['LOJA']], // RUA tem 3 letras; DA é de paragem
    ['Eletricidade Março', ['ELETRICIDADE', 'MARCO']],
    ['Transferência pagamento renda', ['RENDA']],
    ['TRANSF Data Valor Para Unipessoal Lda SA', []],
    ['Pagamentos', ['PAGAMENTOS']], // só a palavra exata é de paragem
    ['Lote FT2025A 12AB A1 12A', ['12AB', 'FT2025A', 'LOTE']], // com letras é palavra
    ['', []],
  ])('«%s» → %j', (descritivo, esperado) => {
    expect(ordenado(palavrasDoDescritivo(descritivo))).toEqual(esperado);
  });
});

describe('numerosDoDescritivo (R6)', () => {
  it.each([
    ['V/Fatura nº 0788', ['788']],
    ['Recibo 12 345 0012 007', ['12', '345', '7']], // 12 tem 2 algarismos; 0012 tem 4
    ['Renda 2024/31', ['2024']],
    ['FT2025A', []], // com letras não é número
    ['', []],
  ])('«%s» → %j', (descritivo, esperado) => {
    expect(ordenado(numerosDoDescritivo(descritivo))).toEqual(esperado);
  });

  it('⚠️ como a app: um número só de zeros (000) fica vazio', () => {
    expect([...numerosDoDescritivo('Ref 000')]).toEqual(['']);
  });
});

describe('termosDoDescritivo (R6)', () => {
  it('junta as palavras e os números', () => {
    expect(ordenado(termosDoDescritivo('TRF Renda armazém 0788'))).toEqual([
      '788',
      'ARMAZEM',
      'RENDA',
    ]);
  });
});

describe('afinidade (R6)', () => {
  const de = (a: string, b: string) => afinidade(termosDoDescritivo(a), termosDoDescritivo(b));

  it.each([
    ['TRF Renda armazém 0788', 'Renda armazem fatura 788', 4], // 2 palavras + 1 número
    ['Recibo 00345', 'Recibo 345', 3], // os zeros à esquerda não contam
    ['Renda armazém', 'Seguro viatura', 0],
    ['Transferência de 2025', 'Pagamento de 2025', 2], // só o número; o resto é de paragem
    ['Loja da Rua', 'Loja da Rua', 1], // DA e RUA não contam
    ['Lote 12AB', 'Caixa 12AB', 2], // ⚠️ como a app: o termo que começa por algarismo vale 2
    ['Ref 000', 'Mov 0000', 1], // ⚠️ como a app: o número vazio (só zeros) vale 1
  ])('«%s» × «%s» → %i', (a, b, esperado) => {
    expect(de(a, b)).toBe(esperado);
  });

  it('cada número em comum vale 2 e cada palavra vale 1', () => {
    expect(PESOS_AFINIDADE).toEqual({ numero: 2, palavra: 1 });
  });

  const fragmento = fc.constantFrom(
    'Renda',
    'armazém',
    'ARMAZEM',
    '0788',
    '788',
    '000',
    '12AB',
    'TRF',
    'de',
    'Pagamento',
    'nº',
    'Água',
    ' ',
    '/',
    '-',
  );
  const descritivo = fc.oneof(fc.string(), fc.string({ unit: fragmento, maxLength: 12 }));

  it('é simétrica e nunca negativa', () => {
    fc.assert(
      fc.property(descritivo, descritivo, (a, b) => {
        const [ta, tb] = [termosDoDescritivo(a), termosDoDescritivo(b)];
        expect(afinidade(ta, tb)).toBe(afinidade(tb, ta));
        expect(afinidade(ta, tb)).toBeGreaterThanOrEqual(0);
      }),
    );
  });

  it('um descritivo consigo próprio tem a afinidade máxima dos seus termos', () => {
    fc.assert(
      fc.property(descritivo, descritivo, (a, b) => {
        const [ta, tb] = [termosDoDescritivo(a), termosDoDescritivo(b)];
        const maxima = [...ta].reduce(
          (soma, termo) =>
            soma + (/^\d/.test(termo) ? PESOS_AFINIDADE.numero : PESOS_AFINIDADE.palavra),
          0,
        );
        expect(afinidade(ta, ta)).toBe(maxima);
        expect(afinidade(ta, tb)).toBeLessThanOrEqual(maxima);
      }),
    );
  });
});

describe('constantes congeladas', () => {
  it('a lista de paragem é a da app, congelada', () => {
    expect(PALAVRAS_DE_PARAGEM).toEqual([
      'DE',
      'DA',
      'DO',
      'DOS',
      'DAS',
      'E',
      'A',
      'O',
      'EM',
      'PARA',
      'POR',
      'COM',
      'N',
      'NR',
      'NO',
      'TRF',
      'TRANSF',
      'TRANSFERENCIA',
      'PAGAMENTO',
      'PAG',
      'MOV',
      'REF',
      'DATA',
      'VALOR',
      'LDA',
      'SA',
      'UNIPESSOAL',
    ]);
    expect(Object.isFrozen(PALAVRAS_DE_PARAGEM)).toBe(true);
  });

  it('os pesos estão congelados', () => {
    expect(Object.isFrozen(PESOS_AFINIDADE)).toBe(true);
  });
});
