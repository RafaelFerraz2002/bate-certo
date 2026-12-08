// Portado da app Gabinete 1.10.30: app/ccengine.js (decodeXml). Mudanças: decodifica aos bocados,
// sem juntar o ficheiro inteiro; a declaração aceita aspas simples e espaços à volta do `=`, como o
// XML permite (o ticket #70 diz «pela declaração»).
//
// A codificação vem da declaração do XML, nos primeiros 200 bytes: windows-1252 se falar em 1252,
// 8859 ou latin; senão, UTF-8.

import { TextDecoder } from 'node:util';

const BYTES_DA_DECLARACAO = 200;
const DECLARACAO = /encoding\s*=\s*["']([^"']+)["']/i;
const WINDOWS_1252 = /1252|8859|latin/i;

export type Codificacao = 'windows-1252' | 'utf-8';

export function codificacaoDaDeclaracao(inicio: Uint8Array): Codificacao {
  const texto = new TextDecoder('latin1').decode(inicio.subarray(0, BYTES_DA_DECLARACAO));
  const declarada = DECLARACAO.exec(texto)?.[1] ?? '';
  return WINDOWS_1252.test(declarada) ? 'windows-1252' : 'utf-8';
}

/** Passa os bytes a texto aos bocados, com a codificação da declaração. */
export async function* decodificarXml(bytes: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  let decoder: TextDecoder | null = null;
  const inicio: Uint8Array[] = [];
  let lidos = 0;
  for await (const pedaco of bytes) {
    if (decoder) {
      yield decoder.decode(pedaco, { stream: true });
      continue;
    }
    inicio.push(pedaco);
    lidos += pedaco.length;
    if (lidos >= BYTES_DA_DECLARACAO) {
      const juntos = juntar(inicio);
      decoder = new TextDecoder(codificacaoDaDeclaracao(juntos));
      yield decoder.decode(juntos, { stream: true });
    }
  }
  if (decoder) {
    yield decoder.decode();
    return;
  }
  // Ficheiro com menos de 200 bytes.
  const juntos = juntar(inicio);
  yield new TextDecoder(codificacaoDaDeclaracao(juntos)).decode(juntos);
}

function juntar(pedacos: readonly Uint8Array[]): Uint8Array {
  const juntos = new Uint8Array(pedacos.reduce((total, p) => total + p.length, 0));
  let posicao = 0;
  for (const pedaco of pedacos) {
    juntos.set(pedaco, posicao);
    posicao += pedaco.length;
  }
  return juntos;
}
