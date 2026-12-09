// Portado da app Gabinete 1.10.30: app/ccengine.js (fromSaft: Header, GeneralLedgerAccounts/Account,
// Customer/Supplier) e app/contas.js (lerSaft: a regra da folha). Mudanças: um só leitor por
// streaming (saxes, ADR-001 §5) em vez de expressões regulares sobre o XML inteiro em memória; os
// valores passam do texto para Cents com o pacote `dinheiro`; trata os prefixos de namespace, as
// entidades predefinidas do XML e as numéricas (a app lia vazio um SAF-T com prefixos; as entidades
// declaradas num DTD são recusadas como XML mal formado); erros em português; tipos readonly.
// Decisões do dono (2026-12-09, PR #108): um ficheiro UTF-8 com bytes que não são UTF-8 é recusado
// (a app trocava-os por «�»); o tipo do SAF-T decide-se pelo `TaxAccountingBasis` (C ou I são de
// contabilidade, mesmo sem lançamentos) e, só se faltar, pela falta de `GeneralLedgerEntries`, como
// na app. As regras provisórias ⚠️ estão em regras-provisorias.ts.
//
// Lê o cabeçalho, o plano de contas e as fichas de clientes e fornecedores do SAF-T de
// contabilidade. Os lançamentos ficam para o ticket seguinte: aqui só se confirma que existem.

import { cents, type Cents } from '@bate-certo/dinheiro';
import { SaxesParser } from 'saxes';

import { decodificarXml, ErroCodificacao } from '../xml/decodificar.ts';
import { lerMontante } from './montante.ts';
import {
  campoDeMorada,
  contaEntra,
  contasFolha,
  registarTerceiro,
  saftDeContabilidade,
  type MoradaTerceiro,
  type TerceiroSaft,
} from './regras-provisorias.ts';

export type { MoradaTerceiro, TerceiroSaft };

/** Um SAF-T que não se consegue ler. A mensagem não leva valores nem nomes: só o campo, a conta e a linha. */
export class ErroSaft extends Error {
  override readonly name = 'ErroSaft';
}

export type CabecalhoSaft = {
  /** `AuditFileVersion`. */
  readonly versao: string;
  /** `CompanyName`. */
  readonly empresa: string;
  /** `TaxRegistrationNumber`. */
  readonly nif: string;
  /** `FiscalYear`; `null` se não for um número. */
  readonly exercicio: number | null;
  /** `StartDate`, como vem no ficheiro (AAAA-MM-DD). */
  readonly inicio: string;
  /** `EndDate`, como vem no ficheiro (AAAA-MM-DD). */
  readonly fim: string;
  /** `CompanyAddress`: a rua, e o código postal e a cidade, separados por vírgula. */
  readonly morada: string;
};

export type ContaSaft = {
  /** `AccountID`. */
  readonly id: string;
  /** `AccountDescription`. */
  readonly descricao: string;
  readonly aberturaDebito: Cents;
  readonly aberturaCredito: Cents;
  readonly fechoDebito: Cents;
  readonly fechoCredito: Cents;
  /** Débito menos crédito de abertura. */
  readonly saldoAbertura: Cents;
  /** Débito menos crédito de fecho, como o SAF-T o dá: serve de controlo independente. */
  readonly saldoFecho: Cents;
  /** `GroupingCategory` (GM, ou `null` sem categoria: as outras não entram). */
  readonly categoria: string | null;
  /** `GroupingCode`: a conta-mãe. */
  readonly codigoAgrupamento: string | null;
  /** ⚠️ Se a conta recebe lançamentos (regras-provisorias.ts). */
  readonly folha: boolean;
};

export type SaftContabilidade = {
  readonly cabecalho: CabecalhoSaft;
  readonly contas: readonly ContaSaft[];
  readonly terceiros: readonly TerceiroSaft[];
};

/**
 * Lê o cabeçalho, o plano de contas e os terceiros de um SAF-T de contabilidade, aos bocados (aceita
 * um `ReadStream` do Node ou qualquer fonte de bytes). Recusa o SAF-T de faturação.
 */
export async function lerSaftContabilidade(
  bytes: AsyncIterable<Uint8Array>,
): Promise<SaftContabilidade> {
  const parser = new SaxesParser({ xmlns: true });
  const leitor = new Leitor(() => parser.line);
  parser.on('opentag', (tag) => leitor.abrir(tag.local));
  parser.on('closetag', (tag) => leitor.fechar(tag.local));
  parser.on('text', (texto) => leitor.acrescentar(texto));
  parser.on('cdata', (texto) => leitor.acrescentar(texto));
  parser.on('error', (erro) => {
    throw new ErroSaft(`O ficheiro não é um XML válido (linha ${parser.line}).`, { cause: erro });
  });
  for await (const texto of decodificarSaft(bytes)) parser.write(texto);
  parser.close();
  return leitor.resultado();
}

/** O texto do ficheiro, com os erros de codificação como `ErroSaft`. */
async function* decodificarSaft(bytes: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  try {
    yield* decodificarXml(bytes);
  } catch (erro) {
    if (erro instanceof ErroCodificacao) throw new ErroSaft(erro.message, { cause: erro });
    throw erro;
  }
}

const CABECALHO = 'AuditFile/Header';
const MORADA_DA_EMPRESA = `${CABECALHO}/CompanyAddress`;
const CONTA = 'AuditFile/MasterFiles/GeneralLedgerAccounts/Account';
const FICHAS = new Set(['AuditFile/MasterFiles/Customer', 'AuditFile/MasterFiles/Supplier']);
const LANCAMENTOS = 'AuditFile/GeneralLedgerEntries';

/** Os filhos de um elemento, pelo nome: fica o primeiro de cada nome, como na app. */
type Campos = Map<string, string>;

/** Uma ficha de cliente ou fornecedor, enquanto se lê. */
type Ficha = {
  readonly caminho: string;
  readonly caminhoDaMorada: string;
  readonly campos: Campos;
  /** As moradas de faturação (`BillingAddress`), pela ordem do ficheiro. */
  readonly moradas: Campos[];
};

type ContaLida = Omit<ContaSaft, 'folha'>;

/** Guarda o que interessa enquanto o XML passa, pelo caminho de cada elemento (sem prefixos). */
class Leitor {
  private readonly linha: () => number;
  /** Os caminhos dos elementos abertos, do `AuditFile` ao atual. */
  private readonly caminhos: string[] = [];
  private texto = '';
  private readonly cabecalho: Campos = new Map();
  private readonly moradaDaEmpresa: Campos = new Map();
  private readonly contas = new Map<string, ContaLida>();
  private readonly terceiros = new Map<string, TerceiroSaft>();
  private conta: Campos | null = null;
  private ficha: Ficha | null = null;
  private temLancamentos = false;

  constructor(linha: () => number) {
    this.linha = linha;
  }

  abrir(nome: string): void {
    const pai = this.caminhos.at(-1);
    const caminho = pai === undefined ? nome : `${pai}/${nome}`;
    this.caminhos.push(caminho);
    this.texto = '';
    if (caminho === CONTA) this.conta = new Map();
    if (caminho === LANCAMENTOS) this.temLancamentos = true;
    if (FICHAS.has(caminho)) {
      this.ficha = {
        caminho,
        caminhoDaMorada: `${caminho}/BillingAddress`,
        campos: new Map(),
        moradas: [],
      };
    } else if (caminho === this.ficha?.caminhoDaMorada) this.ficha.moradas.push(new Map());
  }

  acrescentar(texto: string): void {
    this.texto += texto;
  }

  fechar(nome: string): void {
    const caminho = this.caminhos.pop() ?? '';
    const destino = this.destino(this.caminhos.at(-1) ?? '');
    if (destino && !destino.has(nome)) destino.set(nome, this.texto.trim());
    this.texto = '';
    if (caminho === CONTA && this.conta) this.fecharConta(this.conta);
    else if (caminho === this.ficha?.caminho) this.fecharFicha(this.ficha, nome);
  }

  resultado(): SaftContabilidade {
    const base = this.cabecalho.get('TaxAccountingBasis') || null;
    if (!saftDeContabilidade(base, this.temLancamentos)) {
      throw new ErroSaft('É preciso o SAF-T de contabilidade, não o de faturação.');
    }
    const todas = [...this.contas.values()];
    const folhas = contasFolha(todas);
    return {
      cabecalho: lerCabecalho(this.cabecalho, this.moradaDaEmpresa),
      contas: todas
        .filter((c) => contaEntra(c.categoria))
        .map((c) => ({ ...c, folha: folhas.has(c.id) })),
      terceiros: [...this.terceiros.values()],
    };
  }

  /** Onde se guardam os filhos do elemento `pai`, se interessarem. */
  private destino(pai: string): Campos | null {
    if (pai === CABECALHO) return this.cabecalho;
    if (pai === MORADA_DA_EMPRESA) return this.moradaDaEmpresa;
    if (pai === CONTA) return this.conta;
    if (pai === this.ficha?.caminho) return this.ficha.campos;
    if (pai === this.ficha?.caminhoDaMorada) return this.ficha.moradas.at(-1) ?? null;
    return null;
  }

  private fecharConta(campos: Campos): void {
    this.conta = null;
    const id = campos.get('AccountID') ?? '';
    const montante = (nome: string): Cents => {
      const valor = lerMontante(campos.get(nome) ?? '');
      if (valor !== null) return valor;
      throw new ErroSaft(
        `O SAF-T tem um valor inválido em ${nome} (conta ${id}, linha ${this.linha()}).`,
      );
    };
    const aberturaDebito = montante('OpeningDebitBalance');
    const aberturaCredito = montante('OpeningCreditBalance');
    const fechoDebito = montante('ClosingDebitBalance');
    const fechoCredito = montante('ClosingCreditBalance');
    this.contas.set(id, {
      id,
      descricao: campos.get('AccountDescription') ?? '',
      aberturaDebito,
      aberturaCredito,
      fechoDebito,
      fechoCredito,
      saldoAbertura: cents(aberturaDebito - aberturaCredito),
      saldoFecho: cents(fechoDebito - fechoCredito),
      categoria: campos.get('GroupingCategory') || null,
      codigoAgrupamento: campos.get('GroupingCode') || null,
    });
  }

  /** `tipo` é Customer ou Supplier: o NIF está em CustomerTaxID ou SupplierTaxID. */
  private fecharFicha(ficha: Ficha, tipo: string): void {
    this.ficha = null;
    const nif = ficha.campos.get(`${tipo}TaxID`) ?? '';
    const moradas = ficha.moradas.map(lerMoradaDeTerceiro);
    registarTerceiro(this.terceiros, ficha.campos.get('AccountID') ?? '', nif, moradas);
  }
}

function lerCabecalho(campos: Campos, morada: Campos): CabecalhoSaft {
  const texto = (nome: string): string => campos.get(nome) ?? '';
  const localidade = juntar([morada.get('PostalCode'), morada.get('City')], ' ');
  return {
    versao: texto('AuditFileVersion'),
    empresa: texto('CompanyName'),
    nif: texto('TaxRegistrationNumber'),
    exercicio: lerExercicio(texto('FiscalYear')),
    inicio: texto('StartDate'),
    fim: texto('EndDate'),
    morada: juntar([morada.get('AddressDetail'), localidade], ', '),
  };
}

function lerMoradaDeTerceiro(campos: Campos): MoradaTerceiro {
  const campo = (nome: string): string => campoDeMorada(campos.get(nome) ?? '');
  return {
    morada: campo('AddressDetail'),
    localidade: juntar([campo('PostalCode'), campo('City')], ' '),
    pais: campos.get('Country') ?? '',
  };
}

function lerExercicio(texto: string): number | null {
  const ano = /^\d+$/.test(texto) ? Number.parseInt(texto, 10) : 0;
  return ano > 0 ? ano : null;
}

/** Junta as partes que não estão vazias. */
function juntar(partes: readonly (string | undefined)[], separador: string): string {
  return partes.filter((parte) => parte).join(separador);
}
