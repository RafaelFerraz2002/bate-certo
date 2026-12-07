// Portado da app Gabinete 1.10.30: app/ccengine.js (unzipFirstXml, findCentral) e
// app/server/lib/saftauto.js (xmlDoZip). Mudanças: uma só implementação em vez de duas; devolve um
// stream do XML, descomprimido aos bocados com o node:zlib, em vez do XML inteiro em memória; erros
// em português, também quando o diretório central aponta para fora do ficheiro.
// ⚠️ Provisório: lê só o primeiro .xml (docs/origem-app-gabinete.md).

import { Buffer } from 'node:buffer';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { createInflateRaw } from 'node:zlib';

// Assinaturas e tamanhos das estruturas do formato ZIP (sem ZIP64).
const CABECALHO_LOCAL = 0x04034b50;
const ENTRADA_CENTRAL = 0x02014b50;
const FIM_DO_DIRETORIO = 0x06054b50;
const TAMANHO_CABECALHO_LOCAL = 30;
const TAMANHO_ENTRADA_CENTRAL = 46;
const TAMANHO_FIM_DO_DIRETORIO = 22;
const TAMANHO_MAXIMO_COMENTARIO = 0xffff;

const SEM_COMPRESSAO = 0;
const DEFLATE = 8;

/** Tamanho dos bocados em que sai um XML sem compressão. */
const TAMANHO_BOCADO = 64 * 1024;

const NAO_E_ZIP = 'O ficheiro não é um ZIP válido.';

interface EntradaXml {
  nome: string;
  metodo: number;
  tamanhoComprimido: number;
  posicaoCabecalho: number;
}

function naoEZip(): never {
  throw new Error(NAO_E_ZIP);
}

function ler32(zip: Buffer, posicao: number): number {
  if (posicao < 0 || posicao + 4 > zip.length) naoEZip();
  return zip.readUInt32LE(posicao);
}

/** O registo do fim do diretório central: procura-se de trás para a frente, por causa do comentário. */
function fimDoDiretorio(zip: Buffer): number {
  const limite = Math.max(0, zip.length - TAMANHO_FIM_DO_DIRETORIO - TAMANHO_MAXIMO_COMENTARIO);
  for (let i = zip.length - TAMANHO_FIM_DO_DIRETORIO; i >= limite; i--) {
    if (zip.readUInt32LE(i) === FIM_DO_DIRETORIO) return i;
  }
  return naoEZip();
}

/** A primeira entrada do diretório central cujo nome acaba em .xml (sem distinguir maiúsculas). */
function primeiroXml(zip: Buffer): EntradaXml {
  const fim = fimDoDiretorio(zip);
  const total = zip.readUInt16LE(fim + 10);
  let posicao = zip.readUInt32LE(fim + 16);

  for (let k = 0; k < total; k++) {
    if (ler32(zip, posicao) !== ENTRADA_CENTRAL) naoEZip();
    if (posicao + TAMANHO_ENTRADA_CENTRAL > zip.length) naoEZip();
    const tamanhoNome = zip.readUInt16LE(posicao + 28);
    const inicioNome = posicao + TAMANHO_ENTRADA_CENTRAL;
    const nome = zip.subarray(inicioNome, inicioNome + tamanhoNome).toString('utf8');
    const entrada = {
      nome,
      metodo: zip.readUInt16LE(posicao + 10),
      tamanhoComprimido: zip.readUInt32LE(posicao + 20),
      posicaoCabecalho: zip.readUInt32LE(posicao + 42),
    };
    if (/\.xml$/i.test(nome)) return entrada;
    // Nome, campo extra e comentário da entrada.
    posicao =
      inicioNome + tamanhoNome + zip.readUInt16LE(posicao + 30) + zip.readUInt16LE(posicao + 32);
  }
  throw new Error('O ZIP não tem nenhum ficheiro .xml.');
}

/**
 * Os dados comprimidos da entrada. O tamanho vem do diretório central, por isso as entradas com
 * descritor de dados (tamanho a zero no cabeçalho local) leem-se como as outras.
 */
function dadosDaEntrada(zip: Buffer, entrada: EntradaXml): Buffer {
  const cabecalho = entrada.posicaoCabecalho;
  if (ler32(zip, cabecalho) !== CABECALHO_LOCAL) naoEZip();
  if (cabecalho + TAMANHO_CABECALHO_LOCAL > zip.length) naoEZip();
  const inicio =
    cabecalho +
    TAMANHO_CABECALHO_LOCAL +
    zip.readUInt16LE(cabecalho + 26) +
    zip.readUInt16LE(cabecalho + 28);
  const fim = inicio + entrada.tamanhoComprimido;
  if (fim > zip.length) naoEZip();
  return zip.subarray(inicio, fim);
}

function* emBocados(dados: Buffer): Generator<Buffer> {
  for (let i = 0; i < dados.length; i += TAMANHO_BOCADO)
    yield dados.subarray(i, i + TAMANHO_BOCADO);
}

/**
 * Abre o primeiro `.xml` de um ZIP (sem compressão ou deflate) e devolve-o como stream de bytes, sem
 * os descodificar (a codificação é com o leitor do SAF-T). O ZIP fica todo em memória, porque o
 * diretório central está no fim; o XML descomprimido sai aos bocados (ADR-001, secção 5).
 * Sem ZIP64, ZIPs cifrados nem ZIPs com várias partes.
 */
export async function abrirXmlDoZip(
  zip: Uint8Array | AsyncIterable<Uint8Array>,
): Promise<Readable> {
  const bytes =
    zip instanceof Uint8Array
      ? Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength)
      : await buffer(zip);
  const entrada = primeiroXml(bytes);
  const dados = dadosDaEntrada(bytes, entrada);

  if (entrada.metodo === SEM_COMPRESSAO)
    return Readable.from(emBocados(dados), { objectMode: false });
  if (entrada.metodo === DEFLATE) {
    const xml = createInflateRaw();
    xml.end(dados);
    return xml;
  }
  throw new Error(
    `O ficheiro ${entrada.nome} está comprimido com um método que não é suportado ` +
      `(${entrada.metodo}): só se aceitam ZIPs sem compressão ou com deflate.`,
  );
}
