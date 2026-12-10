// Formatação e geometria das páginas de extrato sintéticas (#63): montantes à portuguesa feitos só
// com inteiros e texto (sem toFixed), datas e as colunas de cada layout.

import type { DataFicticia } from './datas.ts';
import type { Caixa, LayoutExtrato, PalavraFicticia } from './paginas.ts';

/** A altura das páginas, em píxeis (uma A4 a 200 ppp). */
export const ALTURA_PAGINA = 2339;

/** A largura de cada carácter e o espaço entre palavras: a largura de uma palavra é proporcional. */
export const LARGURA_CARACTER = 14;
export const ALTURA_LINHA = 30;
export const PASSO_LINHA = 40;

/** A margem esquerda e as colunas (x fixos): as de texto à esquerda, as de montantes pela direita. */
export const MARGEM = 80;
export const COLUNAS = Object.freeze({
  dataMovimento: 80,
  dataValor: 260,
  descritivo: 440,
  debito: 1150,
  credito: 1350,
  montante: 1250,
  saldo: 1580,
});

/** Quantos carácteres cabem no descritivo sem tocar nos montantes. */
export const MAXIMO_DESCRITIVO = 36;

export interface Disposicao {
  readonly duasColunas: boolean;
  readonly datasCurtas: boolean;
}

export function disposicaoDe(layout: LayoutExtrato): Disposicao {
  return {
    duasColunas: layout === 'debito-credito' || layout === 'datas-curtas',
    datasCurtas: layout === 'datas-curtas',
  };
}

/** 123456 → «1.234,56»; o sinal só aparece se `valor` for negativo. */
export function formatarMontante(valor: number): string {
  const algarismos = Math.abs(valor).toString().padStart(3, '0');
  const inteiros = algarismos.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, '.');
  return `${valor < 0 ? '-' : ''}${inteiros},${algarismos.slice(-2)}`;
}

const doisAlgarismos = (n: number): string => n.toString().padStart(2, '0');

export function formatarData(dia: DataFicticia, curta: boolean): string {
  const diaMes = `${doisAlgarismos(dia.dia)}-${doisAlgarismos(dia.mes)}`;
  return curta ? diaMes : `${diaMes}-${dia.ano.toString().padStart(4, '0')}`;
}

/** Um bloco de texto num sítio: começa em `x` (à esquerda) ou acaba em `x` (à direita). */
export interface Bloco {
  readonly texto: string;
  readonly x: number;
  readonly alinhar: 'esquerda' | 'direita';
}

export const esquerda = (texto: string, x: number): Bloco => ({ texto, x, alinhar: 'esquerda' });
export const direita = (texto: string, x: number): Bloco => ({ texto, x, alinhar: 'direita' });

/** Parte o bloco nas palavras, cada uma com a sua caixa (largura proporcional ao texto). */
export function palavrasDoBloco(
  bloco: Bloco,
  y: number,
  confianca: () => number,
): PalavraFicticia[] {
  const largura = bloco.texto.length * LARGURA_CARACTER;
  const inicio = bloco.alinhar === 'esquerda' ? bloco.x : bloco.x - largura;
  // Só as sequências sem espaços são palavras; os espaços a mais contam na posição da seguinte.
  return [...bloco.texto.matchAll(/\S+/g)].map(({ 0: texto, index }) => {
    const x0 = inicio + index * LARGURA_CARACTER;
    const caixa: Caixa = Object.freeze({
      x0,
      y0: y,
      x1: x0 + texto.length * LARGURA_CARACTER,
      y1: y + ALTURA_LINHA,
    });
    return Object.freeze({ texto, caixa, confianca: confianca() });
  });
}
