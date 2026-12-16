import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  criarGerador,
  type LayoutExtrato,
  type OpcoesExtrato,
  type PaginaFicticia,
} from '@bate-certo/dados-ficticios';
import { describe, expect, it } from 'vitest';

import { escreverPdf } from '../../testes/pdf-minimo.ts';
import { ErroDatasExtrato } from './datas.ts';
import { lerExtratoDePaginas, type ExtratoLidoDoPdf } from './ler-extrato.ts';
import { agruparEmLinhas, type ItemDeTexto } from './linhas.ts';
import {
  ESCOLHA_DO_MODO,
  escolherModo,
  extrairTextoDoPdf,
  itensDoTexto,
  modoDaLeitura,
  temTextoBastante,
  type PaginaDoPdf,
} from './texto-do-pdf.ts';

// PDFs fictícios, escritos no próprio teste (testes/pdf-minimo.ts) a partir das páginas do gerador
// (#63), com a semente fixa. Os montantes estão em cêntimos.

const REFERENCIA = join(import.meta.dirname, 'referencia');

/** A semente do `ler-extrato.test.ts`: cada página tem créditos bastantes para a coluna C existir. */
const SEMENTE_COM_CREDITOS = 16;

interface Caso {
  readonly nome: string;
  readonly layout: LayoutExtrato;
  readonly extrato: OpcoesExtrato;
  readonly movimentosPorPagina?: number;
}

/** Dois dos ficheiros de referência do #81: uma página e várias. */
const CASOS: readonly Caso[] = [
  { nome: 'debito-credito', layout: 'debito-credito', extrato: { movimentos: 12 } },
  {
    nome: 'varias-paginas',
    layout: 'debito-credito',
    extrato: { movimentos: 24 },
    movimentosPorPagina: 8,
  },
];

function paginasDoGerador(caso: Caso): readonly PaginaFicticia[] {
  const gerador = criarGerador(SEMENTE_COM_CREDITOS);
  const [conta] = gerador.gabinetes()[0]?.empresas[0]?.contas ?? [];
  if (!conta) throw new Error('O gerador devia dar uma conta.');
  return gerador.paginas(gerador.extrato(conta, caso.extrato), {
    layout: caso.layout,
    ...(caso.movimentosPorPagina && { movimentosPorPagina: caso.movimentosPorPagina }),
  });
}

/** As páginas do gerador escritas num PDF com texto. */
const pdfDe = (paginas: readonly PaginaFicticia[]): Uint8Array =>
  escreverPdf(
    paginas.map((p) => ({
      largura: p.largura,
      altura: p.altura,
      palavras: p.palavras.map((w) => ({ texto: w.texto, ...w.caixa })),
    })),
  );

const emJson = (extrato: unknown): unknown => JSON.parse(JSON.stringify(extrato));

const referencia = (nome: string): unknown =>
  JSON.parse(readFileSync(join(REFERENCIA, `${nome}.json`), 'utf8'));

/** Uma palavra feita à mão, numa linha de 30 píxeis de altura (14 por carácter). */
const palavra = (texto: string, x0: number, y1: number) => ({
  texto,
  x0,
  x1: x0 + texto.length * 14,
  y0: y1 - 30,
  y1,
});

const PAGINA = { largura: 1656, altura: 2339 } as const;

/** Uma digitalização: uma imagem cinzenta de 2 × 2 píxeis, sem texto nenhum. */
const DIGITALIZACAO = { cinzento: Uint8Array.from([255, 0, 0, 255]), largura: 2, altura: 2 };

describe('itensDoTexto: a transformação de cada item, como a app', () => {
  // A página de 828 × 1169,5 pt na largura do leitor (escala 2), com o y virado para baixo.
  const viewport = { transform: [2, 0, 0, -2, 0, 2339], scale: 2 };

  it('x e a linha de base pela transformação, a altura pela hipotenusa e a largura à escala', () => {
    const itens = itensDoTexto(
      [{ str: 'Saldo 1,00', transform: [15, 0, 0, 15, 40, 1000], width: 90 }],
      viewport,
    );
    expect(itens).toEqual<ItemDeTexto[]>([
      { texto: 'Saldo 1,00', x: 80, y: 339, altura: 30, largura: 180 },
    ]);
  });

  it('a altura de um texto rodado é a hipotenusa de c e d', () => {
    const [item] = itensDoTexto([{ str: 'A', transform: [3, 4, -4, 3, 0, 0], width: 1 }], {
      transform: [1, 0, 0, 1, 0, 0],
      scale: 1,
    });
    expect(item?.altura).toBe(5);
  });

  it('deixa de fora os itens vazios ou só com espaços e as marcas de conteúdo', () => {
    const itens = itensDoTexto(
      [
        { str: '', transform: [15, 0, 0, 15, 0, 0], width: 0 },
        { str: '   ', transform: [15, 0, 0, 15, 0, 0], width: 30 },
        { type: 'beginMarkedContent' },
        { str: ' Data ', transform: [15, 0, 0, 15, 0, 0], width: 30 },
      ],
      viewport,
    );
    // O texto fica como veio (com os espaços), para as palavras ficarem no sítio certo.
    expect(itens.map((i) => i.texto)).toEqual([' Data ']);
  });

  it('sem itens, nenhum', () => {
    expect(itensDoTexto([], viewport)).toEqual([]);
  });
});

describe('extrairTextoDoPdf', () => {
  it('cada página na largura do leitor, a contar do 1, com as linhas e os caracteres do texto', async () => {
    const bytes = escreverPdf([
      { ...PAGINA, palavras: [palavra('Saldo', 80, 130), palavra('1.234,56', 1468, 130)] },
      PAGINA,
    ]);
    const paginas = await extrairTextoDoPdf(bytes);
    expect(paginas.map((p) => [p.numero, p.largura, p.caracteres])).toEqual([
      [1, 1656, 13],
      [2, 1656, 0],
    ]);
    expect(paginas[0]?.linhas.map((l) => l.texto)).toEqual(['Saldo 1.234,56']);
    expect(paginas[0]?.linhas[0]?.palavras.map((p) => p.caixa.x0)).toEqual([80, 1468]);
    expect(paginas[0]?.linhas[0]?.palavras[0]?.caixa.y1).toBe(130);
    expect(paginas[1]?.linhas).toEqual([]);
  });

  it('numa página mais pequena, as posições passam à largura do leitor', async () => {
    // Metade da largura: tudo a dobrar.
    const bytes = escreverPdf([
      { largura: 828, altura: 1170, palavras: [palavra('Saldo', 40, 100)] },
    ]);
    const [pagina] = await extrairTextoDoPdf(bytes);
    expect(pagina?.largura).toBe(1656);
    const { x0, y0, y1 } = pagina?.linhas[0]?.palavras[0]?.caixa ?? { x0: 0, y0: 0, y1: 0 };
    expect(x0).toBeCloseTo(80, 6);
    expect(y1).toBeCloseTo(200, 6);
    expect(y1 - y0).toBeCloseTo(60, 6);
  });

  it('os acentos e o euro passam (fonte padrão, WinAnsi)', async () => {
    const bytes = escreverPdf([
      { ...PAGINA, palavras: [palavra('Débito', 80, 130), palavra('€', 400, 130)] },
    ]);
    const [pagina] = await extrairTextoDoPdf(bytes);
    expect(pagina?.linhas[0]?.texto).toBe('Débito €');
  });

  it('um PDF só com imagem (digitalizado) não tem texto', async () => {
    const bytes = escreverPdf([{ ...PAGINA, imagem: DIGITALIZACAO }]);
    const paginas = await extrairTextoDoPdf(bytes);
    expect(paginas).toEqual<PaginaDoPdf[]>([
      { largura: 1656, numero: 1, linhas: [], caracteres: 0 },
    ]);
    expect(escolherModo(paginas)).toEqual({ modo: 'ocr' });
  });

  it('aceita um Buffer do Node (por exemplo, lido do disco), sem o alterar', async () => {
    const bytes = Buffer.from(escreverPdf([{ ...PAGINA, palavras: [palavra('Saldo', 80, 130)] }]));
    const copia = Buffer.from(bytes);
    const [pagina] = await extrairTextoDoPdf(bytes);
    expect(pagina?.linhas[0]?.texto).toBe('Saldo');
    expect(bytes.equals(copia)).toBe(true);
  });

  it('não altera os bytes recebidos', async () => {
    const bytes = escreverPdf([{ ...PAGINA, palavras: [palavra('Saldo', 80, 130)] }]);
    const copia = bytes.slice();
    await extrairTextoDoPdf(bytes);
    expect(bytes).toEqual(copia);
  });

  it('o que não é um PDF dá erro', async () => {
    await expect(extrairTextoDoPdf(new TextEncoder().encode('não sou um PDF'))).rejects.toThrow();
  });
});

describe('extrairTextoDoPdf + lerExtratoDePaginas: PDF fictício com uma tabela de extrato', () => {
  it.each(CASOS)('$nome: dá o extrato do ficheiro de referência (#81)', async (caso) => {
    const paginas = await extrairTextoDoPdf(pdfDe(paginasDoGerador(caso)));
    expect(emJson(lerExtratoDePaginas(paginas))).toEqual(referencia(caso.nome));
  });

  it.each(CASOS)('$nome: escolhe o texto, com o mesmo extrato', async (caso) => {
    const paginas = await extrairTextoDoPdf(pdfDe(paginasDoGerador(caso)));
    const escolha = escolherModo(paginas);
    expect(escolha.modo).toBe('texto');
    expect(escolha.modo === 'texto' && emJson(escolha.extrato)).toEqual(referencia(caso.nome));
  });
});

/** Uma página com os caracteres dados e as linhas de umas palavras feitas à mão. */
function paginaDoPdf(caracteres: number, itens: readonly ItemDeTexto[] = []): PaginaDoPdf {
  return { largura: 1656, numero: 1, linhas: agruparEmLinhas(itens), caracteres };
}

describe('temTextoBastante: mais de 50 caracteres por página, em média (como a app)', () => {
  const { caracteresPorPagina: limite } = ESCOLHA_DO_MODO;

  it.each<[string, number[], boolean]>([
    ['uma página com 50 (a fronteira)', [limite], false],
    ['uma página com 51', [limite + 1], true],
    ['duas páginas com 100 ao todo', [0, 2 * limite], false],
    ['duas páginas com 101 ao todo, numa só', [0, 2 * limite + 1], true],
    ['sem páginas', [], false],
  ])('%s: %s', (_, caracteres, esperado) => {
    expect(temTextoBastante(caracteres.map((c) => paginaDoPdf(c)))).toBe(esperado);
  });
});

describe('modoDaLeitura: o texto chega se tiver movimentos, qualidade > 0,5 e não tiver perdas', () => {
  const leitura = (qualidade: number, textoComPerdas = false): ExtratoLidoDoPdf => ({
    metadados: {},
    movimentos: [],
    avisos: [],
    qualidade,
    textoComPerdas,
  });

  it('qualidade 0,5 (a fronteira): precisa de OCR', () => {
    expect(modoDaLeitura(leitura(ESCOLHA_DO_MODO.qualidadeMinima))).toEqual({ modo: 'ocr' });
  });

  it('qualidade acima de 0,5 e sem perdas: fica o texto', () => {
    const lido = leitura(0.51);
    expect(modoDaLeitura(lido)).toEqual({ modo: 'texto', extrato: lido });
  });

  it('com o texto com perdas: precisa de OCR, que completa a leitura do texto', () => {
    const lido = leitura(1, true);
    expect(modoDaLeitura(lido)).toEqual({ modo: 'ocr', doTexto: lido });
  });

  it('com perdas e qualidade baixa: precisa de OCR, sem a leitura do texto', () => {
    expect(modoDaLeitura(leitura(0.5, true))).toEqual({ modo: 'ocr' });
  });

  it.each([Number.NaN, -0, Number.NEGATIVE_INFINITY])(
    'qualidade %d (não é maior do que 0,5): precisa de OCR, como a app',
    (qualidade) => {
      expect(modoDaLeitura(leitura(qualidade))).toEqual({ modo: 'ocr' });
    },
  );

  it('qualidade 1 (o máximo): fica o texto', () => {
    expect(modoDaLeitura(leitura(1)).modo).toBe('texto');
  });

  it('sem leitura (sem movimentos): precisa de OCR', () => {
    expect(modoDaLeitura(null)).toEqual({ modo: 'ocr' });
  });
});

describe('escolherModo', () => {
  it('com pouco texto, precisa de OCR (sem tentar ler)', () => {
    expect(escolherModo([paginaDoPdf(ESCOLHA_DO_MODO.caracteresPorPagina)])).toEqual({
      modo: 'ocr',
    });
  });

  it('com texto mas sem movimentos: precisa de OCR', () => {
    const item = { texto: 'Um texto qualquer sem tabela', x: 80, y: 130, altura: 30, largura: 392 };
    expect(escolherModo([paginaDoPdf(200, [item])])).toEqual({ modo: 'ocr' });
  });

  it('com as `lidas` (num PDF misto, já com o OCR das páginas sem texto): decide o pouco texto pelas páginas e lê as `lidas`', async () => {
    const [caso] = CASOS;
    if (!caso) throw new Error('Falta o caso.');
    const lidas = await extrairTextoDoPdf(pdfDe(paginasDoGerador(caso)));
    // As páginas do texto sem linhas, mas com texto bastante: lê-se o extrato das `lidas`.
    const escolha = escolherModo([paginaDoPdf(200)], {}, lidas);
    expect(escolha.modo === 'texto' && emJson(escolha.extrato)).toEqual(referencia(caso.nome));
    // Com pouco texto nas páginas, precisa de OCR, mesmo com as `lidas`.
    expect(escolherModo([paginaDoPdf(0)], {}, lidas)).toEqual({ modo: 'ocr' });
  });

  it('sem o ano no extrato e sem `anoPorOmissao`, dá o erro das datas (como a leitura)', async () => {
    const paginas = await extrairTextoDoPdf(
      pdfDe(
        paginasDoGerador({
          nome: 'curtas',
          layout: 'datas-curtas',
          extrato: { movimentos: 6 },
        }).map((p) => ({ ...p, palavras: p.palavras.filter((w) => !/\d{4}/.test(w.texto)) })),
      ),
    );
    expect(() => escolherModo(paginas)).toThrow(ErroDatasExtrato);
    expect(() => escolherModo(paginas, { anoPorOmissao: 2026 })).not.toThrow();
  });
});
