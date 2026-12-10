// O XML do SAF-T lido aos bocados (saxes, ADR-001 §5), partilhado pelos leitores do SAF-T de
// contabilidade: o cabeçalho e o plano de contas (#70) e os lançamentos (#71). A origem na app
// Gabinete está no cabeçalho de cada leitor.

import { Buffer } from 'node:buffer';

import { SaxesParser } from 'saxes';

import { decodificarXml, ErroCodificacao } from '../xml/decodificar.ts';
import { saftDeContabilidade } from './regras-provisorias.ts';

/** Um SAF-T que não se consegue ler. A mensagem não leva valores nem nomes: só o campo, a conta e a linha. */
export class ErroSaft extends Error {
  override readonly name = 'ErroSaft';
}

/** Um campo com um valor que não se consegue ler; `onde` diz a conta ou o lançamento, e a linha. */
export function erroValorInvalido(campo: string, onde: string): ErroSaft {
  return new ErroSaft(`O SAF-T tem um valor inválido em ${campo} (${onde}).`);
}

export const CABECALHO = 'AuditFile/Header';
export const LANCAMENTOS = 'AuditFile/GeneralLedgerEntries';

/** Os filhos de um elemento, pelo nome: fica o primeiro de cada nome, como na app. */
export type Campos = Map<string, string>;

/** ⚠️ Recusa o SAF-T de faturação (regras-provisorias.ts, `saftDeContabilidade`). */
export function exigirSaftDeContabilidade(cabecalho: Campos, temLancamentos: boolean): void {
  const base = cabecalho.get('TaxAccountingBasis') || null;
  if (!saftDeContabilidade(base, temLancamentos)) {
    throw new ErroSaft('É preciso o SAF-T de contabilidade, não o de faturação.');
  }
}

/** Quem recebe os elementos do XML, pelo nome local (sem o prefixo do namespace). */
export interface LeitorXml {
  abrir(nome: string, linha: number): void;
  fechar(nome: string, linha: number): void;
  acrescentar(texto: string): void;
}

/**
 * Um leitor que segue o caminho de cada elemento (`AuditFile/Header/…`, sem prefixos) e guarda o
 * texto dos filhos que interessam: em cada elemento, `destino` diz onde se guardam os filhos dele.
 */
export abstract class LeitorPorCaminhos implements LeitorXml {
  /** Os caminhos dos elementos abertos, do `AuditFile` ao atual. */
  private readonly caminhos: string[] = [];
  private texto = '';

  abrir(nome: string, linha: number): void {
    const pai = this.caminhos.at(-1);
    const caminho = pai === undefined ? nome : `${pai}/${nome}`;
    this.caminhos.push(caminho);
    this.texto = '';
    this.aoAbrir(caminho, nome, linha);
  }

  acrescentar(texto: string): void {
    this.texto += texto;
  }

  fechar(nome: string, linha: number): void {
    const caminho = this.caminhos.pop() ?? '';
    const destino = this.destino(this.caminhos.at(-1) ?? '');
    if (destino && !destino.has(nome)) destino.set(nome, copiar(this.texto.trim()));
    this.texto = '';
    this.aoFechar(caminho, nome, linha);
  }

  /** Onde se guardam os filhos do elemento `pai`, ou `null` se não interessam. */
  protected abstract destino(pai: string): Campos | null;
  protected abstract aoAbrir(caminho: string, nome: string, linha: number): void;
  protected abstract aoFechar(caminho: string, nome: string, linha: number): void;
}

/**
 * Uma cópia do texto, independente do bocado do ficheiro de onde veio. O V8 guarda um pedaço de um
 * texto grande como uma referência ao texto inteiro: sem a cópia, cada campo guardado prendia na
 * memória o bocado (dezenas de KB) em que foi lido.
 */
function copiar(texto: string): string {
  return Buffer.from(texto, 'utf8').toString('utf8');
}

/** Um parser do saxes que passa os elementos ao `leitor`; um XML mal formado dá `ErroSaft`. */
export function criarParserSaft(leitor: LeitorXml): SaxesParser<{ xmlns: true }> {
  const parser = new SaxesParser({ xmlns: true });
  parser.on('opentag', (tag) => leitor.abrir(tag.local, parser.line));
  parser.on('closetag', (tag) => leitor.fechar(tag.local, parser.line));
  parser.on('text', (texto) => leitor.acrescentar(texto));
  parser.on('cdata', (texto) => leitor.acrescentar(texto));
  // Sem a causa: a mensagem do saxes pode levar um nome lido do ficheiro (por exemplo, um descritivo
  // com um «<» por escapar), e o ErroSaft não leva nada do ficheiro.
  parser.on('error', () => {
    throw new ErroSaft(`O ficheiro não é um XML válido (linha ${parser.line}).`);
  });
  return parser;
}

/** O máximo de bytes de cada bocado que vai para o parser: o mesmo de um `ReadStream` do Node. */
const BYTES_POR_BOCADO = 64 * 1024;

/**
 * O texto do ficheiro, aos bocados de até `BYTES_POR_BOCADO` bytes, com os erros de codificação
 * como `ErroSaft`. Uma fonte que entregue o ficheiro inteiro num só `Uint8Array` também se lê aos
 * bocados: o parser não passa pelo ficheiro todo de uma vez, e quem lê os lançamentos recebe-os
 * entre bocados. Corta-se nos bytes, antes de decodificar: um carácter partido entre dois bocados
 * lê-se bem (`decodificarXml`), sem partir os pares de surrogates do texto.
 */
export async function* decodificarSaft(bytes: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  try {
    yield* decodificarXml(emBocados(bytes));
  } catch (erro) {
    if (erro instanceof ErroCodificacao) throw new ErroSaft(erro.message, { cause: erro });
    throw erro;
  }
}

/** Os bocados da fonte, cortados em bocados de até `BYTES_POR_BOCADO` bytes, sem cópias. */
async function* emBocados(bytes: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  for await (const pedaco of bytes) {
    for (let inicio = 0; inicio < pedaco.length; inicio += BYTES_POR_BOCADO) {
      yield pedaco.subarray(inicio, inicio + BYTES_POR_BOCADO);
    }
  }
}
