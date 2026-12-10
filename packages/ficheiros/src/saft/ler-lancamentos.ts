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

import type { Cents } from '@bate-certo/dinheiro';
import {
  compararDatas,
  lerDataPrimavera,
  type DataCivil,
  type DataPrimavera,
  type Lado,
} from '@bate-certo/dominio';

import { lerMontante } from './montante.ts';
import {
  dataDoLancamento,
  lancamentoDeApuramento,
  linhaDeAbertura,
  saftDeContabilidade,
} from './regras-provisorias.ts';
import {
  criarParserSaft,
  decodificarSaft,
  ErroSaft,
  MENSAGEM_SAFT_DE_FATURACAO,
  type LeitorXml,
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
 * qualquer fonte de bytes), e devolve-os um a um, pela ordem do ficheiro, sem juntar o ano inteiro
 * em memória. Recusa o SAF-T de faturação.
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
  leitor.confirmarContabilidade(true);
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
    numeroDoRegisto(a.linha.recordId) - numeroDoRegisto(b.linha.recordId)
  );
}

/** Como a app: pelos códigos dos caracteres, sem regras da língua. */
function compararTexto(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function numeroDoRegisto(recordId: string): number {
  return lerInteiro(recordId) ?? 0;
}

/** Um número inteiro sem sinal, escrito só com algarismos, ou `null`. */
function lerInteiro(texto: string): number | null {
  return /^\d+$/.test(texto) ? Number.parseInt(texto, 10) : null;
}

const CABECALHO = 'AuditFile/Header';
const LANCAMENTOS = 'AuditFile/GeneralLedgerEntries';
const DIARIO = `${LANCAMENTOS}/Journal`;
const TRANSACAO = `${DIARIO}/Transaction`;
/** Os elementos das linhas: em qualquer sítio dentro do `Transaction` (no SAF-T, em `Lines`), como na app. */
const LADOS: ReadonlyMap<string, Lado> = new Map([
  ['DebitLine', 'D'],
  ['CreditLine', 'C'],
]);
const CAMPO_DO_VALOR: Readonly<Record<Lado, string>> = { D: 'DebitAmount', C: 'CreditAmount' };

/** Os filhos de um elemento, pelo nome: fica o primeiro de cada nome, como na app. */
type Campos = Map<string, string>;

type LinhaAberta = { readonly caminho: string; readonly lado: Lado; readonly campos: Campos };

type LinhaLida = Omit<LinhaLancamento, 'abertura'>;

type TransacaoAberta = {
  /** A linha do ficheiro onde começa, para os erros. */
  readonly linha: number;
  readonly campos: Campos;
  readonly linhas: LinhaLida[];
};

const campo = (campos: Campos, nome: string): string => campos.get(nome) ?? '';

/** Guarda o lançamento que está a passar e junta os que acabaram, até serem tirados. */
class Leitor implements LeitorXml {
  private readonly prefixos: readonly string[];
  /** Os caminhos dos elementos abertos, do `AuditFile` ao atual (sem prefixos). */
  private readonly caminhos: string[] = [];
  private texto = '';
  private readonly cabecalho: Campos = new Map();
  private temLancamentos = false;
  private diario: Campos = new Map();
  private transacao: TransacaoAberta | null = null;
  private linha: LinhaAberta | null = null;
  private prontos: Lancamento[] = [];

  constructor(prefixos: readonly string[]) {
    this.prefixos = prefixos;
  }

  abrir(nome: string, linha: number): void {
    const pai = this.caminhos.at(-1);
    const caminho = pai === undefined ? nome : `${pai}/${nome}`;
    this.caminhos.push(caminho);
    this.texto = '';
    const lado = LADOS.get(nome);
    if (caminho === LANCAMENTOS) this.temLancamentos = true;
    else if (caminho === DIARIO) this.diario = new Map();
    else if (caminho === TRANSACAO) this.transacao = { linha, campos: new Map(), linhas: [] };
    else if (lado && this.transacao && !this.linha) {
      this.linha = { caminho, lado, campos: new Map() };
    }
  }

  acrescentar(texto: string): void {
    this.texto += texto;
  }

  fechar(nome: string, linha: number): void {
    const caminho = this.caminhos.pop() ?? '';
    const destino = this.destino(this.caminhos.at(-1) ?? '');
    if (destino && !destino.has(nome)) destino.set(nome, this.texto.trim());
    this.texto = '';
    if (caminho === this.linha?.caminho) this.fecharLinha(this.linha, linha);
    else if (caminho === TRANSACAO && this.transacao) this.fecharTransacao(this.transacao);
    else if (caminho === CABECALHO) this.confirmarContabilidade(false);
  }

  /** Os lançamentos que acabaram desde a última vez. */
  tirarProntos(): Lancamento[] {
    const prontos = this.prontos;
    this.prontos = [];
    return prontos;
  }

  /**
   * Recusa o SAF-T de faturação, pela mesma regra do `lerSaftContabilidade`. Com o
   * `TaxAccountingBasis`, decide-se no fim do cabeçalho, antes do primeiro lançamento; sem ele, só
   * no fim do ficheiro se sabe se há `GeneralLedgerEntries`.
   */
  confirmarContabilidade(fimDoFicheiro: boolean): void {
    const base = this.cabecalho.get('TaxAccountingBasis') || null;
    if (base === null && !fimDoFicheiro) return;
    if (!saftDeContabilidade(base, this.temLancamentos)) {
      throw new ErroSaft(MENSAGEM_SAFT_DE_FATURACAO);
    }
  }

  /** Onde se guardam os filhos do elemento `pai`, se interessarem. */
  private destino(pai: string): Campos | null {
    if (pai === CABECALHO) return this.cabecalho;
    if (pai === DIARIO) return this.diario;
    if (pai === TRANSACAO) return this.transacao?.campos ?? null;
    if (pai === this.linha?.caminho) return this.linha.campos;
    return null;
  }

  private fecharLinha({ lado, campos }: LinhaAberta, linha: number): void {
    this.linha = null;
    const conta = campo(campos, 'AccountID');
    const nomeDoValor = CAMPO_DO_VALOR[lado];
    const valor = lerMontante(campo(campos, nomeDoValor));
    if (valor === null) {
      throw new ErroSaft(
        `O SAF-T tem um valor inválido em ${nomeDoValor} (conta ${conta}, linha ${linha}).`,
      );
    }
    this.transacao?.linhas.push({
      conta,
      lado,
      valor,
      descricao: campo(campos, 'Description'),
      recordId: campo(campos, 'RecordID'),
    });
  }

  private fecharTransacao({ linha, campos, linhas }: TransacaoAberta): void {
    this.transacao = null;
    const invalido = (nome: string) =>
      new ErroSaft(`O SAF-T tem um valor inválido em ${nome} (lançamento da linha ${linha}).`);
    const periodo = lerInteiro(campo(campos, 'Period'));
    if (periodo === null) throw invalido('Period');
    const lida = lerData(campo(campos, 'TransactionDate'));
    if (lida === null) throw invalido('TransactionDate');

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

/** A data como o Primavera a escreve (#64), ou `null` se não for uma data que exista. */
function lerData(texto: string): DataPrimavera | null {
  try {
    return lerDataPrimavera(texto);
  } catch {
    return null;
  }
}
