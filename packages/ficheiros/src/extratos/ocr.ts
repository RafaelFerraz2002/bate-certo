// Portado da app Gabinete 1.10.30: app/template.html (getOcr; a parte do OCR de extract, que passa
// os blocos do tesseract a linhas) e app/build.py (o modelo e o núcleo embutidos). Mudanças: em Node,
// sem HTML nem base64: o modelo lê-se de uma pasta configurada (entregue pelo instalador; decisão do
// dono, 2026-12-14, #83), com um erro claro se faltar, e o tesseract.js nunca o vai buscar à rede (a
// app trocava o `fetch` do trabalhador); o núcleo LSTM é o que o tesseract.js escolhe em Node para o
// motor só LSTM; sem estado global (o trabalhador é do objeto devolvido, e quem o cria termina-o);
// sem a barra de progresso.
//
// O OCR de uma página de um extrato digitalizado (#83): a imagem da página passa a linhas de
// palavras com a sua posição e confiança, como as do texto de um PDF (#82).

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import Tesseract from 'tesseract.js';

import {
  criarLinha,
  TOLERANCIAS_LINHAS,
  type Caixa,
  type Linha,
  type PaginaLida,
} from './linhas.ts';

/**
 * ⚠️ Os parâmetros provisórios do OCR, copiados da app Gabinete 1.10.30 (app/template.html, getOcr e
 * extract; app/build.py, o modelo `@tesseract.js-data/por` 4.0.0_best_int).
 */
export const OCR_EXTRATOS = Object.freeze({
  /** O modelo de português, `por` 4.0.0 `best_int`, comprimido. */
  idioma: 'por',
  ficheiroDoModelo: 'por.traineddata.gz',
  /** Só o motor LSTM (o `OEM.LSTM_ONLY` do tesseract.js). */
  motor: Tesseract.OEM.LSTM_ONLY,
  parametros: Object.freeze({
    /** A página lida como um só bloco de texto (`PSM.SINGLE_BLOCK`). */
    tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK,
    preserve_interword_spaces: '1',
  }),
  /** A largura da página em imagem, numa digitalização. */
  larguraSemTexto: TOLERANCIAS_LINHAS.larguraDaPagina,
  /** A largura, numa página com texto ilegível (mais resolução). */
  larguraComTexto: 2480,
  /** Uma página com mais caracteres de texto do que isto desenha-se com a `larguraComTexto`. */
  caracteresParaMaisResolucao: 50,
  erroSemModelo: (caminho: string): string =>
    `Falta o modelo do OCR (por.traineddata.gz, por 4.0.0 best_int) em ${caminho}. ` +
    'O instalador põe-no na pasta configurada.',
});

/** O modelo do OCR não está na pasta configurada. */
export class ErroModeloOcr extends Error {
  override readonly name = 'ErroModeloOcr';
}

/** A página do PDF em imagem: um PNG com `largura` × `altura` píxeis. */
export interface ImagemDaPagina {
  readonly png: Uint8Array;
  readonly largura: number;
  readonly altura: number;
}

/** A parte do resultado do tesseract.js (`blocks`) que o leitor usa. */
export interface BlocoDoOcr {
  readonly paragraphs: readonly {
    readonly lines: readonly {
      readonly words: readonly { text: string; bbox: Caixa; confidence: number }[];
    }[];
  }[];
}

/** O OCR das páginas de um extrato. Quem o cria termina-o no fim (`terminar`). */
export interface Ocr {
  /** As linhas da página em imagem; a página tem a largura da imagem. */
  ocrDaPagina(imagem: ImagemDaPagina, numero?: number): Promise<PaginaLida>;
  terminar(): Promise<void>;
}

export interface OpcoesOcr {
  /** A pasta com o `por.traineddata.gz`. */
  readonly pastaDoModelo: string;
  /** O script do trabalhador do tesseract.js; por omissão, o do pacote (só os testes o mudam). */
  readonly caminhoDoTrabalhador?: string;
}

/**
 * As linhas do resultado do OCR, como a app: uma por linha do tesseract com palavras, pela ordem
 * dos blocos e dos parágrafos, com a caixa e a confiança (de 0 a 100, arredondada) de cada palavra.
 */
export function linhasDoOcr(blocos: readonly BlocoDoOcr[] | null): Linha[] {
  return (blocos ?? []).flatMap((bloco) =>
    bloco.paragraphs.flatMap((paragrafo) =>
      paragrafo.lines
        .filter((linha) => linha.words.length > 0)
        .map((linha) =>
          criarLinha(
            linha.words.map((p) => ({
              texto: p.text,
              caixa: { x0: p.bbox.x0, y0: p.bbox.y0, x1: p.bbox.x1, y1: p.bbox.y1 },
              confianca: Math.round(p.confidence),
            })),
          ),
        ),
    ),
  );
}

/**
 * ⚠️ Prepara o OCR com o modelo de português da `pastaDoModelo`, sem rede: o tesseract.js lê o
 * modelo do disco e não guarda cópias. Dá `ErroModeloOcr` se o modelo faltar.
 */
export async function criarOcr({ pastaDoModelo, caminhoDoTrabalhador }: OpcoesOcr): Promise<Ocr> {
  const modelo = join(pastaDoModelo, OCR_EXTRATOS.ficheiroDoModelo);
  if (!existsSync(modelo)) throw new ErroModeloOcr(OCR_EXTRATOS.erroSemModelo(modelo));
  const trabalhador = await Tesseract.createWorker(OCR_EXTRATOS.idioma, OCR_EXTRATOS.motor, {
    langPath: pastaDoModelo,
    cacheMethod: 'none',
    gzip: true,
    ...(caminhoDoTrabalhador && { workerPath: caminhoDoTrabalhador }),
  });
  await trabalhador.setParameters(OCR_EXTRATOS.parametros);
  return {
    async ocrDaPagina(imagem, numero = 1) {
      const { png } = imagem;
      // Uma vista sobre os mesmos bytes, sem os copiar.
      const bytes = Buffer.from(png.buffer, png.byteOffset, png.byteLength);
      const { data } = await trabalhador.recognize(bytes, {}, { blocks: true });
      return { largura: imagem.largura, numero, linhas: linhasDoOcr(data.blocks) };
    },
    async terminar() {
      await trabalhador.terminate();
    },
  };
}
