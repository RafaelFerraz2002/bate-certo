// Portado da app Gabinete 1.10.30: app/ccengine.js (decodeXml). Mudanças: decodifica aos bocados,
// sem juntar o ficheiro inteiro; o `encoding` só conta dentro da declaração `<?xml … ?>` (a app
// procurava-o em qualquer sítio dos primeiros 200 bytes, até num comentário), com aspas simples ou
// espaços à volta do `=`, como o XML permite (o ticket #70 diz «pela declaração»).
//
// A codificação vem da declaração do XML, nos primeiros 200 bytes: windows-1252 se falar em 1252,
// 8859 ou latin; senão, UTF-8.

import { Buffer } from 'node:buffer';
import { TextDecoder } from 'node:util';

const BYTES_DA_DECLARACAO = 200;
// No início do ficheiro, depois do BOM do UTF-8 (lido aqui como latin1) e de espaços, se os houver.
const DECLARACAO = /^(?:\u00ef\u00bb\u00bf)?\s*<\?xml\s[^?>]*?\bencoding\s*=\s*["']([^"']+)["']/i;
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
  // Os primeiros bocados, até haver bytes que cheguem para ler a declaração.
  let inicio: Uint8Array[] = [];
  for await (const pedaco of bytes) {
    if (decoder) {
      yield decoder.decode(pedaco, { stream: true });
      continue;
    }
    inicio.push(pedaco);
    const juntos = Buffer.concat(inicio);
    if (juntos.length >= BYTES_DA_DECLARACAO) {
      decoder = new TextDecoder(codificacaoDaDeclaracao(juntos));
      inicio = [];
      yield decoder.decode(juntos, { stream: true });
    }
  }
  // Um ficheiro com menos de 200 bytes só se decodifica no fim.
  decoder ??= new TextDecoder(codificacaoDaDeclaracao(Buffer.concat(inicio)));
  yield decoder.decode(Buffer.concat(inicio));
}
