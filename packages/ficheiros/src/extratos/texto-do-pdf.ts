// Portado da app Gabinete 1.10.30: app/template.html (extract, a parte do texto e a escolha entre o
// texto e o OCR; textLines, a transformação de cada item com pdfjsLib.Util.transform). Mudanças: em
// Node, com o pdfjs-dist sem browser nem canvas (as fontes padrão, os CMaps e os descodificadores de
// imagens vêm da pasta do próprio pacote, em vez da rede); a transformação devolve os itens de texto
// e o agrupamento em linhas é o do #74 (agruparEmLinhas), que faz o mesmo que o resto de textLines;
// a escolha do modo é uma função pura, sem o estado global (PAGES) nem a pré-visualização, e sem o
// «forçar OCR» do ecrã; sem movimentos, a leitura dá um erro (#81), que aqui quer dizer «precisa de
// OCR», como a app com zero linhas; num PDF misto, a escolha lê as páginas já com o OCR das páginas
// sem texto (`lidas`; decisão do dono, 2026-12-16, PR #188).
//
// O texto de um extrato em PDF com texto (não digitalizado), e a escolha entre ficar com ele ou
// passar ao OCR (#82; o OCR é o #83).

import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import {
  getDocument,
  Util,
  VerbosityLevel,
  type PageViewport,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs';

import {
  lerExtratoOuNull,
  type ExtratoLidoDoPdf,
  type OpcoesLeituraExtrato,
} from './ler-extrato.ts';
import {
  agruparEmLinhas,
  TOLERANCIAS_LINHAS,
  type ItemDeTexto,
  type PaginaLida,
} from './linhas.ts';

/**
 * ⚠️ Os limiares provisórios da escolha entre o texto e o OCR, copiados da app Gabinete 1.10.30
 * (app/template.html, extract).
 */
export const ESCOLHA_DO_MODO = Object.freeze({
  /** Tenta-se o texto se o PDF tiver mais do que isto de caracteres por página, em média. */
  caracteresPorPagina: 50,
  /** Fica o texto se a qualidade da leitura (de 0 a 1) for maior do que isto. */
  qualidadeMinima: 0.5,
});

/** Uma página do PDF lida do texto: as linhas e quantos caracteres de texto tem. */
export interface PaginaDoPdf extends PaginaLida {
  /** Os caracteres dos itens de texto, sem os espaços nas pontas de cada item (como a app). */
  readonly caracteres: number;
}

/** O que fazer com o PDF: ficar com a leitura do texto, ou passar ao OCR. */
export type ModoDoPdf =
  | { readonly modo: 'texto'; readonly extrato: ExtratoLidoDoPdf }
  | {
      readonly modo: 'ocr';
      /**
       * A leitura do texto, boa mas com caracteres em falta: o OCR completa-a (#83). Não existe se o
       * texto não chegou para ler o extrato.
       */
      readonly doTexto?: ExtratoLidoDoPdf;
    };

/** Um item do `getTextContent` do pdf.js (as marcas de conteúdo não têm `str`). */
export type ItemDoPdf =
  | { readonly str: string; readonly transform: readonly number[]; readonly width: number }
  | { readonly type: string };

/** A parte do viewport do pdf.js que a transformação usa. */
export interface ViewportDoPdf {
  readonly transform: readonly number[];
  readonly scale: number;
}

type Matriz = [number, number, number, number, number, number];

/**
 * ⚠️ Os itens de texto da página, como a app: cada item passa pela transformação do viewport; a
 * altura é a hipotenusa de c e d, x = e, a linha de base y = f, e a largura é a do item à escala.
 * Ficam de fora os itens vazios ou só com espaços e as marcas de conteúdo; o texto fica como veio.
 */
export function itensDoTexto(itens: readonly ItemDoPdf[], viewport: ViewportDoPdf): ItemDeTexto[] {
  return itens.flatMap((item) => {
    if (!('str' in item) || item.str.trim() === '') return [];
    const [, , c, d, e, f] = Util.transform(viewport.transform, item.transform) as Matriz;
    return [
      {
        texto: item.str,
        x: e,
        y: f,
        altura: Math.hypot(c, d),
        largura: item.width * viewport.scale,
      },
    ];
  });
}

const pastaDoPdfjs = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));

/** Uma pasta do pdfjs-dist, com a barra no fim, como o pdf.js pede. */
const pastaDoPacote = (nome: string): string => `${join(pastaDoPdfjs, nome)}/`;

/**
 * Abre o PDF com o pdf.js e entrega-o a `usar`; fecha-o no fim, mesmo com erro. Os bytes copiam-se,
 * para o pdf.js não mexer nos recebidos. Só com os avisos de erro.
 */
export async function comPdf<T>(
  bytes: Uint8Array,
  usar: (documento: PDFDocumentProxy) => Promise<T>,
): Promise<T> {
  const tarefa = getDocument({
    // Uma cópia num Uint8Array: o pdf.js recusa um Buffer do Node (o `slice` dele nem copia).
    data: new Uint8Array(bytes),
    verbosity: VerbosityLevel.ERRORS,
    standardFontDataUrl: pastaDoPacote('standard_fonts'),
    cMapUrl: pastaDoPacote('cmaps'),
    wasmUrl: pastaDoPacote('wasm'),
  });
  try {
    return await usar(await tarefa.promise);
  } finally {
    await tarefa.destroy();
  }
}

/**
 * O viewport da página à escala que lhe dá `largura` píxeis (como a app): o mesmo no texto e na
 * imagem do OCR, para as posições baterem.
 */
export function viewportComLargura(pagina: PDFPageProxy, largura: number): PageViewport {
  return pagina.getViewport({ scale: largura / pagina.getViewport({ scale: 1 }).width });
}

/** ⚠️ O texto do PDF já aberto (`comPdf`), página a página, como `extrairTextoDoPdf`. */
export async function textoDoDocumento(documento: PDFDocumentProxy): Promise<PaginaDoPdf[]> {
  const paginas: PaginaDoPdf[] = [];
  for (let numero = 1; numero <= documento.numPages; numero++) {
    const pagina = await documento.getPage(numero);
    const viewport = viewportComLargura(pagina, TOLERANCIAS_LINHAS.larguraDaPagina);
    const { items } = await pagina.getTextContent();
    const caracteres = items.reduce(
      (soma, item) => soma + ('str' in item ? item.str.trim().length : 0),
      0,
    );
    paginas.push({
      largura: Math.round(viewport.width),
      numero,
      linhas: agruparEmLinhas(itensDoTexto(items, viewport)),
      caracteres,
    });
  }
  return paginas;
}

/**
 * ⚠️ O texto de um PDF, página a página: as palavras com a sua posição, na largura do leitor (1656
 * píxeis), agrupadas em linhas, e os caracteres de cada página. Em Node, sem canvas. As páginas
 * contam-se a partir do 1.
 */
export const extrairTextoDoPdf = (bytes: Uint8Array): Promise<PaginaDoPdf[]> =>
  comPdf(bytes, textoDoDocumento);

/** ⚠️ O PDF tem mais de 50 caracteres de texto por página, em média (como a app). */
export function temTextoBastante(paginas: readonly PaginaDoPdf[]): boolean {
  const caracteres = paginas.reduce((soma, p) => soma + p.caracteres, 0);
  return caracteres > ESCOLHA_DO_MODO.caracteresPorPagina * paginas.length;
}

/**
 * ⚠️ Fica o texto se a leitura tiver movimentos (`null` se não tiver), qualidade acima de 0,5 e
 * nenhuma perda de texto. Com perdas e qualidade bastante, o OCR completa a leitura do texto.
 */
export function modoDaLeitura(leitura: ExtratoLidoDoPdf | null): ModoDoPdf {
  // Como a app, `qualidade > 0,5`: um valor que não seja maior (até um NaN) precisa de OCR.
  if (!(leitura && leitura.qualidade > ESCOLHA_DO_MODO.qualidadeMinima)) return { modo: 'ocr' };
  return leitura.textoComPerdas
    ? { modo: 'ocr', doTexto: leitura }
    : { modo: 'texto', extrato: leitura };
}

/**
 * ⚠️ Escolhe entre o texto do PDF e o OCR, como a app: com pouco texto (nas `paginas`), precisa de
 * OCR; senão, lê o extrato das `lidas` e fica com ele se for bom (`modoDaLeitura`). Sem movimentos,
 * precisa de OCR; os outros erros da leitura (por exemplo, o das datas sem ano) passam a quem chama.
 *
 * As `lidas` são, por omissão, as próprias `paginas`; num PDF com páginas sem texto, quem chama dá-as
 * já com essas páginas lidas pelo OCR (decisão do dono, 2026-12-16, PR #188; `lerExtratoDoPdf`), e o
 * texto dessas páginas só preenche os metadados que faltem na leitura (por exemplo, o período).
 */
export function escolherModo(
  paginas: readonly PaginaDoPdf[],
  opcoes: OpcoesLeituraExtrato = {},
  lidas: readonly PaginaLida[] = paginas,
): ModoDoPdf {
  if (!temTextoBastante(paginas)) return { modo: 'ocr' };
  const trocadas = paginas.filter((p, i) => lidas[i] !== p);
  return modoDaLeitura(lerExtratoOuNull(lidas, opcoes, trocadas));
}
