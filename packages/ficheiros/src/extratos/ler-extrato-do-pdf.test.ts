import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  criarGerador,
  type OpcoesExtrato,
  type PaginaFicticia,
  type PalavraFicticia,
} from '@bate-certo/dados-ficticios';
import { describe, expect, it } from 'vitest';

import { escreverPdf, type PaginaNoPdf } from '../../testes/pdf-minimo.ts';
import { ErroDatasExtrato } from './datas.ts';
import { ErroExtratoSemMovimentos } from './ler-extrato.ts';
import { desenharPagina, lerExtratoDoPdf } from './ler-extrato-do-pdf.ts';
import { agruparEmLinhas, type ItemDeTexto, type PaginaLida } from './linhas.ts';
import type { ImagemDaPagina, Ocr } from './ocr.ts';
import { comPdf } from './texto-do-pdf.ts';

// PDFs fictícios escritos no teste (testes/pdf-minimo.ts) a partir das páginas do gerador (#63). O
// OCR é a fingir: devolve as páginas do gerador e regista as imagens que recebeu. O OCR a sério, com
// o modelo, está no ocr.lento.test.ts.

const REFERENCIA = join(import.meta.dirname, 'referencia');
const SEMENTE_COM_CREDITOS = 16;
const PAGINA = { largura: 1656, altura: 2339 } as const;

function paginasDoGerador(
  extrato: OpcoesExtrato = { movimentos: 12 },
  movimentosPorPagina?: number,
): readonly PaginaFicticia[] {
  const gerador = criarGerador(SEMENTE_COM_CREDITOS);
  const [conta] = gerador.gabinetes()[0]?.empresas[0]?.contas ?? [];
  if (!conta) throw new Error('O gerador devia dar uma conta.');
  return gerador.paginas(gerador.extrato(conta, extrato), {
    layout: 'debito-credito',
    ...(movimentosPorPagina && { movimentosPorPagina }),
  });
}

const itemDe = (p: PalavraFicticia): ItemDeTexto => ({
  texto: p.texto,
  x: p.caixa.x0,
  y: p.caixa.y1,
  altura: p.caixa.y1 - p.caixa.y0,
  largura: p.caixa.x1 - p.caixa.x0,
  confianca: p.confianca * 100,
});

/** As páginas do gerador como o OCR as daria. */
const comoOcr = (paginas: readonly PaginaFicticia[]): PaginaLida[] =>
  paginas.map((p) => ({
    largura: p.largura,
    numero: p.numero,
    linhas: agruparEmLinhas(p.palavras.map(itemDe)),
  }));

const comTexto = (paginas: readonly PaginaFicticia[]): PaginaNoPdf[] =>
  paginas.map((p) => ({
    ...PAGINA,
    palavras: p.palavras.map((w) => ({ texto: w.texto, ...w.caixa })),
  }));

/** Uma digitalização: só uma imagem cinzenta, sem texto. */
const DIGITALIZADA: PaginaNoPdf = {
  ...PAGINA,
  imagem: { cinzento: Uint8Array.from([255, 0, 0, 255]), largura: 2, altura: 2 },
};

/** O OCR a fingir: dá as páginas pedidas, pela ordem, e guarda as imagens recebidas. */
function ocrAFingir(paginas: readonly PaginaLida[]): Ocr & {
  readonly imagens: ImagemDaPagina[];
  readonly numeros: number[];
} {
  const imagens: ImagemDaPagina[] = [];
  const numeros: number[] = [];
  return {
    imagens,
    numeros,
    ocrDaPagina(imagem, numero = 1) {
      imagens.push(imagem);
      numeros.push(numero);
      const pagina = paginas[numero - 1] ?? { largura: imagem.largura, numero, linhas: [] };
      return Promise.resolve({ ...pagina, numero });
    },
    terminar: () => Promise.resolve(),
  };
}

const emJson = (valor: unknown): unknown => JSON.parse(JSON.stringify(valor));
const referencia = (nome: string): unknown =>
  JSON.parse(readFileSync(join(REFERENCIA, `${nome}.json`), 'utf8'));

const PNG = [0x89, 0x50, 0x4e, 0x47];

describe('desenharPagina: a página do PDF em imagem, com o @napi-rs/canvas', () => {
  it.each([1656, 2480])('com %i píxeis de largura, em PNG, na proporção da página', async (l) => {
    const bytes = escreverPdf([DIGITALIZADA]);
    const imagem = await comPdf(bytes, async (d) => desenharPagina(await d.getPage(1), l));
    expect(imagem.largura).toBe(l);
    expect(imagem.altura).toBe(Math.round((l * 2339) / 1656));
    expect([...imagem.png.subarray(0, 4)]).toEqual(PNG);
  });
});

describe('lerExtratoDoPdf: texto, OCR ou texto + OCR', () => {
  it('um PDF com texto bom: fica o texto, sem OCR', async () => {
    const ocr = ocrAFingir([]);
    const leitura = await lerExtratoDoPdf(escreverPdf(comTexto(paginasDoGerador())), { ocr });
    expect(leitura.modo).toBe('texto');
    expect(emJson(leitura.extrato)).toEqual(referencia('debito-credito'));
    expect(ocr.imagens).toEqual([]);
  });

  it('um PDF digitalizado: OCR de cada página, desenhada com 1656 píxeis', async () => {
    const paginas = paginasDoGerador({ movimentos: 24 }, 12);
    expect(paginas).toHaveLength(2);
    const ocr = ocrAFingir(comoOcr(paginas));
    const leitura = await lerExtratoDoPdf(escreverPdf([DIGITALIZADA, DIGITALIZADA]), { ocr });
    expect(leitura.modo).toBe('ocr');
    expect(ocr.numeros).toEqual([1, 2]);
    expect(ocr.imagens.map((i) => i.largura)).toEqual([1656, 1656]);
    // Os movimentos das duas páginas, todos.
    expect(leitura.extrato.movimentos).toHaveLength(24);
    expect(new Set(leitura.extrato.movimentos.map((m) => m.posicao?.pagina))).toEqual(
      new Set([1, 2]),
    );
  });

  it('o texto com perdas (o IBAN não se lê): OCR com 2480 píxeis, e o OCR completa o texto', async () => {
    const paginas = paginasDoGerador();
    // O IBAN do texto perde algarismos (como um PDF com caracteres que o pdf.js não mapeia).
    const semIban = paginas.map((p) => ({
      ...p,
      palavras: p.palavras.map((w) => (/^PT50/.test(w.texto) ? { ...w, texto: 'PT50' } : w)),
    }));
    const ocr = ocrAFingir(comoOcr(paginas));
    const leitura = await lerExtratoDoPdf(escreverPdf(comTexto(semIban)), { ocr });
    expect(leitura.modo).toBe('texto-e-ocr');
    expect(ocr.imagens.map((i) => i.largura)).toEqual([2480]);
    const doTexto = referencia('debito-credito') as { metadados: { iban: string } };
    expect(leitura.extrato.metadados.iban).toBe(doTexto.metadados.iban);
  });

  it('pouco texto numa página (até 50 caracteres): essa página desenha-se com 1656', async () => {
    const paginas = paginasDoGerador();
    const ocr = ocrAFingir(comoOcr(paginas));
    const poucoTexto: PaginaNoPdf = {
      ...DIGITALIZADA,
      palavras: [{ texto: 'x'.repeat(50), x0: 80, x1: 780, y0: 100, y1: 130 }],
    };
    const leitura = await lerExtratoDoPdf(escreverPdf([poucoTexto]), { ocr });
    expect(ocr.imagens.map((i) => i.largura)).toEqual([1656]);
    expect(leitura.modo).toBe('ocr');
  });

  it('sem movimentos no texto nem no OCR: dá o erro do leitor', async () => {
    const ocr = ocrAFingir([]);
    await expect(lerExtratoDoPdf(escreverPdf([DIGITALIZADA]), { ocr })).rejects.toThrow(
      ErroExtratoSemMovimentos,
    );
  });

  it('passa as opções da leitura (o ano por omissão) ao texto e ao OCR', async () => {
    // As datas sem o ano (DD-MM) e sem o período do cabeçalho.
    const semAno = paginasDoGerador().map((p) => ({
      ...p,
      palavras: p.palavras
        .map((w) => ({ ...w, texto: w.texto.replace(/^(\d\d-\d\d)-\d{4}$/, '$1') }))
        .filter((w) => !/\d{4}/.test(w.texto)),
    }));
    const ocr = ocrAFingir(comoOcr(semAno));
    const leitura = await lerExtratoDoPdf(escreverPdf([DIGITALIZADA]), {
      ocr,
      anoPorOmissao: 2026,
    });
    expect(leitura.extrato.movimentos.every((m) => m.dataLancamento.ano === 2026)).toBe(true);
    // Sem o ano por omissão, o erro das datas da leitura do OCR passa a quem chama.
    await expect(
      lerExtratoDoPdf(escreverPdf([DIGITALIZADA]), { ocr: ocrAFingir(comoOcr(semAno)) }),
    ).rejects.toThrow(ErroDatasExtrato);
  });
});
