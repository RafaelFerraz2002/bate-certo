// Demonstração ao gabinete (#189): lê os ficheiros carregados, o SAF-T de contabilidade (XML ou ZIP)
// e os extratos (MT940 ou PDF, com texto ou, se o OCR estiver ligado, digitalizado), com os leitores
// do pacote `ficheiros`. Nada se guarda: os bytes ficam em memória durante o pedido. Os erros saem
// com o código do contrato e o nome do ficheiro, sem citar o conteúdo (ADR-004).

import {
  abrirXmlDoZip,
  criarOcr,
  ErroExtratoSemMovimentos,
  ErroModeloOcr,
  lerExtratoDoPdf,
  lerLancamentos,
  lerMt940,
  lerSaftContabilidade,
  type ImagemDaPagina,
  type Lancamento,
  type Ocr,
  type PaginaLida,
  type SaftContabilidade,
} from '@bate-certo/ficheiros';
import type { ExtratoLido } from '@bate-certo/dominio';

import { ErroDemonstracao, mensagemDe } from './erros.ts';

/** Um ficheiro carregado: o nome com que chegou e os bytes. */
export interface FicheiroCarregado {
  readonly nome: string;
  readonly bytes: Uint8Array;
}

/** O SAF-T lido: o cabeçalho e o plano de contas, e os lançamentos das contas 12. */
export interface SaftLido {
  readonly saft: SaftContabilidade;
  readonly lancamentos: readonly Lancamento[];
}

/** Um extrato lido, com o formato e o que a leitura de um PDF diz de si própria. */
export interface ExtratoCarregado {
  readonly ficheiro: string;
  readonly formato: 'mt940' | 'pdf';
  readonly lido: ExtratoLido;
  /** Num PDF, se se leu do texto, do OCR ou dos dois. */
  readonly modo?: 'texto' | 'ocr' | 'texto-e-ocr';
}

const comeca = (bytes: Uint8Array, assinatura: readonly number[]): boolean =>
  assinatura.every((byte, i) => bytes[i] === byte);

/** `PK\x03\x04`: o início de um ZIP. */
const ZIP = [0x50, 0x4b, 0x03, 0x04];
/** `%PDF-`: o início de um PDF. */
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d];

async function* numSoBocado(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
  yield bytes;
  await Promise.resolve();
}

/**
 * Lê o SAF-T de contabilidade (XML ou o primeiro XML de um ZIP): o cabeçalho e o plano de contas, e
 * os lançamentos das contas 12 (os únicos de que a reconciliação bancária precisa).
 */
export async function lerSaft({ nome, bytes }: FicheiroCarregado): Promise<SaftLido> {
  const fonte = async (): Promise<AsyncIterable<Uint8Array>> =>
    comeca(bytes, ZIP) ? await abrirXmlDoZip(bytes) : numSoBocado(bytes);
  try {
    const saft = await lerSaftContabilidade(await fonte());
    const lancamentos: Lancamento[] = [];
    for await (const lancamento of lerLancamentos(await fonte(), { prefixos: ['12'] })) {
      lancamentos.push(lancamento);
    }
    return { saft, lancamentos };
  } catch (erro) {
    throw new ErroDemonstracao(
      'saft-invalido',
      `Não consegui ler o SAF-T ${nome}: ${mensagemDe(erro)}`,
    );
  }
}

/**
 * O OCR só arranca no primeiro PDF digitalizado, e só se a pasta do modelo estiver configurada:
 * sem ela, a leitura desse PDF dá o erro `extrato-sem-texto`.
 */
export class OcrQuandoPreciso implements Ocr {
  private ocr: Promise<Ocr> | undefined;

  constructor(private readonly pastaDoModelo: string | undefined) {}

  async ocrDaPagina(imagem: ImagemDaPagina, numero?: number): Promise<PaginaLida> {
    if (this.pastaDoModelo === undefined) throw new SemOcr();
    this.ocr ??= criarOcr({ pastaDoModelo: this.pastaDoModelo });
    return (await this.ocr).ocrDaPagina(imagem, numero);
  }

  async terminar(): Promise<void> {
    const ocr = this.ocr;
    this.ocr = undefined;
    // Um OCR que não chegou a arrancar não tem nada para terminar.
    if (ocr !== undefined) await ocr.then((o) => o.terminar()).catch(() => undefined);
  }
}

/** O PDF precisa de OCR e o OCR não está ligado nesta instalação. */
class SemOcr extends Error {
  override readonly name = 'SemOcr';
}

/** Lê um extrato: um PDF pelo `lerExtratoDoPdf` (#82, #83); o resto, como MT940. */
export async function lerExtrato(
  { nome, bytes }: FicheiroCarregado,
  ocr: Ocr,
  anoPorOmissao: number | undefined,
): Promise<ExtratoCarregado> {
  if (!comeca(bytes, PDF)) {
    try {
      // O MT940 é ASCII; o latin1 não falha com um byte fora dele (o leitor recusa-o depois).
      const lido = lerMt940(new TextDecoder('latin1').decode(bytes));
      return { ficheiro: nome, formato: 'mt940', lido };
    } catch (erro) {
      throw new ErroDemonstracao(
        'extrato-invalido',
        `Não consegui ler o extrato ${nome} (nem PDF nem MT940): ${mensagemDe(erro)}`,
      );
    }
  }
  try {
    const leitura = await lerExtratoDoPdf(bytes, {
      ocr,
      ...(anoPorOmissao !== undefined && { anoPorOmissao }),
    });
    return { ficheiro: nome, formato: 'pdf', lido: leitura.extrato, modo: leitura.modo };
  } catch (erro) {
    if (erro instanceof SemOcr) {
      throw new ErroDemonstracao(
        'extrato-sem-texto',
        `O extrato ${nome} parece digitalizado (não tem texto que se leia) e o OCR não está ligado nesta instalação.`,
      );
    }
    if (erro instanceof ErroModeloOcr || erro instanceof ErroExtratoSemMovimentos) {
      throw new ErroDemonstracao(
        'extrato-sem-texto',
        `Não consegui ler os movimentos do extrato ${nome}: ${mensagemDe(erro)}`,
      );
    }
    throw new ErroDemonstracao(
      'extrato-invalido',
      `Não consegui ler o extrato ${nome}: ${mensagemDe(erro)}`,
    );
  }
}
