import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { criarAleatorio } from './aleatorio.ts';
import { criarGerador, SEMENTE_DOS_TESTES } from './gerador.ts';
import type { LayoutExtrato, PaginaFicticia } from './paginas.ts';
import {
  DIGITALIZACAO,
  METADADOS_DOS_PDFS,
  PONTOS_POR_PIXEL,
  pdfComTexto,
  pdfDigitalizado,
  ruidoDaDigitalizacao,
} from './pdfs.ts';

// Os PDFs dos extratos fictícios (#184). Aqui confere-se o próprio PDF (com o pdf-lib); a leitura
// pelo extrator do #82 e pelo leitor está no pacote ficheiros (src/extratos/pdfs-ficticios.test.ts).

function paginasDe(layout: LayoutExtrato, movimentos: number, porPagina?: number) {
  const gerador = criarGerador(SEMENTE_DOS_TESTES);
  const [conta] = gerador.gabinetes()[0]?.empresas[0]?.contas ?? [];
  if (!conta) throw new Error('O gerador devia dar uma conta.');
  return gerador.paginas(gerador.extrato(conta, { movimentos }), {
    layout,
    ...(porPagina && { movimentosPorPagina: porPagina }),
  });
}

const paginas = paginasDe('montante-saldo-texto', 10, 4);
const DIA_FIXO = new Date(Date.UTC(2026, 0, 1));

const abrir = (bytes: Uint8Array): Promise<PDFDocument> =>
  PDFDocument.load(bytes, { updateMetadata: false });

/** Os recursos de uma página: as fontes e as imagens que ela usa. */
function recursos(documento: PDFDocument, indice: number) {
  const pagina = documento.getPage(indice);
  const dicionario = pagina.node.Resources();
  const deTipo = (tipo: string) => dicionario?.lookupMaybe(PDFName.of(tipo), PDFDict)?.keys() ?? [];
  return { fontes: deTipo('Font'), imagens: deTipo('XObject') };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('pdfComTexto (#184)', () => {
  it('uma página do PDF por página do extrato, do tamanho de uma A4 a 200 ppp', async () => {
    const documento = await abrir(await pdfComTexto(paginas));
    expect(documento.getPageCount()).toBe(paginas.length);
    for (const [i, pagina] of paginas.entries()) {
      const { width, height } = documento.getPage(i).getSize();
      expect(width).toBeCloseTo(pagina.largura * PONTOS_POR_PIXEL, 6);
      expect(height).toBeCloseTo(pagina.altura * PONTOS_POR_PIXEL, 6);
      expect(recursos(documento, i).fontes).toHaveLength(1);
      expect(recursos(documento, i).imagens).toHaveLength(0);
    }
  });

  it('os metadados são fixos, e não os do relógio', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(Date.UTC(2031, 5, 15)) });
    const documento = await abrir(await pdfComTexto(paginas));
    expect(documento.getProducer()).toBe(METADADOS_DOS_PDFS.produtor);
    expect(documento.getCreator()).toBe(METADADOS_DOS_PDFS.produtor);
    expect(documento.getCreationDate()?.getTime()).toBe(METADADOS_DOS_PDFS.data);
    expect(documento.getModificationDate()?.getTime()).toBe(METADADOS_DOS_PDFS.data);
  });

  it('o mesmo extrato dá sempre os mesmos bytes, mesmo com o relógio noutro dia', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: DIA_FIXO });
    const antes = await pdfComTexto(paginas);
    vi.setSystemTime(new Date(Date.UTC(2030, 11, 31, 23, 59, 59)));
    expect(await pdfComTexto(paginas)).toEqual(antes);
    expect(await pdfComTexto(paginasDe('montante-saldo-texto', 11, 4))).not.toEqual(antes);
  });

  it('um extrato sem movimentos dá um PDF de uma página', async () => {
    const documento = await abrir(await pdfComTexto(paginasDe('debito-credito-valor', 0)));
    expect(documento.getPageCount()).toBe(1);
  });

  it('sem páginas, dá erro', async () => {
    await expect(pdfComTexto([])).rejects.toThrow(RangeError);
  });

  it('uma palavra com um carácter fora da codificação da fonte dá erro', async () => {
    const [primeira] = paginas;
    const palavra = { ...primeira!.palavras[0]!, texto: 'Ω' };
    const estranha: PaginaFicticia = { ...primeira!, palavras: [palavra] };
    await expect(pdfComTexto([estranha])).rejects.toThrow();
  });
});

describe('ruidoDaDigitalizacao (#184)', () => {
  const ruidos = Array.from({ length: 300 }, (_, i) => ruidoDaDigitalizacao(criarAleatorio(i)));

  it('roda até 1°, para os dois lados, e nunca exatamente 0', () => {
    for (const { rotacao } of ruidos) {
      expect(Math.abs(rotacao)).toBeLessThanOrEqual(DIGITALIZACAO.rotacaoMaxima);
      expect(rotacao).not.toBe(0);
    }
    expect(ruidos.some((r) => r.rotacao < -0.5)).toBe(true);
    expect(ruidos.some((r) => r.rotacao > 0.5)).toBe(true);
  });

  it('um desfoque leve e tons de cinzento: o fundo claro e a tinta escura', () => {
    for (const { desfoque, fundo, tinta } of ruidos) {
      expect(desfoque).toBeGreaterThanOrEqual(DIGITALIZACAO.desfoque.minimo);
      expect(desfoque).toBeLessThanOrEqual(DIGITALIZACAO.desfoque.maximo);
      expect(fundo).toBeGreaterThanOrEqual(DIGITALIZACAO.fundo.minimo);
      expect(fundo).toBeLessThanOrEqual(DIGITALIZACAO.fundo.maximo);
      expect(tinta).toBeGreaterThanOrEqual(DIGITALIZACAO.tinta.minimo);
      expect(tinta).toBeLessThanOrEqual(DIGITALIZACAO.tinta.maximo);
      expect(fundo - tinta).toBeGreaterThan(100);
    }
  });

  it('a mesma semente dá o mesmo ruído', () => {
    expect(ruidoDaDigitalizacao(criarAleatorio('x'))).toEqual(
      ruidoDaDigitalizacao(criarAleatorio('x')),
    );
  });
});

describe('pdfDigitalizado (#184)', { timeout: 30_000 }, () => {
  it('uma imagem por página, a 200 ppp, sem fontes (sem camada de texto)', async () => {
    const documento = await abrir(await pdfDigitalizado(paginas, { semente: 1 }));
    expect(documento.getPageCount()).toBe(paginas.length);
    for (const [i, pagina] of paginas.entries()) {
      const { width, height } = documento.getPage(i).getSize();
      expect(width).toBeCloseTo((pagina.largura / DIGITALIZACAO.ppp) * 72, 6);
      expect(height).toBeCloseTo((pagina.altura / DIGITALIZACAO.ppp) * 72, 6);
      expect(recursos(documento, i)).toEqual({ fontes: [], imagens: [expect.anything()] });
    }
    expect(documento.getProducer()).toBe(METADADOS_DOS_PDFS.produtor);
    expect(documento.getCreationDate()?.getTime()).toBe(METADADOS_DOS_PDFS.data);
  });

  it('o mesmo extrato e a mesma semente dão os mesmos bytes; outra semente, outros', async () => {
    const [primeira] = paginas;
    vi.useFakeTimers({ toFake: ['Date'], now: DIA_FIXO });
    const antes = await pdfDigitalizado([primeira!], { semente: 7 });
    vi.setSystemTime(new Date(Date.UTC(2030, 11, 31)));
    expect(await pdfDigitalizado([primeira!], { semente: 7 })).toEqual(antes);
    expect(await pdfDigitalizado([primeira!], { semente: 8 })).not.toEqual(antes);
  });

  it('sem páginas, dá erro', async () => {
    await expect(pdfDigitalizado([], { semente: 1 })).rejects.toThrow(RangeError);
  });
});

describe('os PDFs sem rede (#184)', { timeout: 30_000 }, () => {
  it('com o fetch a falhar, os dois PDFs geram-se e o fetch não é chamado', async () => {
    const fetch = vi.fn(() => Promise.reject(new Error('Sem rede.')));
    vi.stubGlobal('fetch', fetch);
    const [primeira] = paginas;
    await expect(pdfComTexto(paginas)).resolves.toBeInstanceOf(Uint8Array);
    await expect(pdfDigitalizado([primeira!], { semente: 1 })).resolves.toBeInstanceOf(Uint8Array);
    expect(fetch).not.toHaveBeenCalled();
  });
});
