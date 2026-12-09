// Portado da app Gabinete 1.10.30: app/ccengine.js (decodeXml). Mudanças: decodifica aos bocados,
// sem juntar o ficheiro inteiro; o `encoding` só conta dentro da declaração `<?xml … ?>` (a app
// procurava-o em qualquer sítio dos primeiros 200 bytes, até num comentário), com aspas simples ou
// espaços à volta do `=`, como o XML permite (o ticket #70 diz «pela declaração»); um ficheiro UTF-8
// com bytes que não são UTF-8 é recusado com um erro em português (a app trocava-os por «�» sem
// avisar; decisão do dono, 2026-12-09, no PR #108).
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

/** Um ficheiro UTF-8 (declarado, ou sem declaração) com bytes que não são UTF-8. */
export class ErroCodificacao extends Error {
  override readonly name = 'ErroCodificacao';
}

export function codificacaoDaDeclaracao(inicio: Uint8Array): Codificacao {
  const texto = new TextDecoder('latin1').decode(inicio.subarray(0, BYTES_DA_DECLARACAO));
  const declarada = DECLARACAO.exec(texto)?.[1] ?? '';
  return WINDOWS_1252.test(declarada) ? 'windows-1252' : 'utf-8';
}

/**
 * Passa os bytes a texto aos bocados, com a codificação da declaração. Em UTF-8, um carácter partido
 * entre dois bocados lê-se bem (`stream: true`), mas um byte inválido, ou um ficheiro que acaba a
 * meio de um carácter, dá `ErroCodificacao`. Em windows-1252 todos os bytes têm um carácter.
 */
export async function* decodificarXml(bytes: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  let decoder: TextDecoder | null = null;
  // Os primeiros bocados, até haver bytes que cheguem para ler a declaração.
  let inicio: Uint8Array[] = [];
  for await (const pedaco of bytes) {
    if (decoder) {
      yield decodificar(decoder, pedaco, true);
      continue;
    }
    // Copia-se: a fonte pode reutilizar o mesmo Uint8Array no bocado seguinte. Depois de haver
    // decoder, cada bocado é lido antes de se pedir o seguinte, por isso não precisa de cópia.
    inicio.push(Buffer.from(pedaco));
    const juntos = Buffer.concat(inicio);
    if (juntos.length >= BYTES_DA_DECLARACAO) {
      decoder = criarDecoder(juntos);
      inicio = [];
      yield decodificar(decoder, juntos, true);
    }
  }
  // Um ficheiro com menos de 200 bytes só se decodifica no fim.
  decoder ??= criarDecoder(Buffer.concat(inicio));
  yield decodificar(decoder, Buffer.concat(inicio), false);
}

function criarDecoder(inicio: Uint8Array): TextDecoder {
  const codificacao = codificacaoDaDeclaracao(inicio);
  return new TextDecoder(codificacao, { fatal: codificacao === 'utf-8' });
}

function decodificar(decoder: TextDecoder, bytes: Uint8Array, stream: boolean): string {
  try {
    return decoder.decode(bytes, { stream });
  } catch (erro) {
    throw new ErroCodificacao(
      'O ficheiro tem bytes que não são UTF-8, e o XML diz (ou assume, sem declaração) que é UTF-8.',
      { cause: erro },
    );
  }
}
