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
// Para as verificações de integridade (#72; app/ccengine.js, saftIntegrity), lê também os totais de
// controlo do GeneralLedgerEntries, o plano de contas inteiro (com as contas agregadoras) e cada ficha
// de cliente e de fornecedor, como vem no ficheiro, com o nome (#139).
//
// Lê o cabeçalho, o plano de contas e as fichas de clientes e fornecedores do SAF-T de
// contabilidade. Os lançamentos lê-os o ler-lancamentos.ts (#71): aqui só se confirma que existem.
// O parser e a descodificação, partilhados pelos dois, estão em xml-saft.ts.

import { cents, type Cents } from '@bate-certo/dinheiro';

import { lerMontante } from './montante.ts';
import {
  campoDeMorada,
  contaEntra,
  contasFolha,
  registarTerceiro,
  type MoradaTerceiro,
  type TerceiroSaft,
} from './regras-provisorias.ts';
import {
  CABECALHO,
  criarParserSaft,
  decodificarSaft,
  erroValorInvalido,
  ErroSaft,
  exigirSaftDeContabilidade,
  LANCAMENTOS,
  LeitorPorCaminhos,
  type Campos,
} from './xml-saft.ts';

export { ErroSaft };
export type { MoradaTerceiro, TerceiroSaft };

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

/** Os totais de controlo do `GeneralLedgerEntries`. ⚠️ Como na app, um total em falta ou vazio é zero. */
export type TotaisSaft = {
  /** `NumberOfEntries`: o número de lançamentos. */
  readonly lancamentos: number;
  /** `TotalDebit`. */
  readonly debito: Cents;
  /** `TotalCredit`. */
  readonly credito: Cents;
};

/** Uma ficha de cliente (`Customer`) ou de fornecedor (`Supplier`), como vem no ficheiro. */
export type FichaSaft = {
  /** `AccountID`; vazio se faltar. */
  readonly conta: string;
  /** `CustomerTaxID` ou `SupplierTaxID`; vazio se faltar. */
  readonly nif: string;
  /** `CompanyName`, sem os espaços à volta; vazio se faltar ou se só tiver espaços. */
  readonly nome: string;
};

export type SaftContabilidade = {
  readonly cabecalho: CabecalhoSaft;
  /** As contas que entram (⚠️ as GM e as sem categoria). */
  readonly contas: readonly ContaSaft[];
  /**
   * Todas as contas do plano, de todas as categorias, pela ordem do ficheiro. Uma por `AccountID`:
   * uma conta repetida fica com os dados da última, no lugar da primeira (como na app).
   */
  readonly planoDeContas: readonly ContaSaft[];
  /** Um NIF e uma morada por conta (regras-provisorias.ts). */
  readonly terceiros: readonly TerceiroSaft[];
  /** Todas as fichas de clientes e fornecedores, pela ordem do ficheiro. */
  readonly fichas: readonly FichaSaft[];
  readonly totais: TotaisSaft;
};

/**
 * Lê o cabeçalho, o plano de contas e os terceiros de um SAF-T de contabilidade, aos bocados (aceita
 * um `ReadStream` do Node ou qualquer fonte de bytes). Recusa o SAF-T de faturação.
 */
export async function lerSaftContabilidade(
  bytes: AsyncIterable<Uint8Array>,
): Promise<SaftContabilidade> {
  const leitor = new Leitor();
  const parser = criarParserSaft(leitor);
  for await (const texto of decodificarSaft(bytes)) parser.write(texto);
  parser.close();
  return leitor.resultado();
}

const MORADA_DA_EMPRESA = `${CABECALHO}/CompanyAddress`;
const CONTA = 'AuditFile/MasterFiles/GeneralLedgerAccounts/Account';
const FICHAS = new Set(['AuditFile/MasterFiles/Customer', 'AuditFile/MasterFiles/Supplier']);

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
class Leitor extends LeitorPorCaminhos {
  private readonly cabecalho: Campos = new Map();
  private readonly moradaDaEmpresa: Campos = new Map();
  private readonly contas = new Map<string, ContaLida>();
  private readonly terceiros = new Map<string, TerceiroSaft>();
  private readonly fichas: FichaSaft[] = [];
  private readonly totais: Campos = new Map();
  private conta: Campos | null = null;
  private ficha: Ficha | null = null;
  private temLancamentos = false;

  protected aoAbrir(caminho: string): void {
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

  protected aoFechar(caminho: string, nome: string, linha: number): void {
    if (caminho === CONTA && this.conta) this.fecharConta(this.conta, linha);
    else if (caminho === this.ficha?.caminho) this.fecharFicha(this.ficha, nome);
  }

  resultado(): SaftContabilidade {
    exigirSaftDeContabilidade(this.cabecalho, this.temLancamentos);
    const todas = [...this.contas.values()];
    const folhas = contasFolha(todas);
    const planoDeContas = todas.map((c) => ({ ...c, folha: folhas.has(c.id) }));
    return {
      cabecalho: lerCabecalho(this.cabecalho, this.moradaDaEmpresa),
      contas: planoDeContas.filter((c) => contaEntra(c.categoria)),
      planoDeContas,
      terceiros: [...this.terceiros.values()],
      fichas: this.fichas,
      totais: lerTotais(this.totais),
    };
  }

  /** Onde se guardam os filhos do elemento `pai`, se interessarem. */
  protected destino(pai: string): Campos | null {
    if (pai === CABECALHO) return this.cabecalho;
    if (pai === MORADA_DA_EMPRESA) return this.moradaDaEmpresa;
    if (pai === CONTA) return this.conta;
    if (pai === LANCAMENTOS) return this.totais;
    if (pai === this.ficha?.caminho) return this.ficha.campos;
    if (pai === this.ficha?.caminhoDaMorada) return this.ficha.moradas.at(-1) ?? null;
    return null;
  }

  private fecharConta(campos: Campos, linha: number): void {
    this.conta = null;
    const id = campos.get('AccountID') ?? '';
    const montante = (nome: string): Cents =>
      montanteOuErro(campos, nome, `conta ${id}, linha ${linha}`);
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
    const conta = ficha.campos.get('AccountID') ?? '';
    const nif = ficha.campos.get(`${tipo}TaxID`) ?? '';
    const moradas = ficha.moradas.map(lerMoradaDeTerceiro);
    registarTerceiro(this.terceiros, conta, nif, moradas);
    this.fichas.push({ conta, nif, nome: ficha.campos.get('CompanyName') ?? '' });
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

/** Um valor em cêntimos; vazio ou em falta é zero (montante.ts) e um que não se lê dá erro. */
function montanteOuErro(campos: Campos, nome: string, onde: string): Cents {
  const valor = lerMontante(campos.get(nome) ?? '');
  if (valor !== null) return valor;
  throw erroValorInvalido(nome, onde);
}

/** Os totais de controlo; um valor que não se lê dá erro, como nos saldos das contas. */
function lerTotais(campos: Campos): TotaisSaft {
  const onde = 'GeneralLedgerEntries';
  // ⚠️ Como a app, um número de lançamentos em falta ou vazio é zero (e não se confere, #72).
  const numero = (campos.get('NumberOfEntries') ?? '') || '0';
  // Um número que não cabe nos inteiros exatos (Number.MAX_SAFE_INTEGER) seria lido arredondado.
  const lancamentos = /^\d+$/.test(numero) ? Number.parseInt(numero, 10) : Number.NaN;
  if (!Number.isSafeInteger(lancamentos)) throw erroValorInvalido('NumberOfEntries', onde);
  return {
    lancamentos,
    debito: montanteOuErro(campos, 'TotalDebit', onde),
    credito: montanteOuErro(campos, 'TotalCredit', onde),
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
