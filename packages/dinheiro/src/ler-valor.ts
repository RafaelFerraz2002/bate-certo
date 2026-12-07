// Portado da app Gabinete 1.10.30: app/parser.js (parseNum). Mudanças: regras de separadores do
// GL-10 (1.234 = 1 234,00 €, a app lia 12,34 €); só valores escritos por pessoas — os formatos dos
// bancos e o lixo do OCR (D/C, 12,34-, confiança) ficam no leitor de extratos (#75); resultado sem
// exceções, com o erro em português.
//
// Lê o que uma pessoa escreve (GL-10): o espaço separa os milhares; a vírgula ou o ponto separam os
// cêntimos; com os dois, o último é o dos cêntimos; um ponto seguido de exatamente 3 algarismos é
// de milhares. A conversão é sempre por texto, nunca por números com casas decimais (ADR-001 §2).

import { cents, type Cents } from './cents.ts';

export type ResultadoLeitura = { ok: true; valor: Cents } | { ok: false; erro: string };

const ERROS = {
  vazio: 'Escreve um valor.',
  formato: 'Não é um valor em euros (por exemplo, 1 234,56).',
  casas: 'Um valor só tem 2 casas decimais.',
  milhares: 'Os milhares separam-se de 3 em 3 algarismos.',
  grande: 'Valor demasiado grande.',
} as const;

class ErroDeLeitura extends Error {}

const falha = (erro: string): never => {
  throw new ErroDeLeitura(erro);
};

/** Espaços normais, inseparáveis e estreitos contam todos como separador de milhares. */
const ESPACOS = /[\s\u00a0\u202f]+/g;
const SINAL = /^([-\u2212\u2013+])\s*/;

export function lerValor(texto: string): ResultadoLeitura {
  try {
    return { ok: true, valor: ler(texto) };
  } catch (erro) {
    if (erro instanceof ErroDeLeitura) return { ok: false, erro: erro.message };
    throw erro;
  }
}

function ler(texto: string): Cents {
  // O € só pode estar antes ou depois do valor; no meio, o texto não é um valor.
  let resto = texto.replace(ESPACOS, ' ').trim().replace(/^€\s*/, '').replace(/\s*€$/, '');
  if (resto === '') falha(ERROS.vazio);
  let negativo = false;
  const sinal = SINAL.exec(resto);
  if (sinal) {
    negativo = sinal[1] !== '+';
    resto = resto.slice(sinal[0].length);
  }
  if (!/^[\d .,]+$/.test(resto) || !/^\d/.test(resto)) falha(ERROS.formato);
  const { inteiros, centimos } = separar(resto);
  const total = BigInt(juntarMilhares(inteiros)) * 100n + BigInt(centimos.padEnd(2, '0'));
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) falha(ERROS.grande);
  const valor = Number.parseInt(total.toString(), 10);
  return cents(negativo ? -valor : valor);
}

/** Separa a parte inteira (ainda com separadores de milhares) dos cêntimos. */
function separar(texto: string): { inteiros: string; centimos: string } {
  const ultimaVirgula = texto.lastIndexOf(',');
  const ultimoPonto = texto.lastIndexOf('.');
  if (ultimaVirgula >= 0 && ultimoPonto >= 0) {
    // Com os dois, o último separa os cêntimos e o outro só pode ser de milhares.
    const decimal = Math.max(ultimaVirgula, ultimoPonto);
    return partir(texto, decimal, ultimaVirgula > ultimoPonto ? '.' : ',');
  }
  if (ultimaVirgula >= 0) {
    if (texto.indexOf(',') !== ultimaVirgula) falha(ERROS.formato);
    return partir(texto, ultimaVirgula, null);
  }
  if (ultimoPonto >= 0) return separarSoComPontos(texto);
  return { inteiros: texto, centimos: '' };
}

/** Só pontos: um ponto com exatamente 3 algarismos depois (ou vários pontos) é de milhares. */
function separarSoComPontos(texto: string): { inteiros: string; centimos: string } {
  const pontos = texto.split('.').length - 1;
  const depois = texto.slice(texto.lastIndexOf('.') + 1);
  if (pontos > 1 || depois.length === 3)
    return { inteiros: texto.replace(/\./g, ' '), centimos: '' };
  return partir(texto, texto.lastIndexOf('.'), null);
}

function partir(
  texto: string,
  posicao: number,
  milhares: '.' | ',' | null,
): { inteiros: string; centimos: string } {
  let inteiros = texto.slice(0, posicao);
  const centimos = texto.slice(posicao + 1);
  if (centimos === '' || !/^\d+$/.test(centimos)) falha(ERROS.formato);
  if (centimos.length > 2) falha(ERROS.casas);
  if (milhares) inteiros = inteiros.split(milhares).join(' ');
  if (/[.,]/.test(inteiros)) falha(ERROS.formato);
  return { inteiros, centimos };
}

/** Confirma os grupos de milhares (o primeiro com 1 a 3 algarismos, os outros com 3) e junta-os. */
function juntarMilhares(inteiros: string): string {
  // Sem trim: um grupo vazio («12..» → «12  ») tem de chegar aqui e dar erro.
  const grupos = inteiros.split(' ');
  const [primeiro = '', ...outros] = grupos;
  if (primeiro === '') falha(ERROS.formato);
  if (outros.length > 0 && (primeiro.length > 3 || outros.some((g) => g.length !== 3))) {
    falha(ERROS.milhares);
  }
  return grupos.join('');
}
