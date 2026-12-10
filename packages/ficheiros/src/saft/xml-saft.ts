// O XML do SAF-T lido aos bocados (saxes, ADR-001 §5), partilhado pelos leitores do SAF-T de
// contabilidade: o cabeçalho e o plano de contas (#70) e os lançamentos (#71). A origem na app
// Gabinete está no cabeçalho de cada leitor.

import { SaxesParser } from 'saxes';

import { decodificarXml, ErroCodificacao } from '../xml/decodificar.ts';

/** Um SAF-T que não se consegue ler. A mensagem não leva valores nem nomes: só o campo, a conta e a linha. */
export class ErroSaft extends Error {
  override readonly name = 'ErroSaft';
}

export const MENSAGEM_SAFT_DE_FATURACAO = 'É preciso o SAF-T de contabilidade, não o de faturação.';

/** Quem recebe os elementos do XML, pelo nome local (sem o prefixo do namespace). */
export interface LeitorXml {
  abrir(nome: string, linha: number): void;
  fechar(nome: string, linha: number): void;
  acrescentar(texto: string): void;
}

/** Um parser do saxes que passa os elementos ao `leitor`; um XML mal formado dá `ErroSaft`. */
export function criarParserSaft(leitor: LeitorXml): SaxesParser<{ xmlns: true }> {
  const parser = new SaxesParser({ xmlns: true });
  parser.on('opentag', (tag) => leitor.abrir(tag.local, parser.line));
  parser.on('closetag', (tag) => leitor.fechar(tag.local, parser.line));
  parser.on('text', (texto) => leitor.acrescentar(texto));
  parser.on('cdata', (texto) => leitor.acrescentar(texto));
  parser.on('error', (erro) => {
    throw new ErroSaft(`O ficheiro não é um XML válido (linha ${parser.line}).`, { cause: erro });
  });
  return parser;
}

/** O texto do ficheiro, com os erros de codificação como `ErroSaft`. */
export async function* decodificarSaft(bytes: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  try {
    yield* decodificarXml(bytes);
  } catch (erro) {
    if (erro instanceof ErroCodificacao) throw new ErroSaft(erro.message, { cause: erro });
    throw erro;
  }
}
