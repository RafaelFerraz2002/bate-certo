// Portado da app Gabinete 1.10.30: app/template.html (textLines, sem a chamada a
// pdfjsLib.Util.transform) e app/parser.js (prepLines). Mudanças: funções puras que recebem os itens
// de texto já transformados (a extração do PDF e o OCR são outros tickets); tolerâncias com nome,
// num só objeto; tipos readonly; sem estado global e sem alterar a página recebida. Desvio (erro da
// app; #128): o negrito desenhado duas vezes compara-se também com os pedaços já colados que a
// palavra sobrepõe (começa antes do meio deles), e não só com as palavras já juntas (com «Transfer»
// e duas cópias de «ência», a app dava «Transferência ência»). Desvio (erro da app; #128): a caixa
// de dois pedaços colados fica com o fundo mais baixo dos dois, e não com o do 1.º (com um acento à
// parte antes da letra, como o OCR o dá muitas vezes, a app usava o fundo do acento como linha de base).
//
// O primeiro passo do leitor de extratos em PDF (#74): o texto da página (do PDF ou do OCR) passa a
// palavras com a sua caixa, agrupadas em linhas, e depois a linhas limpas (sem o negrito desenhado
// duas vezes, com os pedaços colados juntos).

/**
 * ⚠️ Tolerâncias provisórias da leitura das linhas, copiadas da app Gabinete 1.10.30 (app/template.html,
 * textLines; app/parser.js, prepLines), afinadas lá com extratos reais que não vêm para o Bate Certo.
 * São frações da altura da palavra (a altura da linha, no caso da altura mínima, está em píxeis).
 */
export const TOLERANCIAS_LINHAS = Object.freeze({
  /**
   * A largura da página em píxeis, na escala em que a app lê os PDF: quem extrai o texto põe a página
   * nesta largura, para as tolerâncias em fração da largura valerem o mesmo em todos os extratos.
   */
  larguraDaPagina: 1656,
  /** Uma palavra entra na linha anterior se a linha de base distar menos de 0,5 × a sua altura. */
  mesmaLinha: 0.5,
  /** Negrito desenhado duas vezes: o mesmo texto a menos de 0,4 × altura em x0 e em y0. */
  negritoDuplicado: 0.4,
  /**
   * Pedaços colados (por exemplo, um acento separado pelo pdf.js): juntam-se se a distância entre o
   * fim de um e o início do outro estiver entre −0,5 e 0,1 × altura (exclusive)…
   */
  coladaMinimo: -0.5,
  coladaMaximo: 0.1,
  /** … e as linhas de base distarem menos de 0,5 × altura. */
  mesmaBase: 0.5,
  /** A altura da linha é a mediana das alturas das palavras, no mínimo 10 píxeis. */
  alturaMinimaDaLinha: 10,
});

/** O retângulo de uma palavra: canto superior esquerdo (x0, y0) e inferior direito (x1, y1). */
export interface Caixa {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface Palavra {
  readonly texto: string;
  readonly caixa: Caixa;
  /** A confiança do OCR, de 0 a 100 (100 num PDF com texto). */
  readonly confianca: number;
}

export interface Linha {
  /** Da esquerda para a direita. */
  readonly palavras: readonly Palavra[];
  /** O topo e o fundo da linha (o menor y0 e o maior y1 das palavras). */
  readonly y0: number;
  readonly y1: number;
  /** A altura típica da linha: a mediana das alturas das palavras, no mínimo 10. */
  readonly altura: number;
  /** As palavras separadas por um espaço. */
  readonly texto: string;
}

export interface PaginaLida {
  readonly largura: number;
  readonly numero: number;
  /** De cima para baixo. */
  readonly linhas: readonly Linha[];
}

/** Um pedaço de texto da página, já na escala da página (o que o pdf.js ou o OCR devolvem). */
export interface ItemDeTexto {
  readonly texto: string;
  /** O x do início do texto. */
  readonly x: number;
  /** A linha de base (o fundo do texto). */
  readonly y: number;
  readonly altura: number;
  readonly largura: number;
  /** A confiança do OCR, de 0 a 100; em falta, 100. */
  readonly confianca?: number;
}

const CONFIANCA_SEM_OCR = 100;

/** A altura da caixa de uma palavra. */
export const alturaDe = (palavra: Palavra): number => palavra.caixa.y1 - palavra.caixa.y0;

const porX = (a: Palavra, b: Palavra): number => a.caixa.x0 - b.caixa.x0;

/** Uma linha com as palavras dadas, pela ordem dada: o topo, o fundo, a altura e o texto. */
export function criarLinha(palavras: readonly Palavra[]): Linha {
  const alturas = palavras.map(alturaDe).sort((a, b) => a - b);
  const mediana = alturas[Math.floor(alturas.length / 2)] ?? 0;
  return {
    palavras,
    y0: Math.min(...palavras.map((p) => p.caixa.y0)),
    y1: Math.max(...palavras.map((p) => p.caixa.y1)),
    altura: Math.max(TOLERANCIAS_LINHAS.alturaMinimaDaLinha, mediana),
    texto: palavras.map((p) => p.texto).join(' '),
  };
}

/** As palavras de um item: o x de cada uma é proporcional à sua posição no texto. */
function palavrasDoItem(item: ItemDeTexto): Palavra[] {
  const caracteres = item.texto.length;
  return [...item.texto.matchAll(/\S+/g)].map(({ 0: texto, index }) => ({
    texto,
    caixa: {
      x0: item.x + (item.largura * index) / caracteres,
      y0: item.y - item.altura,
      x1: item.x + (item.largura * (index + texto.length)) / caracteres,
      y1: item.y,
    },
    confianca: item.confianca ?? CONFIANCA_SEM_OCR,
  }));
}

/**
 * Divide os itens em palavras e agrupa-as em linhas: de cima para baixo, uma palavra entra na linha
 * anterior se a sua linha de base estiver perto da da primeira palavra dessa linha.
 */
export function agruparEmLinhas(itens: readonly ItemDeTexto[]): Linha[] {
  const palavras = itens
    .flatMap(palavrasDoItem)
    .sort((a, b) => a.caixa.y1 - b.caixa.y1 || porX(a, b));
  const grupos: { base: number; palavras: Palavra[] }[] = [];
  for (const palavra of palavras) {
    const atual = grupos.at(-1);
    const limite = alturaDe(palavra) * TOLERANCIAS_LINHAS.mesmaLinha;
    if (atual && Math.abs(atual.base - palavra.caixa.y1) < limite) atual.palavras.push(palavra);
    else grupos.push({ base: palavra.caixa.y1, palavras: [palavra] });
  }
  return grupos.map((grupo) => criarLinha(grupo.palavras.sort(porX)));
}

/** O mesmo texto quase no mesmo sítio: o negrito que o PDF desenha duas vezes. */
function eNegritoRepetido(ja: readonly Palavra[], palavra: Palavra): boolean {
  const limite = alturaDe(palavra) * TOLERANCIAS_LINHAS.negritoDuplicado;
  return ja.some(
    (outra) =>
      outra.texto === palavra.texto &&
      Math.abs(outra.caixa.x0 - palavra.caixa.x0) < limite &&
      Math.abs(outra.caixa.y0 - palavra.caixa.y0) < limite,
  );
}

/** A palavra começa onde a anterior acaba, na mesma linha de base. */
function estaColada(anterior: Palavra, palavra: Palavra): boolean {
  const altura = alturaDe(palavra);
  const distancia = palavra.caixa.x0 - anterior.caixa.x1;
  return (
    distancia < altura * TOLERANCIAS_LINHAS.coladaMaximo &&
    distancia > altura * TOLERANCIAS_LINHAS.coladaMinimo &&
    Math.abs(palavra.caixa.y1 - anterior.caixa.y1) < altura * TOLERANCIAS_LINHAS.mesmaBase
  );
}

/**
 * Junta dois pedaços: o texto seguido, a confiança menor e a caixa dos dois, com o fundo mais baixo
 * (um acento à parte, por cima da letra, não sobe a linha de base da palavra).
 */
const juntar = (anterior: Palavra, palavra: Palavra): Palavra => ({
  texto: anterior.texto + palavra.texto,
  caixa: {
    x0: anterior.caixa.x0,
    y0: Math.min(anterior.caixa.y0, palavra.caixa.y0),
    x1: Math.max(anterior.caixa.x1, palavra.caixa.x1),
    y1: Math.max(anterior.caixa.y1, palavra.caixa.y1),
  },
  confianca: Math.min(anterior.confianca, palavra.confianca),
});

function limparPalavras(palavras: readonly Palavra[]): Palavra[] {
  const limpas: Palavra[] = [];
  /** Os pedaços que ficaram, antes de se juntarem: o negrito repetido compara-se também com eles. */
  const pedacos: Palavra[] = [];
  const ordenadas = palavras
    .filter((p) => p.texto.trim() !== '')
    .map((p) => ({ ...p, texto: p.texto.trim() }))
    .sort(porX);
  for (const palavra of ordenadas) {
    const anterior = limpas.at(-1);
    // Entre os pedaços, só os que a palavra sobrepõe: duas letras iguais seguidas («rr») não são negrito.
    const sobrepostos = pedacos.filter((p) => palavra.caixa.x0 < (p.caixa.x0 + p.caixa.x1) / 2);
    if (eNegritoRepetido(limpas, palavra) || eNegritoRepetido(sobrepostos, palavra)) continue;
    pedacos.push(palavra);
    if (anterior && estaColada(anterior, palavra))
      limpas[limpas.length - 1] = juntar(anterior, palavra);
    else limpas.push(palavra);
  }
  return limpas;
}

/** O texto de todas as páginas, uma linha do texto por linha lida (para os metadados). */
export const textoDasPaginas = (paginas: readonly PaginaLida[]): string =>
  paginas.map((p) => p.linhas.map((l) => l.texto).join('\n')).join('\n');

/**
 * Limpa as linhas da página: tira as palavras vazias e o negrito desenhado duas vezes, junta os
 * pedaços colados e recalcula o topo, o fundo e a altura de cada linha. Devolve uma página nova.
 */
export function limparLinhas(pagina: PaginaLida): PaginaLida {
  const linhas = pagina.linhas
    .map((linha) => limparPalavras(linha.palavras))
    .filter((palavras) => palavras.length > 0)
    .map(criarLinha)
    .sort((a, b) => a.y0 - b.y0);
  return { ...pagina, linhas };
}
