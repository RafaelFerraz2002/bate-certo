// Portado da app Gabinete 1.10.30: app/template.html (extract, a decisão completa entre o texto, o
// OCR e o texto + OCR; renderPage). Mudanças: em Node, com a página desenhada pelo pdf.js num canvas
// do @napi-rs/canvas (decisão do dono, 2026-12-14, #83), em vez do browser; o OCR vem de quem chama
// (`criarOcr`, que o cria uma vez e o termina), e a função não depende da fila de trabalhos (a ligação
// ao pg-boss fica na API); sem estado global (PAGES, prog) nem pré-visualização; sem o «forçar OCR»
// do ecrã; sem movimentos no OCR, o erro do leitor (#81), como a app sem linhas. Os outros erros da
// leitura passam a quem chama, também na do OCR: o das datas sem ano só aparece se quem chama não
// der o `anoPorOmissao` (a app usava o ano atual e nunca dava erro; aqui o ano vem de quem chama, #81).
// Desvio à app (decisão do dono, 2026-12-16, PR #188): num PDF com texto, as páginas com menos de 50
// caracteres de texto leem-se pelo OCR e entram na leitura do texto pela ordem das páginas (a app não
// fazia OCR de nenhuma página quando ficava com o texto, e perdia os movimentos dessas páginas); sem
// movimentos no OCR, a página conta como branca, sem erro, e os metadados que faltem na leitura (o
// período, por exemplo) leem-se no texto dela, também na leitura do OCR de todas as páginas; cada
// página lê-se pelo OCR uma só vez. R21 (decisão do dono, 2026-12-18, PR #188): uma página dessas
// sem movimentos no OCR deixa no extrato lido um aviso com o número dela, para a confirmar no PDF
// original.
//
// A leitura completa de um extrato em PDF (#83): do ficheiro ao extrato lido, pelo texto, pelo OCR
// ou pelos dois.

import { createCanvas } from '@napi-rs/canvas';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

import { juntarTextoEOcr, type LeituraDoPdf } from './juntar-texto-e-ocr.ts';
import {
  ErroExtratoSemMovimentos,
  type ExtratoLidoDoPdf,
  LEITURA_EXTRATO,
  lerExtratoOuNull,
  type OpcoesLeituraExtrato,
} from './ler-extrato.ts';
import type { PaginaLida } from './linhas.ts';
import { OCR_EXTRATOS, type ImagemDaPagina, type Ocr } from './ocr.ts';
import {
  comPdf,
  escolherModo,
  temTextoBastante,
  textoDoDocumento,
  viewportComLargura,
  type PaginaDoPdf,
} from './texto-do-pdf.ts';

export interface OpcoesLeituraDoPdf extends OpcoesLeituraExtrato {
  /** O OCR das páginas (`criarOcr`): só se usa nas páginas sem texto ou se o texto não chegar. */
  readonly ocr: Ocr;
}

/** A página do PDF desenhada com `largura` píxeis, em fundo branco, num PNG (como a app). */
export async function desenharPagina(
  pagina: PDFPageProxy,
  largura: number,
): Promise<ImagemDaPagina> {
  const viewport = viewportComLargura(pagina, largura);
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

/**
 * ⚠️ As páginas sem texto num PDF com texto (decisão do dono, 2026-12-16, PR #188; desvio à app, que
 * não fazia OCR de nenhuma página quando ficava com o texto). Provisório até se medirem os extratos
 * reais (#185).
 */
export const PAGINAS_SEM_TEXTO = Object.freeze({
  /**
   * Num PDF com texto (`temTextoBastante`), uma página com menos caracteres de texto do que isto lê-se
   * pelo OCR. É o mesmo limiar da resolução (`caracteresParaMaisResolucao`): 50.
   */
  caracteres: OCR_EXTRATOS.caracteresParaMaisResolucao,
  /**
   * R21 (decisão do dono, 2026-12-18): o aviso de uma página dessas que o OCR leu sem movimentos.
   * As páginas contam-se a partir do 1.
   */
  aviso: (pagina: number): string =>
    `O OCR não leu movimentos na página ${pagina}, que não tem texto: confirme-a no PDF original.`,
});

/**
 * ⚠️ As páginas que se leem pelo OCR num PDF com texto: as com menos de 50 caracteres, pela ordem.
 * Num PDF sem texto bastante, nenhuma (vai todo para OCR, como antes).
 */
function paginasSemTexto(paginas: readonly PaginaDoPdf[]): readonly PaginaDoPdf[] {
  if (!temTextoBastante(paginas)) return [];
  return paginas.filter((p) => p.caracteres < PAGINAS_SEM_TEXTO.caracteres);
}

/** Lê uma página pelo OCR. */
type LerPeloOcr = (texto: PaginaDoPdf) => Promise<PaginaLida>;

/** O OCR das páginas do documento: cada página lê-se uma só vez, mesmo que se peça outra vez. */
function lerPeloOcr(documento: PDFDocumentProxy, ocr: Ocr): LerPeloOcr {
  const lidas = new Map<number, PaginaLida>();
  return async (texto) => {
    const jaLida = lidas.get(texto.numero);
    if (jaLida) return jaLida;
    const pagina = await documento.getPage(texto.numero);
    const imagem = await desenharPagina(pagina, larguraDoOcr(texto));
    const lida = await ocr.ocrDaPagina(imagem, texto.numero);
    // Larga já as imagens descodificadas da página (numa digitalização, dezenas de MB).
    pagina.cleanup();
    lidas.set(texto.numero, lida);
    return lida;
  };
}

/** A leitura escolhida e a leitura que diz de que páginas vieram os movimentos (`origem`). */
interface LeituraComOrigem {
  readonly leitura: LeituraDoPdf;
  /**
   * A leitura com a posição de cada movimento, que a junção com o OCR pode tirar: a do texto (com as
   * páginas sem texto lidas pelo OCR) quando fica o texto, junto ou não com o OCR; senão, a do OCR.
   */
  readonly origem: ExtratoLidoDoPdf;
}

/**
 * A decisão da app entre o texto, o OCR e o texto + OCR, com as páginas a ler (`lidas`: as do texto,
 * com as páginas sem texto já lidas pelo OCR). O texto das páginas sem texto (`semTexto`) dá os
 * metadados que faltem, também na leitura do OCR de todas as páginas.
 */
async function lerTextoOuOcr(
  doTexto: readonly PaginaDoPdf[],
  lidas: readonly PaginaLida[],
  semTexto: readonly PaginaDoPdf[],
  ocrDa: LerPeloOcr,
  opcoes: OpcoesLeituraExtrato,
): Promise<LeituraComOrigem> {
  const escolha = escolherModo(doTexto, opcoes, lidas);
  if (escolha.modo === 'texto') {
    return { leitura: { extrato: escolha.extrato, modo: 'texto' }, origem: escolha.extrato };
  }
  const paginas: PaginaLida[] = [];
  for (const texto of doTexto) paginas.push(await ocrDa(texto));
  const doOcr = lerExtratoOuNull(paginas, opcoes, semTexto);
  const leitura = escolha.doTexto
    ? juntarTextoEOcr(escolha.doTexto, doOcr)
    : doOcr && { extrato: doOcr, modo: 'ocr' as const };
  if (!leitura) throw new ErroExtratoSemMovimentos(LEITURA_EXTRATO.erroSemMovimentos);
  const origem = leitura.modo === 'ocr' ? leitura.extrato : (escolha.doTexto ?? leitura.extrato);
  return { leitura, origem };
}

/**
 * R21: os avisos das páginas sem texto (`semTexto`) de onde não veio nenhum movimento da `origem`,
 * pela ordem das páginas.
 */
function avisosDasPaginasSemMovimentos(
  semTexto: readonly PaginaDoPdf[],
  origem: ExtratoLidoDoPdf,
): string[] {
  const comMovimentos = new Set(origem.movimentos.map((m) => m.posicao?.pagina));
  return semTexto
    .filter((p) => !comMovimentos.has(p.numero))
    .map((p) => PAGINAS_SEM_TEXTO.aviso(p.numero));
}

/**
 * ⚠️ Lê um extrato em PDF, como a app: primeiro o texto (`escolherModo`); se não chegar, o OCR de
 * cada página, desenhada com 2480 píxeis se tinha mais de 50 caracteres de texto, senão com 1656;
 * com o texto bom mas com perdas, junta os dois (`juntarTextoEOcr`). Diz de onde veio a leitura.
 *
 * Desvio à app (decisão do dono, 2026-12-16, PR #188): num PDF com texto (`temTextoBastante`), as
 * páginas com menos de 50 caracteres leem-se pelo OCR (com 1656 píxeis), e o «texto» que se escolhe
 * ou se junta ao OCR já as traz, pela ordem das páginas; a leitura diz então `texto-e-ocr`, em vez
 * de `texto`. Os metadados que faltem na leitura (o período, por exemplo) leem-se no texto dessas
 * páginas, também na leitura do OCR de todas as páginas (quando o texto não chega ou tem perdas).
 * Uma página dessas sem movimentos no OCR conta como branca, sem erro, e o extrato lido leva o aviso
 * dela (R21, decisão do dono, 2026-12-18), pela ordem das páginas, depois dos outros avisos: o
 * número da página, para a confirmar no PDF original. A verificação do extrato mostra também uma
 * página perdida (o saldo final que não bate, ou a linha em `rever` onde a reconciliação pôs a
 * diferença dos saldos). Cada página lê-se pelo OCR uma só vez.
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
    const ocrDa = lerPeloOcr(documento, ocr);
    const semTexto = paginasSemTexto(doTexto);
    const lidas: PaginaLida[] = [];
    for (const texto of doTexto) lidas.push(semTexto.includes(texto) ? await ocrDa(texto) : texto);
    const { leitura, origem } = await lerTextoOuOcr(doTexto, lidas, semTexto, ocrDa, opcoes);
    if (semTexto.length === 0) return leitura;
    const avisos = avisosDasPaginasSemMovimentos(semTexto, origem);
    // Num PDF misto, o «texto» já traz as páginas lidas pelo OCR.
    return {
      extrato: { ...leitura.extrato, avisos: [...leitura.extrato.avisos, ...avisos] },
      modo: leitura.modo === 'texto' ? 'texto-e-ocr' : leitura.modo,
    };
  });
}
