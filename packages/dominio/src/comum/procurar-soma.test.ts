import { cents, type Cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  LIMITES_SOMA_POR_OMISSAO,
  procurarSoma,
  type LimitesSoma,
  type ResultadoSoma,
} from './index.ts';

// R6, nível 3 (vários para um): que conjunto de valores soma exatamente o alvo (#67).
// Valores inventados.

interface Item {
  readonly valor: Cents;
  readonly posicao: number;
}

function itens(...valores: number[]): Item[] {
  return valores.map((valor, posicao) => ({ valor: cents(valor), posicao }));
}

const repetir = (vezes: number, valor: number): number[] => Array<number>(vezes).fill(valor);

function campo(nome: keyof Item) {
  return (resultado: ResultadoSoma<Item>): number[] | ResultadoSoma<Item> =>
    'itens' in resultado ? resultado.itens.map((item) => item[nome]) : resultado;
}
const valores = campo('valor');
const posicoes = campo('posicao');

describe('procurarSoma (R6, nível 3)', () => {
  it('R6: encontra dois itens que somam o alvo', () => {
    expect(valores(procurarSoma(cents(1000), itens(300, 700)))).toEqual([300, 700]);
  });

  it('R6: devolve a primeira solução pela ordem do pool, como a app', () => {
    // 100 + 200 + 300 aparece antes de 200 + 400 na procura em profundidade.
    expect(posicoes(procurarSoma(cents(600), itens(100, 200, 300, 400, 200)))).toEqual([0, 1, 2]);
  });

  it("R6: com preferir: 'menor', devolve a solução com menos itens", () => {
    const resultado = procurarSoma(cents(600), itens(100, 200, 300, 400, 200), {
      preferir: 'menor',
    });
    expect(posicoes(resultado)).toEqual([1, 3]);
  });

  it("R6: com preferir: 'menor', entre as mais pequenas fica a primeira pela ordem do pool", () => {
    const resultado = procurarSoma(cents(500), itens(100, 100, 100, 100, 100, 200, 300, 400, 100), {
      preferir: 'menor',
    });
    expect(posicoes(resultado)).toEqual([0, 7]);
  });

  it("R6: com preferir: 'menor', outra solução do mesmo tamanho não substitui a primeira (/simplify)", () => {
    const resultado = procurarSoma(cents(600), itens(100, 150, 350, 350), { preferir: 'menor' });
    expect(posicoes(resultado)).toEqual([0, 1, 2]);
  });

  it('R6: um item sozinho igual ao alvo não é solução (são precisos 2 ou mais)', () => {
    expect(procurarSoma(cents(500), itens(500, 1))).toEqual({ semSolucao: true });
  });

  it('R6: devolve os próprios itens, mesmo com valores repetidos', () => {
    const lista = itens(100, 100);
    const resultado = procurarSoma(cents(200), lista);
    expect('itens' in resultado && resultado.itens).toEqual(lista);
    expect('itens' in resultado && resultado.itens[0]).toBe(lista[0]);
    expect('itens' in resultado && resultado.itens[1]).toBe(lista[1]);
  });

  it('R6: valores negativos (dinheiro que sai)', () => {
    expect(valores(procurarSoma(cents(-600), itens(-100, -200, -300)))).toEqual([-100, -200, -300]);
  });

  it('R6: cêntimos', () => {
    expect(valores(procurarSoma(cents(1), itens(2, -1, 3, -2)))).toEqual([2, -1]);
  });

  it('R6: alvo com sinal contrário ao de todos os itens não tem solução', () => {
    expect(procurarSoma(cents(-300), itens(100, 200))).toEqual({ semSolucao: true });
    expect(procurarSoma(cents(300), itens(-100, -200))).toEqual({ semSolucao: true });
  });

  it('R6: um pool sem solução possível dá semSolucao logo, sem gastar os passos (/code-review)', () => {
    // O corte segue o sinal dos itens: somas de valores positivos nunca chegam a um alvo ≤ 0.
    const limites = { maxPool: 22, maxPassos: 100 };
    expect(procurarSoma(cents(-300), itens(...repetir(22, 100)), limites)).toEqual({
      semSolucao: true,
    });
    expect(procurarSoma(cents(0), itens(...repetir(22, 100)), limites)).toEqual({
      semSolucao: true,
    });
    expect(procurarSoma(cents(300), itens(...repetir(22, -100)), limites)).toEqual({
      semSolucao: true,
    });
  });

  it('R6: alvo zero com itens a zero', () => {
    expect(valores(procurarSoma(cents(0), itens(100, 0, 0)))).toEqual([0, 0]);
    expect(valores(procurarSoma(cents(-5), itens(0, -5, 0)))).toEqual([0, -5]);
  });

  it('R6: alvo zero com um valor e o seu estorno', () => {
    expect(valores(procurarSoma(cents(0), itens(500, -500)))).toEqual([500, -500]);
  });

  it('R6: sem itens, ou com um só, não há solução', () => {
    expect(procurarSoma(cents(0), [])).toEqual({ semSolucao: true });
    expect(procurarSoma(cents(100), itens(100))).toEqual({ semSolucao: true });
  });

  describe('sinais misturados (o erro da app que não se porta)', () => {
    it('R6: encontra a solução que a app perdia por cortar como se todos tivessem o mesmo sinal', () => {
      // A app cortava o 800 por passar do alvo de 500 e já não chegava a 800 − 300.
      expect(valores(procurarSoma(cents(500), itens(800, -300)))).toEqual([800, -300]);
    });

    it('R6: também com o alvo negativo', () => {
      expect(valores(procurarSoma(cents(-200), itens(-700, 100, 400)))).toEqual([-700, 100, 400]);
    });
  });

  describe('limites', () => {
    it('R6: maxItens conta os itens da solução (inclusive)', () => {
      expect(procurarSoma(cents(600), itens(100, 200, 300), { maxItens: 2 })).toEqual({
        semSolucao: true,
      });
      expect(valores(procurarSoma(cents(600), itens(100, 200, 300), { maxItens: 3 }))).toEqual([
        100, 200, 300,
      ]);
    });

    it('R6: maxPool usa só os primeiros itens', () => {
      expect(procurarSoma(cents(400), itens(100, 200, 300), { maxPool: 2 })).toEqual({
        semSolucao: true,
      });
      expect(valores(procurarSoma(cents(400), itens(100, 200, 300), { maxPool: 3 }))).toEqual([
        100, 300,
      ]);
    });

    it('R6: um limite baixo de passos dá limiteAtingido, e não semSolucao', () => {
      // 20 itens de 100 para um alvo de 150: a procura completa visita 21 nós (a raiz e um por item).
      const vinte = itens(...repetir(20, 100));
      expect(procurarSoma(cents(150), vinte, { maxPassos: 21 })).toEqual({ semSolucao: true });
      expect(procurarSoma(cents(150), vinte, { maxPassos: 20 })).toEqual({ limiteAtingido: true });
    });

    it("R6: com preferir: 'menor', uma procura cortada pelo limite dá limiteAtingido", () => {
      // Há uma solução de 3 itens logo no início, mas a de 2 (100 + 500) fica para lá do limite.
      const lista = itens(100, 200, 300, 400, 500);
      expect(posicoes(procurarSoma(cents(600), lista, { preferir: 'menor' }))).toEqual([0, 4]);
      expect(procurarSoma(cents(600), lista, { preferir: 'menor', maxPassos: 5 })).toEqual({
        limiteAtingido: true,
      });
      expect(posicoes(procurarSoma(cents(600), lista, { maxPassos: 5 }))).toEqual([0, 1, 2]);
    });

    it("R6: com preferir: 'menor', os ramos já sem hipótese não gastam passos (/code-review)", () => {
      // Pool de 22: 100 + 200 + 300 aparece ao 4.º passo e depois só se visitam os pares, sem os
      // 19 irmãos de 3 itens já sem hipótese: 1 + 22 + C(22, 2) + 1 = 255.
      const lista = itens(100, 200, 300, ...repetir(20, 1));
      expect(
        posicoes(procurarSoma(cents(600), lista, { preferir: 'menor', maxPassos: 255 })),
      ).toEqual([0, 1, 2]);
      expect(procurarSoma(cents(600), lista, { preferir: 'menor', maxPassos: 254 })).toEqual({
        limiteAtingido: true,
      });
    });

    it('R6: um limite passado como undefined fica com o valor por omissão (/code-review)', () => {
      const lista = itens(100, 200, 300, 400, 200);
      expect(posicoes(procurarSoma(cents(600), lista, { preferir: undefined }))).toEqual([0, 1, 2]);
      expect(posicoes(procurarSoma(cents(600), lista, { maxPassos: undefined }))).toEqual([
        0, 1, 2,
      ]);
    });

    it('R6: os limites por omissão são os da app, provisórios (⚠️), numa constante congelada', () => {
      expect(LIMITES_SOMA_POR_OMISSAO).toEqual({
        maxItens: 8,
        maxPool: 22,
        maxPassos: 60_000,
        preferir: 'primeira',
      });
      expect(Object.isFrozen(LIMITES_SOMA_POR_OMISSAO)).toBe(true);
    });

    it('R6: por omissão, até 8 itens', () => {
      expect(valores(procurarSoma(cents(800), itens(...repetir(8, 100))))).toEqual(repetir(8, 100));
      expect(procurarSoma(cents(900), itens(...repetir(9, 100)))).toEqual({
        semSolucao: true,
      });
    });

    it('R6: por omissão, um pool de 22', () => {
      const lista = itens(...repetir(22, 1000), 1, 2);
      expect(procurarSoma(cents(3), lista)).toEqual({ semSolucao: true });
      expect(valores(procurarSoma(cents(3), lista, { maxPool: 24 }))).toEqual([1, 2]);
    });

    it.each<[string, Partial<LimitesSoma>]>([
      ['maxItens negativo', { maxItens: -1 }],
      ['maxPool com casas decimais', { maxPool: 1.5 }],
      ['maxPassos que não é um número', { maxPassos: Number.NaN }],
      ['preferir desconhecido', { preferir: 'maior' as LimitesSoma['preferir'] }],
    ])('recusa limites inválidos: %s', (_nome, limites) => {
      expect(() => procurarSoma(cents(100), itens(50, 50), limites)).toThrow(RangeError);
    });

    it('recusa um pool cuja soma sai do limite exato dos inteiros', () => {
      const lista = itens(Number.MAX_SAFE_INTEGER, 1);
      expect(() => procurarSoma(cents(1), lista)).toThrow(RangeError);
    });
  });
});

// Oráculo por força bruta: todas as soluções do pool, cada uma pelas posições, por ordem
// lexicográfica (a ordem em que a procura em profundidade as encontra).
function solucoes(alvo: number, valoresPool: readonly number[], maxItens: number): number[][] {
  const todas: number[][] = [];
  for (let mascara = 0; mascara < 2 ** valoresPool.length; mascara += 1) {
    const escolha = valoresPool.flatMap((_valor, posicao) =>
      mascara & (1 << posicao) ? [posicao] : [],
    );
    const soma = escolha.reduce((total, posicao) => total + (valoresPool[posicao] ?? 0), 0);
    if (soma === alvo && escolha.length >= 2 && escolha.length <= maxItens) todas.push(escolha);
  }
  return todas.sort((a, b) => {
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
      const diferenca = (a[i] ?? 0) - (b[i] ?? 0);
      if (diferenca !== 0) return diferenca;
    }
    return a.length - b.length;
  });
}

const caso = fc
  .record({
    pool: fc.array(fc.record({ valor: fc.integer({ min: -12, max: 12 }), noAlvo: fc.boolean() }), {
      maxLength: 10,
    }),
    alvoLivre: fc.option(fc.integer({ min: -40, max: 40 })),
    maxItens: fc.integer({ min: 0, max: 7 }),
    maxPool: fc.integer({ min: 0, max: 10 }),
    maxPassos: fc.integer({ min: 1, max: 3000 }),
    preferir: fc.constantFrom<'primeira' | 'menor'>('primeira', 'menor'),
  })
  .map(({ pool, alvoLivre, ...limites }) => ({
    alvo: alvoLivre ?? pool.reduce((soma, { valor, noAlvo }) => (noAlvo ? soma + valor : soma), 0),
    lista: itens(...pool.map(({ valor }) => valor)),
    limites,
  }));

describe('procurarSoma: invariantes (R6, fast-check)', () => {
  it('R6: qualquer solução soma o alvo, tem 2 a maxItens itens distintos e vem só do pool', () => {
    fc.assert(
      fc.property(caso, ({ alvo, lista, limites }) => {
        const resultado = procurarSoma(cents(alvo), lista, limites);
        if (!('itens' in resultado)) return;
        const escolhidos = resultado.itens;
        expect(escolhidos.reduce((soma, item) => soma + item.valor, 0)).toBe(alvo);
        expect(escolhidos.length).toBeGreaterThanOrEqual(2);
        expect(escolhidos.length).toBeLessThanOrEqual(limites.maxItens);
        expect(new Set(escolhidos).size).toBe(escolhidos.length);
        for (const item of escolhidos) {
          expect(lista.indexOf(item)).toBeGreaterThanOrEqual(0);
          expect(lista.indexOf(item)).toBeLessThan(limites.maxPool);
        }
      }),
    );
  });

  it("R6: semSolucao só quando não há solução; a 'primeira' e a 'menor' batem com a força bruta", () => {
    fc.assert(
      fc.property(caso, ({ alvo, lista, limites }) => {
        const resultado = procurarSoma(cents(alvo), lista, limites);
        if ('limiteAtingido' in resultado) return;
        const pool = lista.slice(0, limites.maxPool).map((item) => item.valor);
        const todas = solucoes(alvo, pool, limites.maxItens);
        if ('semSolucao' in resultado) {
          expect(todas).toEqual([]);
          return;
        }
        const menorTamanho = Math.min(...todas.map((solucao) => solucao.length));
        const esperada =
          limites.preferir === 'primeira'
            ? todas[0]
            : todas.find((solucao) => solucao.length === menorTamanho);
        expect(posicoes(resultado)).toEqual(esperada);
      }),
      { numRuns: 3000 },
    );
  });

  it('R6: com passos que chegam, a procura nunca para no limite', () => {
    fc.assert(
      fc.property(caso, ({ alvo, lista, limites }) => {
        const resultado = procurarSoma(cents(alvo), lista, { ...limites, maxPassos: 2 ** 11 });
        expect(resultado).not.toHaveProperty('limiteAtingido');
      }),
    );
  });
});
