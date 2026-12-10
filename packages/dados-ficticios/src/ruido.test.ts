import { cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { criarAleatorio } from './aleatorio.ts';
import { data } from './datas.ts';
import type { ExtratoFicticio } from './extratos.ts';
import { gerarGabinetes } from './gabinetes.ts';
import { paginasDoExtrato, type PaginaFicticia } from './paginas.ts';
import { comRuidoOcr, type TipoRuido } from './ruido.ts';

const conta = gerarGabinetes(criarAleatorio(7))[0]!.empresas[0]!.contas[0]!;

const extrato: ExtratoFicticio = {
  conta,
  inicio: data(2026, 3, 1),
  fim: data(2026, 3, 31),
  saldoInicial: cents(100_050),
  saldoFinal: cents(100_050 - 1234 + 500_000),
  movimentos: [
    {
      dataLancamento: data(2026, 3, 2),
      dataValor: data(2026, 3, 2),
      valor: cents(-1234),
      descritivo: 'PAGAMENTO SERVICOS SB',
      tipo: 'pagamento-servicos',
      saldo: cents(98_816),
    },
    {
      dataLancamento: data(2026, 3, 5),
      dataValor: data(2026, 3, 6),
      valor: cents(500_000),
      descritivo: 'TRANSFERENCIA RECEBIDA',
      tipo: 'transferencia-recebida',
      saldo: cents(598_816),
    },
  ],
};

const paginas = paginasDoExtrato(criarAleatorio(1), extrato, { layout: 'coluna-com-sinal' });
const ehMontante = (t: string): boolean => /^-?\d{1,3}(\.\d{3})*,\d{2}$/.test(t);

const todas = (ps: readonly PaginaFicticia[]) => ps.flatMap((p) => p.palavras);

describe('comRuidoOcr', () => {
  it('com probabilidade 0 as páginas ficam iguais e não há alterações', () => {
    const r = comRuidoOcr(criarAleatorio(1), paginas, { probabilidade: 0 });
    expect(r.paginas).toEqual(paginas);
    expect(r.alteracoes).toEqual([]);
  });

  it('devolve páginas novas e não muda as originais', () => {
    const copia = JSON.parse(JSON.stringify(paginas)) as unknown;
    const r = comRuidoOcr(criarAleatorio(1), paginas, { probabilidade: 1 });
    expect(paginas).toEqual(copia);
    expect(r.paginas).not.toBe(paginas);
    expect(r.alteracoes.length).toBeGreaterThan(0);
  });

  it('menos-como-aspas: todos os montantes com «-» passam a «', () => {
    const r = comRuidoOcr(criarAleatorio(1), paginas, {
      probabilidade: 1,
      tipos: ['menos-como-aspas'],
    });
    const alvo = todas(paginas).filter((p) => /^-\d/.test(p.texto) && ehMontante(p.texto));
    expect(alvo.length).toBeGreaterThan(0);
    expect(r.alteracoes).toHaveLength(alvo.length);
    for (const a of r.alteracoes) {
      const antes = paginas[a.pagina]!.palavras[a.palavra]!;
      const depois = r.paginas[a.pagina]!.palavras[a.palavra]!;
      expect(a.original).toBe(antes.texto);
      expect(depois.texto).toBe(antes.texto.replace('-', '«'));
      expect(depois.caixa).toEqual(antes.caixa);
    }
  });

  it('separador-perdido: 12,34 passa a 1234, só nos montantes', () => {
    const r = comRuidoOcr(criarAleatorio(1), paginas, {
      probabilidade: 1,
      tipos: ['separador-perdido'],
    });
    const alvo = todas(paginas).filter((p) => ehMontante(p.texto));
    expect(r.alteracoes).toHaveLength(alvo.length);
    for (const a of r.alteracoes) {
      const depois = r.paginas[a.pagina]!.palavras[a.palavra]!.texto;
      expect(depois).toBe(a.original.replace(',', ''));
      expect(depois).not.toContain(',');
    }
  });

  it('algarismo-trocado: só um algarismo muda e o resto fica igual', () => {
    const r = comRuidoOcr(criarAleatorio(1), paginas, {
      probabilidade: 1,
      tipos: ['algarismo-trocado'],
    });
    expect(r.alteracoes).toHaveLength(todas(paginas).filter((p) => ehMontante(p.texto)).length);
    for (const a of r.alteracoes) {
      const depois = r.paginas[a.pagina]!.palavras[a.palavra]!.texto;
      expect(depois).toHaveLength(a.original.length);
      const diferentes = [...depois].filter((c, i) => c !== a.original[i]);
      expect(diferentes).toHaveLength(1);
      expect(diferentes[0]).toMatch(/\d/);
    }
  });

  it('caracter-trocado: um carácter trocável muda, e só em palavras que o têm', () => {
    const r = comRuidoOcr(criarAleatorio(1), paginas, {
      probabilidade: 1,
      tipos: ['caracter-trocado'],
    });
    expect(r.alteracoes.length).toBeGreaterThan(0);
    for (const a of r.alteracoes) {
      const depois = r.paginas[a.pagina]!.palavras[a.palavra]!.texto;
      expect(depois).not.toBe(a.original);
      expect(a.original).toMatch(/[O0l1S5B8]|rn|m/);
    }
    const intocadas = todas(r.paginas).filter((p, i) => p.texto === todas(paginas)[i]!.texto);
    expect(intocadas.length).toBeGreaterThan(0);
  });

  it('confianca-baixa: o texto fica igual e a confiança entre 0,3 e 0,6, em todas as palavras', () => {
    const r = comRuidoOcr(criarAleatorio(1), paginas, {
      probabilidade: 1,
      tipos: ['confianca-baixa'],
    });
    expect(r.alteracoes).toHaveLength(todas(paginas).length);
    for (const a of r.alteracoes) {
      const antes = paginas[a.pagina]!.palavras[a.palavra]!;
      const depois = r.paginas[a.pagina]!.palavras[a.palavra]!;
      expect(a.original).toBe(antes.texto);
      expect(depois.texto).toBe(antes.texto);
      expect(depois.confianca).toBeGreaterThanOrEqual(0.3);
      expect(depois.confianca).toBeLessThanOrEqual(0.6);
    }
  });

  it('as palavras fora da lista de alterações ficam exatamente iguais', () => {
    fc.assert(
      fc.property(fc.integer(), fc.double({ min: 0, max: 1, noNaN: true }), (semente, p) => {
        const r = comRuidoOcr(criarAleatorio(semente), paginas, { probabilidade: p });
        const mexidas = new Set(r.alteracoes.map((a) => `${a.pagina}/${a.palavra}`));
        expect(mexidas.size).toBe(r.alteracoes.length);
        r.paginas.forEach((pagina, i) => {
          expect(pagina.numero).toBe(paginas[i]!.numero);
          expect(pagina.palavras).toHaveLength(paginas[i]!.palavras.length);
          pagina.palavras.forEach((palavra, j) => {
            if (!mexidas.has(`${i}/${j}`)) expect(palavra).toEqual(paginas[i]!.palavras[j]);
            expect(palavra.caixa).toEqual(paginas[i]!.palavras[j]!.caixa);
          });
        });
      }),
    );
  });

  it('é determinista pela semente e tem os tipos todos por omissão', () => {
    const a = comRuidoOcr(criarAleatorio(9), paginas, { probabilidade: 0.5 });
    const b = comRuidoOcr(criarAleatorio(9), paginas, { probabilidade: 0.5 });
    expect(a).toEqual(b);
    const tipos = new Set<TipoRuido>();
    for (let s = 0; s < 20; s++) {
      for (const x of comRuidoOcr(criarAleatorio(s), paginas, { probabilidade: 0.5 }).alteracoes) {
        tipos.add(x.tipo);
      }
    }
    expect(tipos.size).toBe(5);
  });

  it('a probabilidade por omissão é baixa (0,05)', () => {
    const total = todas(paginas).length;
    let alteradas = 0;
    for (let s = 0; s < 40; s++) {
      alteradas += comRuidoOcr(criarAleatorio(s), paginas).alteracoes.length;
    }
    expect(alteradas / (40 * total)).toBeLessThan(0.15);
    expect(alteradas).toBeGreaterThan(0);
  });

  it('um tipo que não se aplica a nenhuma palavra não faz nada', () => {
    const sem = [
      {
        numero: 1,
        largura: 100,
        altura: 100,
        palavras: [{ texto: 'xyz', caixa: { x0: 1, y0: 1, x1: 5, y1: 5 }, confianca: 1 }],
      },
    ];
    for (const tipo of [
      'menos-como-aspas',
      'separador-perdido',
      'algarismo-trocado',
      'caracter-trocado',
    ] as const) {
      const r = comRuidoOcr(criarAleatorio(1), sem, { probabilidade: 1, tipos: [tipo] });
      expect(r.alteracoes).toEqual([]);
      expect(r.paginas).toEqual(sem);
    }
  });

  it('o resultado está congelado e recusa probabilidades fora de 0 a 1', () => {
    const r = comRuidoOcr(criarAleatorio(1), paginas, { probabilidade: 1 });
    expect(Object.isFrozen(r)).toBe(true);
    expect(Object.isFrozen(r.paginas)).toBe(true);
    expect(Object.isFrozen(r.paginas[0]!.palavras[0])).toBe(true);
    expect(Object.isFrozen(r.alteracoes)).toBe(true);
    expect(Object.isFrozen(r.alteracoes[0])).toBe(true);
    expect(() => comRuidoOcr(criarAleatorio(1), paginas, { probabilidade: 2 })).toThrow(RangeError);
  });
});
