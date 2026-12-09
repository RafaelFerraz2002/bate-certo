// Portado da app Gabinete 1.10.30: app/ccengine.js (unzipFirstXml, findCentral) e
// app/server/lib/saftauto.js (xmlDoZip). Mudanças: uma só implementação em vez de duas; devolve um
// stream do XML, descomprimido aos bocados com o node:zlib, em vez do XML inteiro em memória; erros
// em português, também quando o diretório central aponta para fora do ficheiro, quando os dados
// comprimidos estão danificados e quando o .xml está cifrado (a app não os distinguia); ignora o
// lixo do macOS (__MACOSX/ e ._), que a app podia escolher (erro da app, decisão do dono no PR #103);
// não confunde a assinatura do fim do diretório escrita dentro do comentário do ZIP (prefere o
// candidato com um diretório central coerente, conferido entrada a entrada, e não vazio); confere o
// CRC-32 do XML com o do diretório central e dá o erro de ficheiro danificado se não bater (a app não
// o confere: desvio autorizado pelo dono, 2026-12-08, no PR #103).
// ⚠️ Provisório: lê só o primeiro .xml (docs/origem-app-gabinete.md).
// Limitação (decisão do dono, 2026-12-09, no PR #103): o ZIP fica todo em memória antes de começar,
// mesmo quando chega como stream, porque o diretório central está no fim do ficheiro; só a saída do
// XML é aos bocados. Num XML sem compressão, isso quer dizer o XML inteiro em memória (dentro do ZIP).
// Ler a entrada aos bocados fica para um ticket próprio, se algum ficheiro real o pedir.

import { Buffer } from 'node:buffer';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { crc32, createInflateRaw } from 'node:zlib';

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
/** Bit 0 das flags de uma entrada: os dados estão cifrados. */
const CIFRADO = 0x01;

/** Tamanho dos bocados em que sai um XML sem compressão. */
const TAMANHO_BOCADO = 64 * 1024;

interface EntradaXml {
  nome: string;
  metodo: number;
  /** CRC-32 do XML descomprimido, do diretório central (certo também com descritor de dados). */
  crc: number;
  tamanhoComprimido: number;
  posicaoCabecalho: number;
}

function naoEZip(): never {
  throw new Error('O ficheiro não é um ZIP válido.');
}

function danificado(nome: string, causa?: unknown): Error {
  return new Error(`O ficheiro ${nome} dentro do ZIP está danificado.`, { cause: causa });
}

/** Uma parte do ZIP. Todas as leituras passam por aqui: se passar do fim, o ZIP não é válido. */
function fatia(zip: Buffer, inicio: number, tamanho: number): Buffer {
  if (inicio + tamanho > zip.length) naoEZip();
  return zip.subarray(inicio, inicio + tamanho);
}

/** Uma estrutura de tamanho fixo, com a assinatura confirmada; os campos leem-se dela. */
function estrutura(zip: Buffer, posicao: number, assinatura: number, tamanho: number): Buffer {
  const vista = fatia(zip, posicao, tamanho);
  if (vista.readUInt32LE(0) !== assinatura) naoEZip();
  return vista;
}

/**
 * Se o diretório central que o candidato a fim do diretório (na posição dada) anuncia é coerente:
 * acaba exatamente onde o candidato começa (sem ZIP64, não há nada entre os dois) e, percorrido
 * entrada a entrada, tem o número de entradas que o candidato diz.
 */
function diretorioCoerente(zip: Buffer, posicao: number, candidato: Buffer): boolean {
  const total = candidato.readUInt16LE(10);
  let entrada = candidato.readUInt32LE(16);
  if (entrada + candidato.readUInt32LE(12) !== posicao) return false;
  for (let k = 0; k < total; k++) {
    if (
      entrada + TAMANHO_ENTRADA_CENTRAL > posicao ||
      zip.readUInt32LE(entrada) !== ENTRADA_CENTRAL
    ) {
      return false;
    }
    // A entrada tem tamanho fixo mais o nome, o campo extra e o comentário.
    entrada +=
      TAMANHO_ENTRADA_CENTRAL +
      zip.readUInt16LE(entrada + 28) +
      zip.readUInt16LE(entrada + 30) +
      zip.readUInt16LE(entrada + 32);
  }
  return entrada === posicao;
}

interface Candidato {
  registo: Buffer;
  /** O comentário que anuncia acaba no fim do ficheiro. */
  noFim: boolean;
  coerente: boolean;
}

/** Os candidatos a fim do diretório, de trás para a frente, dentro do tamanho máximo do comentário. */
function candidatos(zip: Buffer): Candidato[] {
  const limite = Math.max(0, zip.length - TAMANHO_FIM_DO_DIRETORIO - TAMANHO_MAXIMO_COMENTARIO);
  const lista: Candidato[] = [];
  for (let i = zip.length - TAMANHO_FIM_DO_DIRETORIO; i >= limite; i--) {
    if (zip.readUInt32LE(i) !== FIM_DO_DIRETORIO) continue;
    const registo = fatia(zip, i, TAMANHO_FIM_DO_DIRETORIO);
    lista.push({
      registo,
      noFim: i + TAMANHO_FIM_DO_DIRETORIO + registo.readUInt16LE(20) === zip.length,
      coerente: diretorioCoerente(zip, i, registo),
    });
  }
  return lista;
}

/**
 * A ordem de preferência de um candidato (menor é melhor): coerente e com entradas; coerente mas
 * vazio (um diretório vazio cabe num comentário de 22 bytes); incoerente. Em cada grau, primeiro o
 * que acaba no fim do ficheiro e depois o que deixa bytes a mais depois do ZIP.
 */
function prioridade(c: Candidato): number {
  const grau = c.coerente ? (c.registo.readUInt16LE(10) > 0 ? 0 : 2) : 4;
  return grau + (c.noFim ? 0 : 1);
}

/**
 * O registo do fim do diretório central. A assinatura pode aparecer dentro do próprio comentário,
 * por isso fica o candidato com melhor `prioridade`; no empate, o primeiro de trás para a frente,
 * como na app (que fica sempre com o último do ficheiro).
 */
function fimDoDiretorio(zip: Buffer): Buffer {
  let escolhido: Candidato | undefined;
  for (const c of candidatos(zip)) {
    if (!escolhido || prioridade(c) < prioridade(escolhido)) escolhido = c;
  }
  return escolhido?.registo ?? naoEZip();
}

/**
 * Se a entrada pode ser o SAF-T: acaba em .xml (sem distinguir maiúsculas) e não é uma pasta (acaba
 * em /) nem lixo do macOS (dentro de __MACOSX/ ou com o nome a começar por ._). A app podia escolher
 * o __MACOSX/._saft.xml de um ZIP feito no Finder: é um erro, que não se porta.
 */
function eXmlDoSaft(nome: string): boolean {
  const nomeDoFicheiro = nome.slice(nome.lastIndexOf('/') + 1);
  return (
    /\.xml$/i.test(nome) &&
    !nome.endsWith('/') &&
    !/(^|\/)__MACOSX\//.test(nome) &&
    !nomeDoFicheiro.startsWith('._')
  );
}

/** A primeira entrada do diretório central que pode ser o SAF-T (eXmlDoSaft). */
function primeiroXml(zip: Buffer): EntradaXml {
  const fim = fimDoDiretorio(zip);
  const total = fim.readUInt16LE(10);
  let posicao = fim.readUInt32LE(16);

  for (let k = 0; k < total; k++) {
    const central = estrutura(zip, posicao, ENTRADA_CENTRAL, TAMANHO_ENTRADA_CENTRAL);
    const tamanhoNome = central.readUInt16LE(28);
    const nome = fatia(zip, posicao + TAMANHO_ENTRADA_CENTRAL, tamanhoNome).toString('utf8');
    if (eXmlDoSaft(nome)) {
      if (central.readUInt16LE(8) & CIFRADO) {
        throw new Error(
          `O ficheiro ${nome} está protegido com palavra-passe: os ZIPs cifrados não são suportados.`,
        );
      }
      return {
        nome,
        metodo: central.readUInt16LE(10),
        crc: central.readUInt32LE(16),
        tamanhoComprimido: central.readUInt32LE(20),
        posicaoCabecalho: central.readUInt32LE(42),
      };
    }
    // A entrada seguinte vem depois do nome, do campo extra e do comentário.
    posicao +=
      TAMANHO_ENTRADA_CENTRAL + tamanhoNome + central.readUInt16LE(30) + central.readUInt16LE(32);
  }
  throw new Error('O ZIP não tem nenhum ficheiro .xml.');
}

/**
 * Os dados comprimidos da entrada. O tamanho vem do diretório central, por isso as entradas com
 * descritor de dados (tamanho a zero no cabeçalho local) leem-se como as outras.
 */
function dadosDaEntrada(zip: Buffer, entrada: EntradaXml): Buffer {
  const local = estrutura(zip, entrada.posicaoCabecalho, CABECALHO_LOCAL, TAMANHO_CABECALHO_LOCAL);
  const inicio =
    entrada.posicaoCabecalho +
    TAMANHO_CABECALHO_LOCAL +
    local.readUInt16LE(26) +
    local.readUInt16LE(28);
  return fatia(zip, inicio, entrada.tamanhoComprimido);
}

function* emBocados(dados: Buffer): Generator<Buffer> {
  for (let i = 0; i < dados.length; i += TAMANHO_BOCADO)
    yield dados.subarray(i, i + TAMANHO_BOCADO);
}

/**
 * Descomprime aos bocados, à medida que se lê. Um erro do zlib (dados danificados ou cortados) só
 * aparece ao ler o stream, por isso troca-se aqui por um erro em português.
 */
async function* inflar(dados: Buffer, nome: string): AsyncGenerator<Buffer> {
  const inflate = createInflateRaw();
  inflate.end(dados);
  try {
    for await (const bocado of inflate) yield bocado as Buffer;
  } catch (erro) {
    throw danificado(nome, erro);
  }
}

/**
 * Deixa passar os bocados do XML e vai calculando o CRC-32 deles, sem os juntar. No fim, se não bater
 * com o CRC da entrada, o stream acaba com o erro de ficheiro danificado.
 */
async function* conferirCrc(
  bocados: Iterable<Buffer> | AsyncIterable<Buffer>,
  entrada: EntradaXml,
): AsyncGenerator<Buffer> {
  let crc = 0;
  for await (const bocado of bocados) {
    crc = crc32(bocado, crc);
    yield bocado;
  }
  if (crc !== entrada.crc) throw danificado(entrada.nome);
}

/**
 * Abre o primeiro `.xml` de um ZIP (sem compressão ou deflate) e devolve-o como stream de bytes, sem
 * os descodificar (a codificação é com o leitor do SAF-T). O ZIP fica todo em memória, porque o
 * diretório central está no fim; o XML descomprimido sai aos bocados (ADR-001, secção 5).
 * Os erros de dados danificados (deflate inválido ou CRC-32 que não bate) chegam pelo stream, ao ler,
 * depois dos bocados já lidos. Sem ZIP64, ZIPs cifrados
 * (recusados com um erro) nem ZIPs com várias partes.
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

  if (entrada.metodo !== SEM_COMPRESSAO && entrada.metodo !== DEFLATE) {
    throw new Error(
      `O ficheiro ${entrada.nome} está comprimido com um método que não é suportado ` +
        `(${entrada.metodo}): só se aceitam ZIPs sem compressão ou com deflate.`,
    );
  }
  const bocados = entrada.metodo === DEFLATE ? inflar(dados, entrada.nome) : emBocados(dados);
  return Readable.from(conferirCrc(bocados, entrada), { objectMode: false });
}
