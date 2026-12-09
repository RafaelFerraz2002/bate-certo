// Só para os testes: gera um ZIP em memória, com o node:zlib, a partir de conteúdos fictícios.
// Escreve o mínimo do formato (sem ZIP64, cifra nem campos extra) que o abrirXmlDoZip precisa de ler.

import { Buffer } from 'node:buffer';
import { crc32, deflateRawSync } from 'node:zlib';

const DEFLATE = 8;
const VERSAO = 20; // versão 2.0 do formato ZIP: deflate e descritor de dados
const COM_DESCRITOR = 0x08; // bit 3 das flags

export interface EntradaDeTeste {
  nome: string;
  conteudo: string | Uint8Array;
  /** Método de compressão: 0 (sem compressão), 8 (deflate, por omissão) ou outro, guardado tal como está. */
  metodo?: number;
  /** Tamanhos e CRC num descritor de dados, depois dos dados, em vez de no cabeçalho local. */
  descritor?: boolean;
}

/** O que o cabeçalho local e a entrada do diretório central repetem. */
interface Comum {
  nome: Buffer;
  metodo: number;
  descritor: boolean;
  /** CRC-32, tamanho comprimido e tamanho original, pela ordem em que aparecem no formato. */
  campos: Buffer;
}

function cabecalhoLocal({ nome, metodo, descritor, campos }: Comum): Buffer {
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(VERSAO, 4);
  local.writeUInt16LE(descritor ? COM_DESCRITOR : 0, 6);
  local.writeUInt16LE(metodo, 8);
  // Com descritor, o CRC e os tamanhos ficam a zero no cabeçalho local.
  if (!descritor) campos.copy(local, 14);
  local.writeUInt16LE(nome.length, 26);
  return Buffer.concat([local, nome]);
}

function descritorDeDados({ campos }: Comum): Buffer {
  const assinatura = Buffer.alloc(4);
  assinatura.writeUInt32LE(0x08074b50, 0);
  return Buffer.concat([assinatura, campos]);
}

function entradaCentral({ nome, metodo, descritor, campos }: Comum, posicao: number): Buffer {
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(VERSAO, 4);
  central.writeUInt16LE(VERSAO, 6);
  central.writeUInt16LE(descritor ? COM_DESCRITOR : 0, 8);
  central.writeUInt16LE(metodo, 10);
  campos.copy(central, 16);
  central.writeUInt16LE(nome.length, 28);
  central.writeUInt32LE(posicao, 42);
  return Buffer.concat([central, nome]);
}

/** Gera um ZIP com as entradas pela ordem dada e, se pedido, um comentário no fim (texto em UTF-8, ou os bytes tal como estão). */
export function criarZip(entradas: EntradaDeTeste[], comentario: string | Buffer = ''): Buffer {
  const partes: Buffer[] = [];
  const centrais: Buffer[] = [];
  let posicao = 0;

  for (const entrada of entradas) {
    const original = Buffer.from(entrada.conteudo);
    const metodo = entrada.metodo ?? DEFLATE;
    const dados = metodo === DEFLATE ? deflateRawSync(original) : original;
    const campos = Buffer.alloc(12);
    campos.writeUInt32LE(crc32(original), 0);
    campos.writeUInt32LE(dados.length, 4);
    campos.writeUInt32LE(original.length, 8);
    const comum: Comum = {
      nome: Buffer.from(entrada.nome, 'utf8'),
      metodo,
      descritor: entrada.descritor ?? false,
      campos,
    };

    const local = cabecalhoLocal(comum);
    const fimDosDados = comum.descritor ? descritorDeDados(comum) : Buffer.alloc(0);
    partes.push(local, dados, fimDosDados);
    centrais.push(entradaCentral(comum, posicao));
    posicao += local.length + dados.length + fimDosDados.length;
  }

  const diretorio = Buffer.concat(centrais);
  const textoComentario = Buffer.isBuffer(comentario)
    ? comentario
    : Buffer.from(comentario, 'utf8');
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(entradas.length, 8);
  fim.writeUInt16LE(entradas.length, 10);
  fim.writeUInt32LE(diretorio.length, 12);
  fim.writeUInt32LE(posicao, 16);
  fim.writeUInt16LE(textoComentario.length, 20);
  return Buffer.concat([...partes, diretorio, fim, textoComentario]);
}
