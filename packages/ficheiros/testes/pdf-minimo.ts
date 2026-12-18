// Um escritor mínimo de PDF, só para os testes (#82): páginas com palavras em posições fixas, na
// fonte padrão Courier (sem fontes embutidas), e páginas só com uma imagem (uma digitalização).
// Rejeitada uma biblioteca de escrita de PDF em `devDependencies`: só serviria para os testes, e o
// PDF de que precisam é simples. Os PDFs das páginas do gerador nos formatos dos bancos vêm do
// `@bate-certo/dados-ficticios` (`pdfComTexto` e `pdfDigitalizado`, com o pdf-lib; #184). As posições vêm em píxeis da página do leitor (1656 de largura,
// como as páginas do gerador de dados fictícios) e passam a pontos do PDF com uma escala exata.

/** Os píxeis do leitor por ponto do PDF: 2 dá uma página de 828 pt, perto de uma A4, sem arredondar. */
const ESCALA = 2;
/** Na Courier, cada carácter tem 0,6 da altura da letra de largura. */
const LARGURA_COURIER = 0.6;

/** Uma palavra na página, em píxeis: começa em `x0`, assenta em `y1` (a linha de base). */
export interface PalavraNoPdf {
  readonly texto: string;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/**
 * Uma imagem que ocupa a página toda (`largura` × `altura` píxeis da imagem): um JPEG, ou os píxeis
 * em tons de cinzento, um byte por píxel, sem compressão.
 */
export type ImagemNoPdf =
  | { readonly jpeg: Uint8Array; readonly largura: number; readonly altura: number }
  | { readonly cinzento: Uint8Array; readonly largura: number; readonly altura: number };

export interface PaginaNoPdf {
  /** Em píxeis do leitor. */
  readonly largura: number;
  readonly altura: number;
  readonly palavras?: readonly PalavraNoPdf[];
  readonly imagem?: ImagemNoPdf;
}

/** O texto na codificação WinAnsi da fonte padrão: o Latin-1, mais o euro. */
function winAnsi(texto: string): number[] {
  return [...texto].map((c) => {
    if (c === '€') return 0x80;
    const codigo = c.codePointAt(0) ?? 0;
    if (codigo < 0x20 || codigo > 0xff || (codigo >= 0x7f && codigo < 0xa0)) {
      throw new RangeError(`O escritor mínimo de PDF não escreve o carácter ${JSON.stringify(c)}.`);
    }
    return codigo;
  });
}

/** Uma cadeia do PDF entre parênteses, com `\`, `(` e `)` escapados. */
function cadeia(texto: string): number[] {
  const bytes: number[] = [0x28];
  for (const b of winAnsi(texto)) {
    if (b === 0x5c || b === 0x28 || b === 0x29) bytes.push(0x5c);
    bytes.push(b);
  }
  bytes.push(0x29);
  return bytes;
}

const ascii = (texto: string): number[] => [...texto].map((c) => c.charCodeAt(0));

/** Os bytes das partes, uns a seguir aos outros (sem espalhar arrays grandes, como uma imagem). */
function juntar(...partes: readonly ArrayLike<number>[]): Uint8Array {
  const bytes = new Uint8Array(partes.reduce((soma, p) => soma + p.length, 0));
  let posicao = 0;
  for (const parte of partes) {
    bytes.set(parte, posicao);
    posicao += parte.length;
  }
  return bytes;
}

/** O conteúdo de uma página com palavras: cada uma no seu sítio, esticada à largura da caixa. */
function conteudoDasPalavras(pagina: PaginaNoPdf): number[] {
  const alturaPt = pagina.altura / ESCALA;
  const bytes: number[] = [];
  for (const p of pagina.palavras ?? []) {
    const tamanho = (p.y1 - p.y0) / ESCALA;
    const larguraPt = (p.x1 - p.x0) / ESCALA;
    const esticar = (100 * larguraPt) / (LARGURA_COURIER * tamanho * p.texto.length);
    const x = p.x0 / ESCALA;
    const y = alturaPt - p.y1 / ESCALA;
    bytes.push(
      ...ascii(`BT /F1 ${tamanho} Tf ${esticar} Tz 1 0 0 1 ${x} ${y} Tm `),
      ...cadeia(p.texto),
      ...ascii(' Tj ET\n'),
    );
  }
  return bytes;
}

/**
 * Escreve um PDF com as páginas dadas. Cada página pode ter palavras (texto que o pdf.js extrai) e
 * uma imagem por baixo, a ocupar a página toda.
 */
export function escreverPdf(paginas: readonly PaginaNoPdf[]): Uint8Array {
  const objetos: Uint8Array[] = [];
  const novo = (corpo: ArrayLike<number>): number => objetos.push(juntar(corpo));
  const catalogo = novo([]);
  const arvore = novo([]);
  const fonte = novo(
    ascii('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>'),
  );
  const filhos: number[] = [];
  for (const pagina of paginas) {
    const largura = pagina.largura / ESCALA;
    const altura = pagina.altura / ESCALA;
    let conteudo: number[] = [];
    let recursos = `/Font << /F1 ${fonte} 0 R >>`;
    if (pagina.imagem) {
      const { largura: w, altura: h } = pagina.imagem;
      const [dados, formato] =
        'jpeg' in pagina.imagem
          ? [pagina.imagem.jpeg, '/ColorSpace /DeviceRGB /Filter /DCTDecode']
          : [pagina.imagem.cinzento, '/ColorSpace /DeviceGray'];
      const imagem = novo(
        juntar(
          ascii(
            `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} ${formato} ` +
              `/BitsPerComponent 8 /Length ${dados.length} >>\nstream\n`,
          ),
          dados,
          ascii('\nendstream'),
        ),
      );
      recursos += ` /XObject << /Im1 ${imagem} 0 R >>`;
      conteudo = ascii(`q ${largura} 0 0 ${altura} 0 0 cm /Im1 Do Q\n`);
    }
    conteudo = [...conteudo, ...conteudoDasPalavras(pagina)];
    const fluxo = novo([
      ...ascii(`<< /Length ${conteudo.length} >>\nstream\n`),
      ...conteudo,
      ...ascii('\nendstream'),
    ]);
    filhos.push(
      novo(
        ascii(
          `<< /Type /Page /Parent ${arvore} 0 R /MediaBox [0 0 ${largura} ${altura}] ` +
            `/Resources << ${recursos} >> /Contents ${fluxo} 0 R >>`,
        ),
      ),
    );
  }
  objetos[catalogo - 1] = juntar(ascii(`<< /Type /Catalog /Pages ${arvore} 0 R >>`));
  objetos[arvore - 1] = juntar(
    ascii(
      `<< /Type /Pages /Kids [${filhos.map((f) => `${f} 0 R`).join(' ')}] /Count ${filhos.length} >>`,
    ),
  );

  const partes: ArrayLike<number>[] = [ascii('%PDF-1.4\n')];
  let tamanho = partes[0]?.length ?? 0;
  const posicoes: number[] = [];
  objetos.forEach((corpo, i) => {
    posicoes.push(tamanho);
    const objeto = juntar(ascii(`${i + 1} 0 obj\n`), corpo, ascii('\nendobj\n'));
    partes.push(objeto);
    tamanho += objeto.length;
  });
  partes.push(
    ascii(`xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`),
    ...posicoes.map((p) => ascii(`${p.toString().padStart(10, '0')} 00000 n \n`)),
    ascii(
      `trailer\n<< /Size ${objetos.length + 1} /Root ${catalogo} 0 R >>\nstartxref\n${tamanho}\n%%EOF\n`,
    ),
  );
  return juntar(...partes);
}
