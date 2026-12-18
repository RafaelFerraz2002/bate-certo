import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

import { afterAll, describe, expect, it } from 'vitest';

import { criarOcr, ErroModeloOcr, linhasDoOcr, OCR_EXTRATOS, type BlocoDoOcr } from './ocr.ts';

// O OCR de ponta a ponta (com o modelo e o tesseract.js) está em ocr.lento.test.ts: aqui ficam a
// passagem do resultado do OCR às linhas e o erro sem o modelo.

const caixa = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });

describe('OCR_EXTRATOS: os parâmetros da app Gabinete', () => {
  it('modelo por 4.0.0 best_int, núcleo LSTM, um bloco de texto e os espaços preservados', () => {
    expect(OCR_EXTRATOS).toMatchObject({
      idioma: 'por',
      ficheiroDoModelo: 'por.traineddata.gz',
      motor: 1,
      parametros: { tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' },
    });
  });

  it('1656 píxeis de largura numa digitalização, 2480 num PDF com mais de 50 caracteres na página', () => {
    expect(OCR_EXTRATOS.larguraSemTexto).toBe(1656);
    expect(OCR_EXTRATOS.larguraComTexto).toBe(2480);
    expect(OCR_EXTRATOS.caracteresParaMaisResolucao).toBe(50);
  });
});

describe('linhasDoOcr: dos blocos do tesseract às linhas', () => {
  it('uma linha por linha do OCR, com as palavras, as caixas e a confiança arredondada', () => {
    const blocos: BlocoDoOcr[] = [
      {
        paragraphs: [
          {
            lines: [
              {
                words: [
                  { text: 'Saldo', bbox: caixa(80, 100, 150, 130), confidence: 91.6 },
                  { text: '1.234,56', bbox: caixa(1468, 101, 1580, 131), confidence: 88.2 },
                ],
              },
              { words: [] },
            ],
          },
          { lines: [{ words: [{ text: 'Fim', bbox: caixa(80, 140, 120, 170), confidence: 99 }] }] },
        ],
      },
    ];
    const linhas = linhasDoOcr(blocos);
    expect(linhas.map((l) => l.texto)).toEqual(['Saldo 1.234,56', 'Fim']);
    expect(linhas[0]?.palavras).toEqual([
      { texto: 'Saldo', caixa: caixa(80, 100, 150, 130), confianca: 92 },
      { texto: '1.234,56', caixa: caixa(1468, 101, 1580, 131), confianca: 88 },
    ]);
    expect(linhas[0]).toMatchObject({ y0: 100, y1: 131, altura: 30 });
  });

  it('sem blocos, nenhuma linha', () => {
    expect(linhasDoOcr([])).toEqual([]);
    expect(linhasDoOcr(null)).toEqual([]);
  });
});

describe('criarOcr: o modelo vem de uma pasta configurada, sem rede', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'bate-certo-sem-modelo-'));
  afterAll(() => rmSync(pasta, { recursive: true, force: true }));

  it('sem o ficheiro do modelo, dá um erro claro, com o caminho', async () => {
    const promessa = criarOcr({ pastaDoModelo: pasta });
    await expect(promessa).rejects.toThrow(ErroModeloOcr);
    await expect(promessa).rejects.toThrow(
      `Falta o modelo do OCR (por.traineddata.gz, por 4.0.0 best_int) em ${join(pasta, 'por.traineddata.gz')}.`,
    );
  });

  it('com a pasta vazia, procura o modelo na pasta atual, com o caminho absoluto', async () => {
    // Um `langPath` vazio faria o tesseract.js ir buscar o modelo à rede.
    await expect(criarOcr({ pastaDoModelo: '' })).rejects.toThrow(
      `em ${resolve('por.traineddata.gz')}.`,
    );
  });

  it('um modelo estragado dá um erro (não fica à espera nem rebenta fora da promessa)', async () => {
    const estragado = mkdtempSync(join(tmpdir(), 'bate-certo-modelo-estragado-'));
    writeFileSync(join(estragado, 'por.traineddata.gz'), 'isto não é um modelo');
    try {
      await expect(criarOcr({ pastaDoModelo: estragado })).rejects.toThrow(
        `O modelo do OCR em ${join(estragado, 'por.traineddata.gz')} está estragado`,
      );
    } finally {
      rmSync(estragado, { recursive: true, force: true });
    }
  });

  it('um gzip válido que não é o modelo dá um erro, antes de arrancar o tesseract.js', async () => {
    const outro = mkdtempSync(join(tmpdir(), 'bate-certo-outro-modelo-'));
    writeFileSync(join(outro, 'por.traineddata.gz'), gzipSync(Buffer.from('isto nao e um modelo')));
    try {
      await expect(criarOcr({ pastaDoModelo: outro })).rejects.toThrow(
        `O modelo do OCR em ${join(outro, 'por.traineddata.gz')} está estragado`,
      );
    } finally {
      rmSync(outro, { recursive: true, force: true });
    }
  });
});
