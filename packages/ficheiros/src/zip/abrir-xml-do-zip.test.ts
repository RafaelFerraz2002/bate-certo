import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { describe, expect, it } from 'vitest';

import { abrirXmlDoZip } from './abrir-xml-do-zip.ts';
import { criarZip } from './zip-para-testes.ts';

const XML =
  '<?xml version="1.0" encoding="UTF-8"?>\n<AuditFile><Header>Empresa Fictícia</Header></AuditFile>\n';

async function lerXml(zip: Uint8Array | AsyncIterable<Uint8Array>): Promise<string> {
  return (await buffer(await abrirXmlDoZip(zip))).toString('utf8');
}

describe('abrirXmlDoZip', () => {
  it('devolve o .xml comprimido com deflate', async () => {
    const zip = criarZip([{ nome: 'saft.xml', conteudo: XML }]);

    expect(await lerXml(zip)).toBe(XML);
  });

  it('devolve o .xml sem compressão', async () => {
    const zip = criarZip([{ nome: 'saft.xml', conteudo: XML, metodo: 0 }]);

    expect(await lerXml(zip)).toBe(XML);
  });

  it('lê as entradas com descritor de dados, com deflate e sem compressão', async () => {
    const comDeflate = criarZip([{ nome: 'saft.xml', conteudo: XML, descritor: true }]);
    const semCompressao = criarZip([
      { nome: 'saft.xml', conteudo: XML, metodo: 0, descritor: true },
    ]);

    expect(await lerXml(comDeflate)).toBe(XML);
    expect(await lerXml(semCompressao)).toBe(XML);
  });

  it('lê o ZIP de um stream, aos bocados', async () => {
    const zip = criarZip([{ nome: 'saft.xml', conteudo: XML, descritor: true }]);
    const bocados = [zip.subarray(0, 7), zip.subarray(7, 50), zip.subarray(50)];

    expect(await lerXml(Readable.from(bocados))).toBe(XML);
  });

  it('lê bytes que são só uma parte de um buffer maior', async () => {
    const zip = criarZip([{ nome: 'saft.xml', conteudo: XML }]);
    const maior = Buffer.concat([Buffer.from('lixo antes'), zip, Buffer.from('lixo depois')]);
    const parte = new Uint8Array(maior.buffer, maior.byteOffset + 10, zip.length);

    expect(await lerXml(parte)).toBe(XML);
  });

  it('devolve o primeiro .xml do diretório central e ignora os outros ficheiros (⚠️ provisório)', async () => {
    const zip = criarZip([
      { nome: 'leia-me.txt', conteudo: 'não é o SAF-T' },
      { nome: 'pasta/', conteudo: '', metodo: 0 },
      { nome: 'pasta/SAFT.XML', conteudo: XML },
      { nome: 'outro.xml', conteudo: '<outro/>' },
    ]);

    expect(await lerXml(zip)).toBe(XML);
  });

  it('ignora o lixo do macOS (__MACOSX/ e ._) e as pastas ao escolher o .xml', async () => {
    const zip = criarZip([
      { nome: '__MACOSX/', conteudo: '', metodo: 0 },
      { nome: '__MACOSX/._saft.xml', conteudo: 'atributos do macOS, não é XML' },
      { nome: 'pasta/__MACOSX/outro.xml', conteudo: '<outro/>' },
      { nome: 'pasta/._saft.xml', conteudo: 'atributos do macOS, não é XML' },
      { nome: 'dados.xml/', conteudo: '', metodo: 0 },
      { nome: 'saft.xml', conteudo: XML },
    ]);

    expect(await lerXml(zip)).toBe(XML);
  });

  it('dá o erro de ZIP sem .xml se só houver .xml do macOS', async () => {
    const zip = criarZip([{ nome: '__MACOSX/._saft.xml', conteudo: 'atributos do macOS' }]);

    await expect(abrirXmlDoZip(zip)).rejects.toThrow('O ZIP não tem nenhum ficheiro .xml.');
  });

  it('não confunde a assinatura do fim do diretório escrita dentro do comentário', async () => {
    const assinatura = Buffer.alloc(4);
    assinatura.writeUInt32LE(0x06054b50, 0);
    const comentario = Buffer.concat([assinatura, Buffer.alloc(24, 'A')]).toString('latin1');
    const zip = criarZip([{ nome: 'saft.xml', conteudo: XML }], comentario);

    expect(await lerXml(zip)).toBe(XML);
  });

  it('não confunde um fim do diretório falso que ocupa o comentário todo e também acaba no fim do ficheiro', async () => {
    // Comentário de 22 bytes: a assinatura e 18 bytes a zero (comprimento do comentário 0), por isso
    // o candidato falso também acaba no fim do ficheiro; o seu diretório central não é coerente.
    const falso = Buffer.alloc(22);
    falso.writeUInt32LE(0x06054b50, 0);
    const zip = criarZip([{ nome: 'saft.xml', conteudo: XML }], falso);

    expect(await lerXml(zip)).toBe(XML);
  });

  it('não aceita um fim do diretório falso, no comentário, que aponta para o diretório verdadeiro com 0 entradas', async () => {
    // O falso acaba no fim do ficheiro e traz a posição e o tamanho do diretório verdadeiro, mas
    // diz que tem 0 entradas: não é coerente com o diretório que anuncia.
    const ficheiros = [{ nome: 'saft.xml', conteudo: XML }];
    const semFalso = criarZip(ficheiros, ' '.repeat(22));
    const fim = semFalso.length - 22 - 22;
    const falso = Buffer.alloc(22);
    falso.writeUInt32LE(0x06054b50, 0);
    falso.writeUInt32LE(semFalso.readUInt32LE(fim + 12), 12);
    falso.writeUInt32LE(semFalso.readUInt32LE(fim + 16), 16);
    const zip = criarZip(ficheiros, falso);

    expect(await lerXml(zip)).toBe(XML);
  });

  it('não aceita um fim do diretório falso, no comentário, com um diretório vazio na sua própria posição', async () => {
    // O falso acaba no fim do ficheiro e diz: 0 entradas, tamanho 0, diretório a começar onde ele
    // próprio está. É coerente, mas vazio: o verdadeiro, com entradas, ganha.
    const ficheiros = [{ nome: 'saft.xml', conteudo: XML }];
    const posicaoDoFalso = criarZip(ficheiros, ' '.repeat(22)).length - 22;
    const falso = Buffer.alloc(22);
    falso.writeUInt32LE(0x06054b50, 0);
    falso.writeUInt32LE(posicaoDoFalso, 16);
    const zip = criarZip(ficheiros, falso);

    expect(await lerXml(zip)).toBe(XML);
  });

  it('não aceita um fim do diretório falso cujas entradas não cabem no diretório que anuncia', async () => {
    // O falso ocupa o comentário todo: diz que tem 1 entrada num diretório de 4 bytes, logo antes dele.
    const ficheiros = [{ nome: 'saft.xml', conteudo: XML }];
    const posicaoDoFalso = criarZip(ficheiros, ' '.repeat(22)).length - 22;
    const falso = Buffer.alloc(22);
    falso.writeUInt32LE(0x06054b50, 0);
    falso.writeUInt16LE(1, 10);
    falso.writeUInt32LE(4, 12);
    falso.writeUInt32LE(posicaoDoFalso - 4, 16);
    const zip = criarZip(ficheiros, falso);

    expect(await lerXml(zip)).toBe(XML);
  });

  it('com bytes a mais depois do ZIP, prefere o fim do diretório coerente a um falso que acaba no fim do ficheiro', async () => {
    // O falso está no comentário e anuncia um comentário que acaba exatamente no fim dos bytes a mais.
    const bytesAMais = Buffer.from('bytes a mais');
    const falso = Buffer.alloc(22);
    falso.writeUInt32LE(0x06054b50, 0);
    falso.writeUInt16LE(bytesAMais.length, 20);
    const zip = criarZip([{ nome: 'saft.xml', conteudo: XML }], falso);

    expect(await lerXml(Buffer.concat([zip, bytesAMais]))).toBe(XML);
  });

  it('continua a ler um ZIP com bytes a mais depois do fim (como a app)', async () => {
    const zip = criarZip([{ nome: 'saft.xml', conteudo: XML }]);
    const comBytesAMais = Buffer.concat([zip, Buffer.from('bytes a mais')]);

    expect(await lerXml(comBytesAMais)).toBe(XML);
  });

  it('encontra o diretório central num ZIP com comentário no fim', async () => {
    const zip = criarZip([{ nome: 'saft.xml', conteudo: XML }], 'Comentário fictício do ZIP');

    expect(await lerXml(zip)).toBe(XML);
  });

  it('devolve o XML aos bocados, sem compressão e com deflate', async () => {
    const grande = Buffer.alloc(1024 * 1024, 'a');
    for (const metodo of [0, 8]) {
      const zip = criarZip([{ nome: 'saft.xml', conteudo: grande, metodo }]);
      const bocados: Buffer[] = [];
      for await (const bocado of await abrirXmlDoZip(zip)) bocados.push(bocado as Buffer);

      expect(bocados.length).toBeGreaterThan(1);
      expect(Buffer.concat(bocados).equals(grande)).toBe(true);
    }
  });

  it('dá um erro em português se o ZIP não tiver nenhum .xml', async () => {
    const zip = criarZip([{ nome: 'saft.txt', conteudo: XML }]);

    await expect(abrirXmlDoZip(zip)).rejects.toThrow('O ZIP não tem nenhum ficheiro .xml.');
  });

  it('dá um erro em português se o ficheiro não for um ZIP', async () => {
    await expect(abrirXmlDoZip(Buffer.from(XML))).rejects.toThrow(
      'O ficheiro não é um ZIP válido.',
    );
    await expect(abrirXmlDoZip(Buffer.alloc(0))).rejects.toThrow('O ficheiro não é um ZIP válido.');
  });

  it('dá um erro em português se o diretório central apontar para fora do ficheiro', async () => {
    const semDiretorio = criarZip([{ nome: 'saft.xml', conteudo: XML }]);
    semDiretorio.writeUInt32LE(semDiretorio.length, semDiretorio.length - 6);
    const semCabecalho = criarZip([{ nome: 'saft.xml', conteudo: XML }]);
    semCabecalho.writeUInt32LE(0, 0);
    const dadosCortados = criarZip([{ nome: 'saft.xml', conteudo: XML, metodo: 0 }]);
    const inicioDoDiretorio = dadosCortados.readUInt32LE(dadosCortados.length - 6);
    dadosCortados.writeUInt32LE(0xffff, inicioDoDiretorio + 20);
    const nomeCortado = criarZip([{ nome: 'saft.xml', conteudo: XML }]);
    nomeCortado.writeUInt16LE(0xffff, nomeCortado.readUInt32LE(nomeCortado.length - 6) + 28);

    for (const zip of [semDiretorio, semCabecalho, dadosCortados, nomeCortado]) {
      await expect(abrirXmlDoZip(zip)).rejects.toThrow('O ficheiro não é um ZIP válido.');
    }
  });

  it('dá um erro em português, no stream, se os dados comprimidos estiverem danificados', async () => {
    const zip = criarZip([{ nome: 'saft.xml', conteudo: XML }]);
    const inicioDosDados = 30 + 'saft.xml'.length;
    zip.fill(0xff, inicioDosDados, inicioDosDados + 4);

    await expect(lerXml(zip)).rejects.toThrow('O ficheiro saft.xml dentro do ZIP está danificado.');
  });

  it('dá o erro de ficheiro danificado, no stream, se o XML sem compressão foi alterado (CRC errado)', async () => {
    const zip = criarZip([{ nome: 'saft.xml', conteudo: XML, metodo: 0 }]);
    const posicaoDoTexto = 30 + 'saft.xml'.length + XML.indexOf('Empresa');
    zip.write('Outra  ', posicaoDoTexto, 'latin1');

    await expect(lerXml(zip)).rejects.toThrow('O ficheiro saft.xml dentro do ZIP está danificado.');
  });

  it('dá o erro de ficheiro danificado, no stream, se o XML descomprimido não bater com o CRC do diretório central', async () => {
    for (const metodo of [8, 0]) {
      for (const descritor of [false, true]) {
        const zip = criarZip([{ nome: 'saft.xml', conteudo: XML, metodo, descritor }]);
        const inicioDoDiretorio = zip.readUInt32LE(zip.length - 6);
        const crcCerto = zip.readUInt32LE(inicioDoDiretorio + 16);
        zip.writeUInt32LE((crcCerto ^ 0x01) >>> 0, inicioDoDiretorio + 16);

        await expect(lerXml(zip)).rejects.toThrow(
          'O ficheiro saft.xml dentro do ZIP está danificado.',
        );
      }
    }
  });

  it('dá um erro em português se o .xml estiver cifrado', async () => {
    const zip = criarZip([{ nome: 'saft.xml', conteudo: XML, metodo: 0 }]);
    const inicioDoDiretorio = zip.readUInt32LE(zip.length - 6);
    zip.writeUInt16LE(0x01, inicioDoDiretorio + 8);

    await expect(abrirXmlDoZip(zip)).rejects.toThrow(
      'O ficheiro saft.xml está protegido com palavra-passe: os ZIPs cifrados não são suportados.',
    );
  });

  it('dá um erro em português se o método de compressão não for suportado', async () => {
    const zip = criarZip([{ nome: 'saft.xml', conteudo: XML, metodo: 12 }]);

    await expect(abrirXmlDoZip(zip)).rejects.toThrow(
      'O ficheiro saft.xml está comprimido com um método que não é suportado (12): só se ' +
        'aceitam ZIPs sem compressão ou com deflate.',
    );
  });

  it('ficheiro de referência: o XML que sai do ZIP é igual, byte a byte, ao esperado', async () => {
    const zip = readFileSync(new URL('referencia/saft-ficticio.zip', import.meta.url));
    const esperado = readFileSync(new URL('referencia/saft-ficticio.xml', import.meta.url));

    const xml = await buffer(await abrirXmlDoZip(zip));

    expect(xml.equals(esperado)).toBe(true);
  });
});
