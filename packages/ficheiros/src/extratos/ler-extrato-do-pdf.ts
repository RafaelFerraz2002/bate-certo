// Portado da app Gabinete 1.10.30: app/template.html (extract, a decisão completa entre o texto, o
// OCR e o texto + OCR; renderPage). Mudanças: em Node, com a página desenhada pelo pdf.js num canvas
// do @napi-rs/canvas (decisão do dono, 2026-12-14, #83), em vez do browser; o OCR vem de quem chama
// (`criarOcr`, que o cria uma vez e o termina), e a função não depende da fila de trabalhos (a ligação
// ao pg-boss fica na API); sem estado global (PAGES, prog) nem pré-visualização; sem o «forçar OCR»
// do ecrã; sem movimentos no OCR, o erro do leitor (#81), como a app sem linhas.
//
// A leitura completa de um extrato em PDF (#83): do ficheiro ao extrato lido, pelo texto, pelo OCR
// ou pelos dois.

import { createCanvas } from '@napi-rs/canvas';
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

import { juntarTextoEOcr, type LeituraDoPdf } from './juntar-texto-e-ocr.ts';
import {
  ErroExtratoSemMovimentos,
  LEITURA_EXTRATO,
  lerExtratoDePaginas,
  type ExtratoLidoDoPdf,
  type OpcoesLeituraExtrato,
} from './ler-extrato.ts';
import type { PaginaLida } from './linhas.ts';
import { OCR_EXTRATOS, type ImagemDaPagina, type Ocr } from './ocr.ts';
import { comPdf, escolherModo, textoDoDocumento, type PaginaDoPdf } from './texto-do-pdf.ts';

export interface OpcoesLeituraDoPdf extends OpcoesLeituraExtrato {
  /** O OCR das páginas (`criarOcr`): só se usa se o texto não chegar. */
  readonly ocr: Ocr;
}

/** A página do PDF desenhada com `largura` píxeis, em fundo branco, num PNG (como a app). */
export async function desenharPagina(
  pagina: PDFPageProxy,
  largura: number,
): Promise<ImagemDaPagina> {
  const original = pagina.getViewport({ scale: 1 });
  const viewport = pagina.getViewport({ scale: largura / original.width });
  const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
  const contexto = canvas.getContext('2d');
  contexto.fillStyle = '#fff';
  contexto.fillRect(0, 0, canvas.width, canvas.height);
  // O pdf.js desenha em Node num canvas do @napi-rs/canvas, que imita o do browser.
  await pagina.render({ canvas: canvas as never, viewport }).promise;
  return { png: await canvas.encode('png'), largura: canvas.width, altura: canvas.height };
}

/** ⚠️ Mais resolução numa página com texto que não se aproveitou (mais de 50 caracteres). */
const larguraDoOcr = ({ caracteres }: PaginaDoPdf): number =>
  caracteres > OCR_EXTRATOS.caracteresParaMaisResolucao
    ? OCR_EXTRATOS.larguraComTexto
    : OCR_EXTRATOS.larguraSemTexto;

/** A leitura das páginas do OCR; `null` sem movimentos (os outros erros passam). */
function lerOuNull(
  paginas: readonly PaginaLida[],
  opcoes: OpcoesLeituraExtrato,
): ExtratoLidoDoPdf | null {
  try {
    return lerExtratoDePaginas(paginas, opcoes);
  } catch (erro) {
    if (erro instanceof ErroExtratoSemMovimentos) return null;
    throw erro;
  }
}

/**
 * ⚠️ Lê um extrato em PDF, como a app: primeiro o texto (`escolherModo`); se não chegar, o OCR de
 * cada página, desenhada com 2480 píxeis se tinha mais de 50 caracteres de texto, senão com 1656;
 * com o texto bom mas com perdas, junta os dois (`juntarTextoEOcr`). Diz de onde veio a leitura.
 *
 * Dá `ErroExtratoSemMovimentos` se nem o texto nem o OCR tiverem movimentos, e os erros da leitura
 * (por exemplo, o das datas sem ano) e do pdf.js.
 */
export async function lerExtratoDoPdf(
  bytes: Uint8Array,
  { ocr, ...opcoes }: OpcoesLeituraDoPdf,
): Promise<LeituraDoPdf> {
  return comPdf(bytes, async (documento) => {
    const doTexto = await textoDoDocumento(documento);
    const escolha = escolherModo(doTexto, opcoes);
    if (escolha.modo === 'texto') return { extrato: escolha.extrato, modo: 'texto' };
    const paginas: PaginaLida[] = [];
    for (const texto of doTexto) {
      const pagina = await documento.getPage(texto.numero);
      const imagem = await desenharPagina(pagina, larguraDoOcr(texto));
      paginas.push(await ocr.ocrDaPagina(imagem, texto.numero));
      // Larga já as imagens descodificadas da página (numa digitalização, dezenas de MB).
      pagina.cleanup();
    }
    const doOcr = lerOuNull(paginas, opcoes);
    const leitura = escolha.doTexto
      ? juntarTextoEOcr(escolha.doTexto, doOcr)
      : doOcr && { extrato: doOcr, modo: 'ocr' as const };
    if (!leitura) throw new ErroExtratoSemMovimentos(LEITURA_EXTRATO.erroSemMovimentos);
    return leitura;
  });
}
