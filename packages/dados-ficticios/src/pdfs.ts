// Os extratos fictícios em PDF (#184): as páginas sintéticas (#63) escritas num PDF com texto, ou
// desenhadas numa imagem com o ruído de uma digitalização e postas num PDF sem camada de texto. Sem
// rede nem relógio: o mesmo extrato (e a mesma semente) dá sempre os mesmos bytes. Geram-se nos
// testes e não se versionam.
//
// ⚠️ Provisório (decisões do #184): o PDF com texto escreve-se com o pdf-lib (JavaScript puro, sem
// binários nem rede; rejeitado o pdfkit, mais pesado e com os metadados difíceis de fixar); a imagem
// desenha-se com o @napi-rs/canvas (a escolha do #83), na letra monoespaçada que o sistema tiver.

import { createCanvas, type Canvas } from '@napi-rs/canvas';
import {
  PDFDocument,
  setCharacterSqueeze,
  StandardFonts,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';

import { criarAleatorio, type Aleatorio, type Semente } from './aleatorio.ts';
import type { PaginaFicticia, PalavraFicticia } from './paginas.ts';

/**
 * ⚠️ O ruído de digitalização, tirado da semente: cada página roda até 1° (para um dos lados), fica
 * um pouco desfocada e em tons de cinzento (o fundo não é branco nem a tinta preta), a 200 ppp.
 */
export const DIGITALIZACAO = Object.freeze({
  /** Os píxeis por polegada: as páginas do gerador (1656 de largura) são uma A4 a 200 ppp. */
  ppp: 200,
  /** Em graus. */
  rotacaoMaxima: 1,
  /** O raio do desfoque, em píxeis. */
  desfoque: Object.freeze({ minimo: 0.4, maximo: 1 }),
  /** Os tons de cinzento, de 0 (preto) a 255 (branco). */
  fundo: Object.freeze({ minimo: 225, maximo: 248 }),
  tinta: Object.freeze({ minimo: 15, maximo: 70 }),
  /** A qualidade do JPEG da imagem de cada página, de 0 a 100. */
  qualidadeJpeg: 85,
});

/** Os pontos do PDF (72 por polegada) por píxel da página: as páginas dos dois PDFs têm o mesmo tamanho. */
export const PONTOS_POR_PIXEL = 72 / DIGITALIZACAO.ppp;

/** Os metadados dos PDFs, fixos (sem o relógio), para os mesmos bytes. A data é em milissegundos. */
export const METADADOS_DOS_PDFS = Object.freeze({
  produtor: 'Bate Certo: extrato fictício',
  data: Date.UTC(2026, 0, 1),
});

/** O ruído de uma página digitalizada. */
export interface RuidoDaDigitalizacao {
  /** Em graus, entre −1 e 1, sem o 0. */
  readonly rotacao: number;
  /** Em píxeis. */
  readonly desfoque: number;
  /** Os tons de cinzento do fundo e da tinta, de 0 a 255. */
  readonly fundo: number;
  readonly tinta: number;
}

export interface OpcoesDigitalizacao {
  /** A semente do ruído: a mesma semente dá a mesma digitalização. */
  readonly semente: Semente;
}

/** O ruído de uma página: a rotação, o desfoque e os tons de cinzento. */
export function ruidoDaDigitalizacao(aleatorio: Aleatorio): RuidoDaDigitalizacao {
  const { rotacaoMaxima, desfoque, fundo, tinta } = DIGITALIZACAO;
  const sinal = aleatorio.sorte(0.5) ? -1 : 1;
  return {
    rotacao: (sinal * rotacaoMaxima * aleatorio.inteiro(1, 100)) / 100,
    desfoque: desfoque.minimo + aleatorio.proximo() * (desfoque.maximo - desfoque.minimo),
    fundo: aleatorio.inteiro(fundo.minimo, fundo.maximo),
    tinta: aleatorio.inteiro(tinta.minimo, tinta.maximo),
  };
}

/** Um documento novo, com os metadados fixos. Recusa uma lista de páginas vazia. */
async function novoDocumento(paginas: readonly PaginaFicticia[]): Promise<PDFDocument> {
  if (paginas.length === 0) throw new RangeError('Um PDF precisa de pelo menos uma página.');
  const documento = await PDFDocument.create({ updateMetadata: false });
  const data = new Date(METADADOS_DOS_PDFS.data);
  documento.setProducer(METADADOS_DOS_PDFS.produtor);
  documento.setCreator(METADADOS_DOS_PDFS.produtor);
  documento.setCreationDate(data);
  documento.setModificationDate(data);
  return documento;
}

const tamanhoDe = (pagina: PaginaFicticia): [number, number] => [
  pagina.largura * PONTOS_POR_PIXEL,
  pagina.altura * PONTOS_POR_PIXEL,
];

/**
 * Uma palavra no seu sítio, na Courier (uma das fontes padrão do PDF, sem fonte embutida), com a
 * altura da caixa, apertada à largura dela e assente no fundo (a linha de base).
 */
function escreverPalavra(
  folha: PDFPage,
  fonte: PDFFont,
  { texto, caixa }: PalavraFicticia,
  altura: number,
): void {
  const tamanho = (caixa.y1 - caixa.y0) * PONTOS_POR_PIXEL;
  const natural = fonte.widthOfTextAtSize(texto, tamanho);
  folha.pushOperators(
    setCharacterSqueeze((100 * (caixa.x1 - caixa.x0) * PONTOS_POR_PIXEL) / natural),
  );
  folha.drawText(texto, {
    x: caixa.x0 * PONTOS_POR_PIXEL,
    y: (altura - caixa.y1) * PONTOS_POR_PIXEL,
    size: tamanho,
  });
}

/**
 * ⚠️ As páginas num PDF com texto: cada palavra na sua caixa, como o pdf.js a vai ler. Dá erro sem
 * páginas ou com um carácter que a Courier do PDF não tem (fora do Latin-1 e do euro).
 */
export async function pdfComTexto(paginas: readonly PaginaFicticia[]): Promise<Uint8Array> {
  const documento = await novoDocumento(paginas);
  const fonte = await documento.embedFont(StandardFonts.Courier);
  for (const pagina of paginas) {
    const folha = documento.addPage(tamanhoDe(pagina));
    // Uma só vez por página: cada `font` no drawText juntava outra entrada aos recursos dela.
    folha.setFont(fonte);
    for (const palavra of pagina.palavras) escreverPalavra(folha, fonte, palavra, pagina.altura);
  }
  return documento.save();
}

const cinzento = (tom: number): string => `rgb(${tom}, ${tom}, ${tom})`;

/** A página impressa: o fundo e as palavras, cada uma esticada à largura da sua caixa. */
function imprimir(pagina: PaginaFicticia, ruido: RuidoDaDigitalizacao): Canvas {
  const canvas = createCanvas(pagina.largura, pagina.altura);
  const contexto = canvas.getContext('2d');
  contexto.fillStyle = cinzento(ruido.fundo);
  contexto.fillRect(0, 0, canvas.width, canvas.height);
  contexto.fillStyle = cinzento(ruido.tinta);
  for (const { texto, caixa } of pagina.palavras) {
    const altura = caixa.y1 - caixa.y0;
    contexto.font = `${altura}px monospace`;
    const medida = contexto.measureText(texto).width;
    contexto.save();
    // A linha de base um quinto acima do fundo da caixa, para as letras com perna (p, g) caberem.
    contexto.translate(caixa.x0, caixa.y1 - altura / 5);
    if (medida > 0) contexto.scale((caixa.x1 - caixa.x0) / medida, 1);
    contexto.fillText(texto, 0, 0);
    contexto.restore();
  }
  return canvas;
}

/** A página digitalizada: a impressa, rodada à volta do centro e desfocada, num JPEG. */
function digitalizar(pagina: PaginaFicticia, ruido: RuidoDaDigitalizacao): Promise<Uint8Array> {
  const impressa = imprimir(pagina, ruido);
  const canvas = createCanvas(pagina.largura, pagina.altura);
  const contexto = canvas.getContext('2d');
  // Os cantos que a rotação descobre ficam da cor do papel.
  contexto.fillStyle = cinzento(ruido.fundo);
  contexto.fillRect(0, 0, canvas.width, canvas.height);
  contexto.translate(canvas.width / 2, canvas.height / 2);
  contexto.rotate((ruido.rotacao * Math.PI) / 180);
  contexto.translate(-canvas.width / 2, -canvas.height / 2);
  contexto.filter = `blur(${ruido.desfoque}px)`;
  contexto.drawImage(impressa, 0, 0);
  return canvas.encode('jpeg', DIGITALIZACAO.qualidadeJpeg);
}

/**
 * ⚠️ As páginas num PDF digitalizado: cada uma numa imagem (JPEG, a 200 ppp) com o ruído de uma
 * digitalização tirado da semente, sem camada de texto. Dá erro sem páginas.
 */
export async function pdfDigitalizado(
  paginas: readonly PaginaFicticia[],
  opcoes: OpcoesDigitalizacao,
): Promise<Uint8Array> {
  const documento = await novoDocumento(paginas);
  const aleatorio = criarAleatorio(opcoes.semente).derivar('digitalizacao');
  for (const pagina of paginas) {
    const ruido = ruidoDaDigitalizacao(aleatorio.derivar(`pagina#${pagina.numero}`));
    const imagem = await documento.embedJpg(await digitalizar(pagina, ruido));
    const [largura, altura] = tamanhoDe(pagina);
    documento
      .addPage([largura, altura])
      .drawImage(imagem, { x: 0, y: 0, width: largura, height: altura });
  }
  return documento.save();
}
