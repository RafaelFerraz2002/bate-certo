import { cents, lerValor, type Cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { Palavra } from './linhas.ts';
import {
  LEITURA_MONTANTES,
  lerMontanteExtrato,
  numerosDaLinha,
  pareceNumero,
} from './montantes.ts';

// Valores inventados. A altura das palavras é 20: dois números juntam-se até 1,4 × 20 = 28 px.

describe('lerMontanteExtrato', () => {
  it.each([
    ['1.234,56', 123456, 0, 1],
    ['1 234,56', 123456, 0, 1],
    ['1,234.56', 123456, 0, 1],
    ['1234.56', 123456, 0, 1],
    ['0,05', 5, 0, 1],
    ['12,34-', 1234, -1, 1],
    ['-12,34', 1234, -1, 1],
    ['−12,34', 1234, -1, 1],
    ['«12,34', 1234, -1, 1],
    ['“12,34', 1234, -1, 1],
    ['~12,34', 1234, -1, 1],
    ['12,34 D', 1234, -1, 1],
    ['12,34D', 1234, -1, 1],
    ['12,34 C', 1234, 1, 1],
    ['+12,34', 1234, 1, 1],
    ['12,34+', 1234, 1, 1],
    ['(12,34)', 1234, 0, 1],
    ['12,34.', 1234, 0, 1],
    ['1.234,56;', 123456, 0, 1],
    ['1234 ,56', 123456, 0, 1],
    ['12/34', 1234, 0, 0.6],
    ['12:34', 1234, 0, 0.6],
    ['12;34', 1234, 0, 0.6],
    ['12,345', 1234, 0, 0.8],
    ['12,3456', 1234, 0, 0.8],
    ['12,3400', 1234, 0, 1],
    ['184634', 184634, 0, 0.4],
    ['1 846', 1846, 0, 0.4],
  ] as const)('%s → %i cêntimos, sinal %i, confiança %d', (texto, valor, sinal, confianca) => {
    expect(lerMontanteExtrato(texto)).toEqual({ valor, sinal, confianca });
  });

  it.each(['', 'abc', '12', '1234567890', ',56', 'Saldo'])('«%s» não é um montante', (texto) => {
    expect(lerMontanteExtrato(texto)).toBeNull();
  });

  it('em modo conta corrente, o D e o C invertem o sinal (D = devedor, positivo)', () => {
    const contaCorrente = { modo: 'contaCorrente' } as const;
    expect(lerMontanteExtrato('12,34 D', contaCorrente)?.sinal).toBe(1);
    expect(lerMontanteExtrato('12,34 C', contaCorrente)?.sinal).toBe(-1);
    expect(lerMontanteExtrato('-12,34', contaCorrente)?.sinal).toBe(-1);
    expect(lerMontanteExtrato('12,34 D', { modo: 'banco' })?.sinal).toBe(-1);
  });

  it('um valor fora dos inteiros exatos não se lê', () => {
    expect(lerMontanteExtrato('99999999999999999,99')).toBeNull();
    // Sem separador decimal, em grupos de milhares com espaços (por exemplo, uma referência).
    expect(lerMontanteExtrato('123 456 789 012 345 678')).toBeNull();
  });

  it('⚠️ «1.234» lê-se diferente do lerValor (GL-10): o 4 é lixo do OCR nos decimais', () => {
    // O lerValor lê o que uma pessoa escreve: o ponto com 3 algarismos é de milhares.
    expect(lerValor('1.234')).toEqual({ ok: true, valor: 123400 });
    // O leitor de extratos, como a app Gabinete: 3 algarismos depois do separador são 2 decimais
    // mais lixo do OCR, por isso lê 1,23 € com confiança 0,8.
    expect(lerMontanteExtrato('1.234')).toEqual({ valor: 123, sinal: 0, confianca: 0.8 });
  });

  it('fast-check: qualquer Cents ≥ 0, escrito como um banco o escreve, volta ao mesmo valor', () => {
    const formatos = fc.constantFrom(
      'pt',
      'espacos',
      'ingles',
      'virgula',
      'ponto',
      'sufixoC',
      'sufixoD',
      'menos',
    );
    fc.assert(
      fc.property(fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }), formatos, (n, formato) => {
        const x = cents(n);
        expect(lerMontanteExtrato(formatarComoBanco(x, formato))?.valor).toBe(x);
      }),
    );
  });
});

/** Um valor como os bancos o escrevem, só com texto (sem números com casas decimais). */
function formatarComoBanco(valor: Cents, formato: string): string {
  const algarismos = String(valor).padStart(3, '0');
  const inteiros = algarismos.slice(0, -2);
  const decimais = algarismos.slice(-2);
  const milhares = (separador: string): string => inteiros.replace(/\B(?=(\d{3})+$)/g, separador);
  switch (formato) {
    case 'pt':
      return `${milhares('.')},${decimais}`;
    case 'espacos':
      return `${milhares(' ')},${decimais}`;
    case 'ingles':
      return `${milhares(',')}.${decimais}`;
    case 'virgula':
      return `${inteiros},${decimais}`;
    case 'ponto':
      return `${inteiros}.${decimais}`;
    case 'sufixoC':
      return `${milhares('.')},${decimais} C`;
    case 'sufixoD':
      return `${milhares('.')},${decimais} D`;
    default:
      return `-${milhares('.')},${decimais}`;
  }
}

describe('pareceNumero', () => {
  it.each(['12,34', '1', '«12,34', '(12', '12,34 D'.replace(' ', ''), '1.234,56EUR'])(
    '«%s» parece um número',
    (texto) => {
      expect(pareceNumero(texto)).toBe(true);
    },
  );

  it.each(['Saldo', 'EUR', '-', '12,34EUROS', 'A12'])('«%s» não parece um número', (texto) => {
    expect(pareceNumero(texto)).toBe(false);
  });
});

const p = (texto: string, x0: number, x1: number, confianca = 100): Palavra => ({
  texto,
  caixa: { x0, y0: 180, x1, y1: 200 },
  confianca,
});

const valores = (palavras: Palavra[], xMinimo = 0): number[] =>
  numerosDaLinha(palavras, xMinimo).map((n) => n.valor);

describe('numerosDaLinha', () => {
  it('junta «1 234» e «,56» num só número', () => {
    const [numero, ...resto] = numerosDaLinha(
      [p('1', 500, 510), p('234', 520, 550), p(',56', 550, 580, 90)],
      0,
    );
    expect(resto).toEqual([]);
    expect(numero).toEqual({
      valor: 123456,
      sinal: 0,
      confianca: 1,
      x0: 500,
      x1: 580,
      texto: '1 234,56',
      qualidade: 0.9,
      traco: false,
    });
  });

  it('«300» «00» → 300,00 (o OCR perdeu o ponto decimal)', () => {
    expect(numerosDaLinha([p('300', 500, 530), p('00', 535, 555)], 0)).toMatchObject([
      { valor: 30000, texto: '300.00', x0: 500, x1: 555 },
    ]);
  });

  it('um traço sozinho é o zero de uma coluna vazia', () => {
    expect(numerosDaLinha([p('—', 700, 710), p('12,34', 800, 850)], 0)).toEqual([
      {
        valor: 0,
        sinal: 0,
        confianca: 0.9,
        x0: 700,
        x1: 710,
        texto: '-',
        qualidade: 1,
        traco: true,
      },
      expect.objectContaining({ valor: 1234, traco: false }),
    ]);
  });

  it('tolerância distanciaNoGrupo: a mais de 1,4 × altura, os pedaços ficam separados', () => {
    expect(valores([p('1', 500, 510), p('234,56', 537, 597)])).toEqual([123456]);
    // A 29 px, o «1» fica sozinho e não é um montante.
    expect(valores([p('1', 500, 510), p('234,56', 539, 599)])).toEqual([23456]);
  });

  it('dois montantes seguidos dão dois números, pela ordem do x', () => {
    expect(valores([p('56,78', 600, 650), p('12,34', 500, 550)])).toEqual([1234, 5678]);
  });

  it('uma palavra que não é número parte o grupo', () => {
    expect(valores([p('1', 500, 510), p('EUR', 512, 540), p('234,56', 542, 602)])).toEqual([23456]);
  });

  it('ignora as palavras que acabam antes do xMinimo', () => {
    expect(valores([p('03,04', 100, 150), p('12,34', 800, 850)], 150)).toEqual([1234]);
  });

  it('o fim do número não conta com o sufixo nem com o lixo dos decimais', () => {
    const [comSufixo] = numerosDaLinha([p('12,34D', 500, 560)], 0);
    expect(comSufixo).toMatchObject({ valor: 1234, sinal: -1, x1: 550 });
    const [comLixo] = numerosDaLinha([p('12,3456', 500, 570)], 0);
    expect(comLixo).toMatchObject({ valor: 1234, confianca: 0.8, x1: 550 });
  });

  it('o fim de um número com separador de milhares é o do último algarismo (erro da app; #128)', () => {
    // Em «1.234,56» (8 caracteres, 10 px cada), a app contava o algarismo depois de «1.23» como lixo
    // dos decimais no cálculo do fim, e o fim ficava em 570. A geometria das colunas (#78) usa este fim.
    const [numero] = numerosDaLinha([p('1.234,56', 500, 580)], 0);
    expect(numero).toMatchObject({ valor: 123456, confianca: 1, x1: 580 });
    // O fim conta com o lixo pela mesma leitura que dá os cêntimos: «1.234» é 1,23 € e o 4 é lixo.
    const [comLixo] = numerosDaLinha([p('1.234', 500, 550)], 0);
    expect(comLixo).toMatchObject({ valor: 123, confianca: 0.8, x1: 540 });
    const [zerosNoFim] = numerosDaLinha([p('12,3400', 500, 570)], 0);
    expect(zerosNoFim).toMatchObject({ valor: 1234, confianca: 1, x1: 550 });
  });

  it('«300» «00D» guarda o D ao juntar os decimais (erro da app; #128)', () => {
    expect(numerosDaLinha([p('300', 500, 530), p('00D', 535, 565)], 0)).toMatchObject([
      { valor: 30000, sinal: -1, texto: '300.00D', x0: 500, x1: 555 },
    ]);
  });

  it('junta os decimais à parte a uma parte inteira de mais de 3 algarismos (erro da app; #128)', () => {
    // A app só os juntava a 1 a 3 algarismos: «1234» lia-se sozinho, 12,34 €, e «,56» perdia-se.
    expect(numerosDaLinha([p('1234', 500, 540), p(',56', 540, 570)], 0)).toMatchObject([
      { valor: 123456, confianca: 1, texto: '1234,56', x0: 500, x1: 570 },
    ]);
  });

  it('quando a junção com os pedaços da esquerda não se lê, o montante da direita lê-se sozinho (erro da app; #128)', () => {
    // A app juntava «1234» a «567,89» («1234 567,89» não é um número) e perdia os dois. Agora o
    // montante lê-se, e o «1234» lê-se como se estivesse sozinho (sem separador decimal, 0,4).
    expect(numerosDaLinha([p('1234', 500, 540), p('567,89', 550, 610)], 0)).toMatchObject([
      { valor: 1234, confianca: 0.4, texto: '1234', x0: 500, x1: 540 },
      { valor: 56789, confianca: 1, texto: '567,89', x0: 550, x1: 610 },
    ]);
    // Se nem os decimais à parte se juntam num número («1234» «,56789»), cada pedaço tenta ler-se
    // sozinho: «1234» lê-se, e «,56789», que não é um número, não.
    expect(numerosDaLinha([p('1234', 500, 540), p(',56789', 540, 600)], 0)).toMatchObject([
      { valor: 1234, confianca: 0.4, texto: '1234', x0: 500, x1: 540 },
    ]);
  });

  it('o modo conta corrente chega à leitura de cada número', () => {
    const [numero] = numerosDaLinha([p('12,34', 500, 550), p('D', 555, 565)], 0, {
      modo: 'contaCorrente',
    });
    expect(numero?.sinal).toBe(0);
    const [colado] = numerosDaLinha([p('12,34D', 500, 560)], 0, { modo: 'contaCorrente' });
    expect(colado?.sinal).toBe(1);
  });

  it('tolerância alturaMinimaDaPalavra: palavras baixas contam com 8 de altura', () => {
    const baixa = (texto: string, x0: number, x1: number): Palavra => ({
      texto,
      caixa: { x0, y0: 196, x1, y1: 200 },
      confianca: 100,
    });
    // 1,4 × 8 = 11,2 px.
    expect(valores([baixa('1', 500, 510), baixa('234,56', 521, 581)])).toEqual([123456]);
    expect(valores([baixa('1', 500, 510), baixa('234,56', 522, 582)])).toEqual([23456]);
  });
});

describe('LEITURA_MONTANTES', () => {
  it('⚠️ guarda as confianças e as tolerâncias da app Gabinete, num objeto congelado', () => {
    expect(Object.isFrozen(LEITURA_MONTANTES)).toBe(true);
    expect(LEITURA_MONTANTES).toEqual({
      confiancaComDecimais: 1,
      confiancaSeparadorDuvidoso: 0.6,
      confiancaLixoNosDecimais: 0.8,
      confiancaSemSeparador: 0.4,
      confiancaTraco: 0.9,
      algarismosSemSeparador: { minimo: 3, maximo: 9 },
      distanciaNoGrupo: 1.4,
      alturaMinimaDaPalavra: 8,
    });
  });
});
