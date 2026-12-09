import { Buffer } from 'node:buffer';
import { describe, expect, it } from 'vitest';

import { codificacaoDaDeclaracao, decodificarXml, ErroCodificacao } from './decodificar.ts';

async function* aosBocados(bytes: Uint8Array, tamanho: number): AsyncGenerator<Uint8Array> {
  for (let i = 0; i < bytes.length; i += tamanho) {
    yield bytes.subarray(i, i + tamanho);
    await Promise.resolve();
  }
}

async function decodificar(bytes: Uint8Array, tamanho = 7): Promise<string> {
  let texto = '';
  for await (const pedaco of decodificarXml(aosBocados(bytes, tamanho))) texto += pedaco;
  return texto;
}

describe('codificacaoDaDeclaracao', () => {
  it.each([
    ['<?xml version="1.0" encoding="Windows-1252"?>', 'windows-1252'],
    ['<?xml version="1.0" encoding="ISO-8859-1"?>', 'windows-1252'],
    ['<?xml version="1.0" encoding="latin1"?>', 'windows-1252'],
    ["<?xml version='1.0' encoding='windows-1252'?>", 'windows-1252'],
    ['<?xml version="1.0" encoding = "windows-1252"?>', 'windows-1252'],
    ['<?xml version="1.0" encoding="UTF-8"?>', 'utf-8'],
    ['<?xml version="1.0"?>', 'utf-8'],
    ['<AuditFile/>', 'utf-8'],
    ['<?xml version="1.0"?><!-- encoding="windows-1252" --><AuditFile/>', 'utf-8'],
    ['<AuditFile encoding="windows-1252"/>', 'utf-8'],
    ['ï»¿<?xml version="1.0" encoding="windows-1252"?>', 'windows-1252'],
  ])('%s → %s', (declaracao, codificacao) => {
    expect(codificacaoDaDeclaracao(Buffer.from(declaracao, 'latin1'))).toBe(codificacao);
  });

  it('só olha para os primeiros 200 bytes, como a app', () => {
    const longe = `${' '.repeat(200)}<?xml version="1.0" encoding="windows-1252"?>`;
    expect(codificacaoDaDeclaracao(Buffer.from(longe, 'latin1'))).toBe('utf-8');
  });
});

describe('decodificarXml', () => {
  it('lê windows-1252 quando a declaração o diz, com o € e as letras acentuadas', async () => {
    const xml = '<?xml version="1.0" encoding="Windows-1252"?><a>Café \u0080 5</a>';
    expect(await decodificar(Buffer.from(xml, 'latin1'))).toBe(
      '<?xml version="1.0" encoding="Windows-1252"?><a>Café € 5</a>',
    );
  });

  it('lê UTF-8 por omissão, mesmo com os carateres partidos entre bocados', async () => {
    const xml = '<?xml version="1.0"?><a>Ação € 😀</a>';
    const bytes = new TextEncoder().encode(xml);
    for (const tamanho of [1, 2, 3, 200, 1000]) {
      expect(await decodificar(bytes, tamanho)).toBe(xml);
    }
  });

  it('lê os carateres de vários bytes partidos entre bocados depois dos primeiros 200 bytes', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><a>${'x'.repeat(200)}${'Ação € 😀 '.repeat(50)}</a>`;
    const bytes = new TextEncoder().encode(xml);
    for (const tamanho of [1, 2, 3, 5, 7, 64]) {
      expect(await decodificar(bytes, tamanho)).toBe(xml);
    }
  });

  it('recusa um byte que não é UTF-8 num ficheiro UTF-8, em português', async () => {
    const inicio = `<?xml version="1.0" encoding="UTF-8"?><a>${'x'.repeat(300)}`;
    // «é» em windows-1252 (0xE9) seguido de um carácter normal: não é UTF-8.
    const bytes = Buffer.concat([Buffer.from(inicio), Buffer.from([0xe9]), Buffer.from('x</a>')]);
    for (const tamanho of [1, 7, 1000]) {
      await expect(decodificar(bytes, tamanho)).rejects.toThrow(
        new ErroCodificacao(
          'O ficheiro tem bytes que não são UTF-8, e o XML diz (ou assume, sem declaração) que é UTF-8.',
        ),
      );
    }
  });

  it('recusa um ficheiro sem declaração com bytes que não são UTF-8', async () => {
    await expect(decodificar(Buffer.from('<a>Caf\u00e9</a>', 'latin1'))).rejects.toBeInstanceOf(
      ErroCodificacao,
    );
  });

  it('recusa um ficheiro UTF-8 que acaba a meio de um carácter', async () => {
    const bytes = new TextEncoder().encode(`<a>${'x'.repeat(300)}€`).subarray(0, -1);
    await expect(decodificar(bytes)).rejects.toBeInstanceOf(ErroCodificacao);
  });

  it('em windows-1252 não recusa nenhum byte', async () => {
    const declaracao = '<?xml version="1.0" encoding="windows-1252"?>';
    const bytes = Buffer.concat([
      Buffer.from(`${declaracao}<a>`),
      Buffer.from([0x81, 0xe9]),
      Buffer.from('</a>'),
    ]);
    expect(await decodificar(bytes)).toBe(`${declaracao}<a>\u0081é</a>`);
  });

  it('tira o BOM do UTF-8', async () => {
    const bytes = new TextEncoder().encode('﻿<a>é</a>');
    expect(await decodificar(bytes)).toBe('<a>é</a>');
  });

  it('decide a codificação antes de ler mais de 200 bytes, mesmo num ficheiro grande', async () => {
    const xml = `<?xml version="1.0" encoding="windows-1252"?><a>${'x'.repeat(500)}é</a>`;
    expect(await decodificar(Buffer.from(xml, 'latin1'), 64)).toBe(xml);
  });

  it('não perde bytes quando a fonte reutiliza o mesmo Uint8Array em cada bocado', async () => {
    // Algumas fontes (leituras para um buffer fixo) escrevem cada bocado por cima do anterior.
    async function* mesmoBuffer(bytes: Uint8Array, tamanho: number): AsyncGenerator<Uint8Array> {
      const reutilizado = new Uint8Array(tamanho);
      for (let i = 0; i < bytes.length; i += tamanho) {
        const fatia = bytes.subarray(i, i + tamanho);
        reutilizado.set(fatia);
        yield reutilizado.subarray(0, fatia.length);
        await Promise.resolve();
      }
    }
    for (const xml of ['<a>curto</a>', `<a>${'x'.repeat(500)}é</a>`]) {
      let texto = '';
      for await (const pedaco of decodificarXml(mesmoBuffer(new TextEncoder().encode(xml), 16))) {
        texto += pedaco;
      }
      expect(texto).toBe(xml);
    }
  });

  it('um ficheiro vazio dá texto vazio', async () => {
    expect(await decodificar(new Uint8Array())).toBe('');
  });
});
