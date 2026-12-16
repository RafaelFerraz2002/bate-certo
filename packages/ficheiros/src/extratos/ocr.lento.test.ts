import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { criarGerador, type PaginaFicticia } from '@bate-certo/dados-ficticios';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { escreverPdf, type PaginaNoPdf } from '../../testes/pdf-minimo.ts';
import { desenharPagina, lerExtratoDoPdf } from './ler-extrato-do-pdf.ts';
import { criarOcr, OCR_EXTRATOS, type ImagemDaPagina, type Ocr } from './ocr.ts';
import { comPdf } from './texto-do-pdf.ts';

// Teste lento (#181; decisão do dono, 2026-12-14, #83): o OCR a sério, com o tesseract.js e o modelo
// de português. Corre à noite sobre o main e à mão (`pnpm test:lento`), não nos PRs. O modelo
// (`por.traineddata.gz`, por 4.0.0 best_int) fica fora do repositório, numa pasta indicada pela
// variável BATE_CERTO_PASTA_MODELO_OCR; sem ele, o primeiro teste falha a dizer o que falta.
// As páginas são do gerador de dados fictícios (#63): escritas num PDF com texto, desenhadas em
// imagem e postas num PDF só com essa imagem, como uma digitalização.

const PASTA_DO_MODELO = process.env.BATE_CERTO_PASTA_MODELO_OCR ?? '';
const MODELO = join(PASTA_DO_MODELO, OCR_EXTRATOS.ficheiroDoModelo);
const TRABALHADOR_SEM_REDE = join(import.meta.dirname, '../../testes/trabalhador-ocr-sem-rede.ts');
const REFERENCIA = join(import.meta.dirname, 'referencia');
const SEMENTE_COM_CREDITOS = 16;
const PAGINA = { largura: 1656, altura: 2339 } as const;
const LENTO = 180_000;

function paginasDoGerador(): readonly PaginaFicticia[] {
  const gerador = criarGerador(SEMENTE_COM_CREDITOS);
  const [conta] = gerador.gabinetes()[0]?.empresas[0]?.contas ?? [];
  if (!conta) throw new Error('O gerador devia dar uma conta.');
  return gerador.paginas(gerador.extrato(conta, { movimentos: 12 }), { layout: 'debito-credito' });
}

/** A primeira página de um PDF com texto, desenhada em imagem. */
async function emImagem(pagina: PaginaNoPdf): Promise<ImagemDaPagina> {
  return comPdf(escreverPdf([pagina]), async (d) => desenharPagina(await d.getPage(1), 1656));
}

/** Um PDF digitalizado: a página em imagem (JPEG), sem texto. */
async function digitalizado(pagina: PaginaNoPdf): Promise<Uint8Array> {
  const imagem = await emImagem(pagina);
  const canvas = createCanvas(imagem.largura, imagem.altura);
  canvas.getContext('2d').drawImage(await loadImage(Buffer.from(imagem.png)), 0, 0);
  const jpeg = await canvas.encode('jpeg', 95);
  return escreverPdf([
    { ...PAGINA, imagem: { jpeg, largura: imagem.largura, altura: imagem.altura } },
  ]);
}

describe('OCR de ponta a ponta (lento)', () => {
  let ocr: Ocr | undefined;

  beforeAll(async () => {
    if (!existsSync(MODELO)) return;
    // O fetch falha também neste fio: o OCR não o pode usar em lado nenhum.
    vi.stubGlobal('fetch', () => Promise.reject(new Error('Sem rede.')));
    ocr = await criarOcr({
      pastaDoModelo: PASTA_DO_MODELO,
      caminhoDoTrabalhador: TRABALHADOR_SEM_REDE,
    });
  }, LENTO);

  afterAll(async () => {
    await ocr?.terminar();
    vi.unstubAllGlobals();
  });

  const comOcr = (): Ocr => {
    if (!ocr) throw new Error('O OCR não arrancou (ver o primeiro teste).');
    return ocr;
  };

  it('o modelo do OCR está na pasta configurada', () => {
    expect(
      existsSync(MODELO),
      `Falta o modelo do OCR em «${MODELO}». Põe o por.traineddata.gz (por 4.0.0 best_int, do ` +
        'pacote npm @tesseract.js-data/por 1.0.0) numa pasta e indica-a em BATE_CERTO_PASTA_MODELO_OCR.',
    ).toBe(true);
  });

  it(
    'lê uma página sem rede: o fetch falha de propósito e o OCR funciona',
    async () => {
      const palavra = (texto: string, x0: number) => ({
        texto,
        x0,
        x1: x0 + texto.length * 28,
        y0: 170,
        y1: 230,
      });
      const imagem = await emImagem({
        ...PAGINA,
        palavras: [palavra('SALDO', 80), palavra('FINAL', 248), palavra('1.234,56', 900)],
      });
      const pagina = await comOcr().ocrDaPagina(imagem, 3);
      expect(pagina.numero).toBe(3);
      expect(pagina.largura).toBe(1656);
      expect(pagina.linhas.map((l) => l.texto)).toContain('SALDO FINAL 1.234,56');
    },
    LENTO,
  );

  it(
    'uma página fictícia digitalizada → OCR → o extrato esperado (com tolerância nos estados)',
    async () => {
      const [pagina] = paginasDoGerador();
      if (!pagina) throw new Error('O gerador devia dar uma página.');
      const bytes = await digitalizado({
        ...PAGINA,
        palavras: pagina.palavras.map((w) => ({ texto: w.texto, ...w.caixa })),
      });
      const { extrato, modo } = await lerExtratoDoPdf(bytes, { ocr: comOcr() });
      expect(modo).toBe('ocr');
      const esperado = JSON.parse(
        readFileSync(join(REFERENCIA, 'debito-credito.json'), 'utf8'),
      ) as { movimentos: { dataLancamento: unknown; dataValor: unknown; valor: number }[] };
      const essencial = (m: {
        dataLancamento: unknown;
        dataValor: unknown;
        valor: number;
        lado?: unknown;
        saldoLido?: unknown;
      }) => [m.dataLancamento, m.dataValor, m.valor, m.lado, m.saldoLido];
      expect(JSON.parse(JSON.stringify(extrato.movimentos.map(essencial)))).toEqual(
        esperado.movimentos.map(essencial),
      );
      expect(extrato.movimentos.every((m) => m.estado === 'ok' || m.estado === 'auto')).toBe(true);
    },
    LENTO,
  );
});
