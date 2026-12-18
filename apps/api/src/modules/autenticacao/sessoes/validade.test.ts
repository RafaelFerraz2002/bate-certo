import { describe, expect, it } from 'vitest';
import { DURACAO_MAXIMA_MS, INATIVIDADE_MAXIMA_MS, sessaoValida } from './validade.ts';

const MINUTO = 60_000;
const CRIADA = new Date('2031-03-14T09:00:00.000Z');
const aos = (ms: number): Date => new Date(CRIADA.getTime() + ms);

describe('sessaoValida (ADR-004, secção 9: sessão expirada recusada)', () => {
  it('a sessão dura 8 horas e 30 minutos sem atividade ⚠️', () => {
    expect(DURACAO_MAXIMA_MS).toBe(8 * 60 * MINUTO);
    expect(INATIVIDADE_MAXIMA_MS).toBe(30 * MINUTO);
  });

  it('acabada de abrir, é válida', () => {
    expect(sessaoValida({ criadaEm: CRIADA, ultimaAtividade: CRIADA }, CRIADA)).toBe(true);
  });

  it('acaba no instante exato dos 30 minutos sem atividade', () => {
    const sessao = { criadaEm: CRIADA, ultimaAtividade: CRIADA };
    expect(sessaoValida(sessao, aos(30 * MINUTO - 1))).toBe(true);
    expect(sessaoValida(sessao, aos(30 * MINUTO))).toBe(false);
  });

  it('acaba no instante exato das 8 horas, mesmo com atividade', () => {
    const oitoHoras = 8 * 60 * MINUTO;
    const ativa = (agora: Date) => ({ criadaEm: CRIADA, ultimaAtividade: agora });
    expect(sessaoValida(ativa(aos(oitoHoras - 1)), aos(oitoHoras - 1))).toBe(true);
    expect(sessaoValida(ativa(aos(oitoHoras - MINUTO)), aos(oitoHoras))).toBe(false);
  });

  it('com o relógio para trás de antes da criação, é recusada (falha fechada)', () => {
    expect(sessaoValida({ criadaEm: CRIADA, ultimaAtividade: CRIADA }, aos(-1))).toBe(false);
  });

  it('com o relógio um pouco para trás da última atividade (depois da criação), continua válida', () => {
    const sessao = { criadaEm: CRIADA, ultimaAtividade: aos(10 * MINUTO) };
    expect(sessaoValida(sessao, aos(9 * MINUTO))).toBe(true);
  });

  it('uma data inválida nunca dá uma sessão válida', () => {
    const invalida = new Date(Number.NaN);
    expect(sessaoValida({ criadaEm: CRIADA, ultimaAtividade: CRIADA }, invalida)).toBe(false);
    expect(sessaoValida({ criadaEm: invalida, ultimaAtividade: CRIADA }, CRIADA)).toBe(false);
    expect(sessaoValida({ criadaEm: CRIADA, ultimaAtividade: invalida }, CRIADA)).toBe(false);
  });
});
