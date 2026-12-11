// Portado da app Gabinete 1.10.30: app/ccengine.js (fromSaft: o ciclo Journal/Transaction/
// DebitLine|CreditLine, a descrição herdada, a ordem das linhas) e app/contas.js (lerSaft: os
// lançamentos). Mudanças: por streaming (saxes, ADR-001 §5), um lançamento de cada vez por um
// iterador assíncrono, em vez de expressões regulares sobre o XML inteiro em memória; os lançamentos
// saem pela ordem do ficheiro, e a ordem da app (data, período, TransactionID, RecordID) fica numa
// função de comparação para quem junta linhas (decisão do dono, 2026-12-09, no #71); os valores
// passam do texto para Cents com o pacote `dinheiro` (a app usava números com casas decimais); a
// data lê-se com a leitura das datas do Primavera (#64); as linhas de abertura ficam marcadas, sem
// se tirarem; o filtro é só pelo prefixo da conta; um valor, um período ou uma data que não se
// conseguem ler dão erro em português (a app dava NaN, 0 ou falhava). Recusa o SAF-T de faturação,
// como o lerSaftContabilidade. As regras provisórias ⚠️ estão em regras-provisorias.ts.
// A TransactionDate escrita fica também à parte, para as verificações de integridade (#72;
// app/ccengine.js, saftIntegrity, que confere as datas escritas).

import type { Cents } from '@bate-certo/dinheiro';
import {
  compararDatas,
  lerDataPrimavera,
  type DataCivil,
  type DataPrimavera,
  type Lado,
} from '@bate-certo/dominio';

import { lerMontante } from './montante.ts';
import { dataDoLancamento, lancamentoDeApuramento, linhaDeAbertura } from './regras-provisorias.ts';
import {
  CABECALHO,
  criarParserSaft,
  decodificarSaft,
  erroValorInvalido,
  exigirSaftDeContabilidade,
  LANCAMENTOS,
  LeitorPorCaminhos,
  type Campos,
} from './xml-saft.ts';

/** Uma linha de um lançamento (`DebitLine` ou `CreditLine`). */
export type LinhaLancamento = {
  /** `AccountID`. */
  readonly conta: string;
  /** D numa `DebitLine`, C numa `CreditLine`. */
  readonly lado: Lado;
  /** `DebitAmount` ou `CreditAmount`. */
  readonly valor: Cents;
  /** `Description` da linha; sem ela, a do lançamento. */
  readonly descricao: string;
  /** `RecordID`, como vem no ficheiro. */
  readonly recordId: string;
  /** ⚠️ Se é uma linha de abertura (regras-provisorias.ts). Fica marcada: quem usa decide. */
  readonly abertura: boolean;
};

/** Um lançamento do SAF-T (`Transaction`), com as linhas pela ordem do ficheiro. */
export type Lancamento = {
  /** `JournalID` do diário. */
  readonly diario: string;
  /** `TransactionID`. */
  readonly id: string;
  /** `Period`, como vem no ficheiro (0 na abertura, 13 a 16 no apuramento). */
  readonly periodo: number;
  /** A data efetiva: a `TransactionDate`, ou 31/12 nos períodos de apuramento ⚠️. */
  readonly data: DataCivil;
  /**
   * A `TransactionDate` como vem no ficheiro, mesmo nos períodos de apuramento (lida como o
   * Primavera a escreve, #64). As verificações de integridade usam-na, como a app (#72).
   */
  readonly dataEscrita: DataCivil;
  /** `DocArchivalNumber`. */
  readonly numeroDocumento: string;
  /** `Description`. */
  readonly descricao: string;
  /** ⚠️ Se alguma linha (mesmo das que o filtro tira) toca as contas 811 ou 818. */
  readonly apuramento: boolean;
  readonly linhas: readonly LinhaLancamento[];
};

export type OpcoesLancamentos = {
  /**
   * Só as linhas das contas que começam por um destes prefixos (a conciliação bancária só quer as
   * contas 1). Sem prefixos, ou com a lista vazia, todas. Um lançamento sem linhas pedidas não sai.
   */
  readonly prefixos?: readonly string[];
};

/**
 * Lê os lançamentos de um SAF-T de contabilidade, aos bocados (aceita um `ReadStream` do Node ou
 * qualquer fonte de bytes, mesmo com o ficheiro inteiro num só bloco), e devolve-os um a um, pela
 * ordem do ficheiro, sem juntar o ano inteiro em memória. Recusa o SAF-T de faturação.
 */
export async function* lerLancamentos(
  bytes: AsyncIterable<Uint8Array>,
  opcoes: OpcoesLancamentos = {},
): AsyncGenerator<Lancamento> {
  const leitor = new Leitor(opcoes.prefixos ?? []);
  const parser = criarParserSaft(leitor);
  for await (const texto of decodificarSaft(bytes)) {
    parser.write(texto);
    yield* leitor.tirarProntos();
  }
  parser.close();
  leitor.confirmarContabilidade();
}

/** Uma linha com o lançamento a que pertence: o que se ordena ao juntar linhas de vários lançamentos. */
export type LinhaComLancamento = {
  readonly lancamento: Pick<Lancamento, 'data' | 'periodo' | 'id'>;
  readonly linha: Pick<LinhaLancamento, 'recordId'>;
};

/**
 * A ordem das linhas da app: a data efetiva, depois o período, o `TransactionID` (como texto) e o
 * `RecordID` (como número; se não for um número inteiro, conta como 0). Serve para
 * `Array.prototype.sort`, a quem junta as linhas de vários lançamentos (por exemplo, para calcular
 * o saldo linha a linha de uma conta).
 */
export function compararLinhasDeLancamento(a: LinhaComLancamento, b: LinhaComLancamento): number {
  return (
    compararDatas(a.lancamento.data, b.lancamento.data) ||
    a.lancamento.periodo - b.lancamento.periodo ||
    compararTexto(a.lancamento.id, b.lancamento.id) ||
    (lerInteiro(a.linha.recordId) ?? 0) - (lerInteiro(b.linha.recordId) ?? 0)
  );
}

/** Como a app: pelos códigos dos caracteres, sem regras da língua. */
function compararTexto(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Um número inteiro sem sinal, escrito só com algarismos, ou `null`. */
function lerInteiro(texto: string): number | null {
  return /^\d+$/.test(texto) ? Number.parseInt(texto, 10) : null;
}

const DIARIO = `${LANCAMENTOS}/Journal`;
const TRANSACAO = `${DIARIO}/Transaction`;
/** Os elementos das linhas: em qualquer sítio dentro do `Transaction` (no SAF-T, em `Lines`), como na app. */
const TIPOS_DE_LINHA: ReadonlyMap<string, TipoDeLinha> = new Map([
  ['DebitLine', { lado: 'D', campoDoValor: 'DebitAmount' }],
  ['CreditLine', { lado: 'C', campoDoValor: 'CreditAmount' }],
]);

type TipoDeLinha = { readonly lado: Lado; readonly campoDoValor: string };

type LinhaAberta = {
  readonly caminho: string;
  readonly tipo: TipoDeLinha;
  readonly campos: Campos;
};

type LinhaLida = Omit<LinhaLancamento, 'abertura'>;

type TransacaoAberta = {
  /** A linha do ficheiro onde começa, para os erros. */
  readonly linha: number;
  readonly campos: Campos;
  readonly linhas: LinhaLida[];
};

const campo = (campos: Campos, nome: string): string => campos.get(nome) ?? '';

/** Guarda o lançamento que está a passar e junta os que acabaram, até serem tirados. */
class Leitor extends LeitorPorCaminhos {
  private readonly prefixos: readonly string[];
  private readonly cabecalho: Campos = new Map();
  private temLancamentos = false;
  private diario: Campos = new Map();
  private transacao: TransacaoAberta | null = null;
  private linha: LinhaAberta | null = null;
  private prontos: Lancamento[] = [];

  constructor(prefixos: readonly string[]) {
    super();
    this.prefixos = prefixos;
  }

  protected aoAbrir(caminho: string, nome: string, linha: number): void {
    const tipo = TIPOS_DE_LINHA.get(nome);
    if (caminho === LANCAMENTOS) this.temLancamentos = true;
    else if (caminho === DIARIO) this.diario = new Map();
    else if (caminho === TRANSACAO) this.transacao = { linha, campos: new Map(), linhas: [] };
    else if (tipo && this.transacao && !this.linha) {
      this.linha = { caminho, tipo, campos: new Map() };
    }
  }

  protected aoFechar(caminho: string, _nome: string, linha: number): void {
    if (caminho === this.linha?.caminho) this.fecharLinha(this.linha, linha);
    else if (caminho === TRANSACAO && this.transacao) this.fecharTransacao(this.transacao);
    // Com o TaxAccountingBasis, o SAF-T de faturação recusa-se antes do primeiro lançamento.
    else if (caminho === CABECALHO && this.cabecalho.get('TaxAccountingBasis')) {
      this.confirmarContabilidade();
    }
  }

  /** Os lançamentos que acabaram desde a última vez. */
  tirarProntos(): Lancamento[] {
    const prontos = this.prontos;
    this.prontos = [];
    return prontos;
  }

  /**
   * Recusa o SAF-T de faturação, pela mesma regra do `lerSaftContabilidade`. Sem o
   * `TaxAccountingBasis`, só no fim do ficheiro se sabe se há `GeneralLedgerEntries`.
   */
  confirmarContabilidade(): void {
    exigirSaftDeContabilidade(this.cabecalho, this.temLancamentos);
  }

  /** Onde se guardam os filhos do elemento `pai`, se interessarem. */
  protected destino(pai: string): Campos | null {
    if (pai === CABECALHO) return this.cabecalho;
    if (pai === DIARIO) return this.diario;
    if (pai === TRANSACAO) return this.transacao?.campos ?? null;
    if (pai === this.linha?.caminho) return this.linha.campos;
    return null;
  }

  private fecharLinha({ tipo, campos }: LinhaAberta, linha: number): void {
    this.linha = null;
    const conta = campo(campos, 'AccountID');
    const valor = lerMontante(campo(campos, tipo.campoDoValor));
    if (valor === null)
      throw erroValorInvalido(tipo.campoDoValor, `conta ${conta}, linha ${linha}`);
    this.transacao?.linhas.push({
      conta,
      lado: tipo.lado,
      valor,
      descricao: campo(campos, 'Description'),
      recordId: campo(campos, 'RecordID'),
    });
  }

  private fecharTransacao({ linha, campos, linhas }: TransacaoAberta): void {
    this.transacao = null;
    const onde = `lançamento da linha ${linha}`;
    const periodo = lerInteiro(campo(campos, 'Period'));
    if (periodo === null) throw erroValorInvalido('Period', onde);
    const lida = lerDataDoLancamento(campo(campos, 'TransactionDate'), onde);

    const descricao = campo(campos, 'Description');
    const pedidas = linhas
      .filter((l) => this.pedida(l.conta))
      .map((l): LinhaLancamento => {
        const descricaoDaLinha = l.descricao || descricao;
        const abertura = linhaDeAbertura({
          mesEscrito: lida.periodo,
          periodo,
          descricao: descricaoDaLinha,
        });
        return { ...l, descricao: descricaoDaLinha, abertura };
      });
    if (pedidas.length === 0) return;
    this.prontos.push({
      diario: campo(this.diario, 'JournalID'),
      id: campo(campos, 'TransactionID'),
      periodo,
      data: dataDoLancamento(lida.data, periodo),
      dataEscrita: lida.data,
      numeroDocumento: campo(campos, 'DocArchivalNumber'),
      descricao,
      apuramento: lancamentoDeApuramento(linhas.map((l) => l.conta)),
      linhas: pedidas,
    });
  }

  private pedida(conta: string): boolean {
    return this.prefixos.length === 0 || this.prefixos.some((p) => conta.startsWith(p));
  }
}

/** A `TransactionDate` como o Primavera a escreve (#64); sem formato de data, ou impossível, dá erro. */
function lerDataDoLancamento(texto: string, onde: string): DataPrimavera {
  let lida: DataPrimavera | null;
  try {
    lida = lerDataPrimavera(texto);
  } catch {
    // Sem a causa: a mensagem do domínio leva a data lida, e o ErroSaft não leva valores do ficheiro.
    throw erroValorInvalido('TransactionDate', onde);
  }
  if (lida === null) throw erroValorInvalido('TransactionDate', onde);
  return lida;
}
