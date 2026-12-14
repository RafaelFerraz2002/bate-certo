// Portado da app Gabinete 1.10.30: app/ccengine.js (saftIntegrity; o NIF com o nifValido, que porta
// o nifOk, #65). Mudanças: corre sobre os registos do leitor do SAF-T (#70, #71), e não sobre o XML
// com expressões regulares, e aceita os lançamentos aos poucos, como o leitor os dá; o resultado tem
// um código, três estados (passou, falhou, a confirmar; a app usa true, false e null) e os números
// como valores, além do texto; dinheiro em Cents; a chave dos lançamentos repetidos não tem
// ambiguidades; nos itens das verificações 9 e 10, uma ficha sem nome, ou com o nome só com espaços,
// leva só a conta, sem o espaço a mais da app (decisão do dono, #139); uma data do exercício
// impossível conta como sem data (decisão do dono, 2026-12-11, #72); o detalhe da
// verificação 6 conta os lançamentos a ver, e não os problemas (a app contava um duas vezes); o
// detalhe e o valor dos NIFs inválidos da verificação 9 contam NIFs distintos, como os verificados,
// e os itens continuam a ser um por ficha (a app contava as fichas: erro da app, decisão do dono,
// 2026-12-11, #72).
//
// R4 (importações): antes de se usar um SAF-T, confirma-se que é coerente. As 11 verificações e as
// suas exceções são provisórias ⚠️, como na app, até o gabinete as validar (docs/modelo-dominio.md).

import { cents, formatar, somar, type Cents } from '@bate-certo/dinheiro';

import { tipoDeConta, type Lado } from './contas-snc.ts';
import { compararDatas, formatarData, type DataCivil } from './data-civil.ts';
import { lerDataPrimavera } from './data-primavera.ts';
import { NIF_CONSUMIDOR_FINAL, nifValido } from './nif.ts';
import { normalizarTexto } from './texto.ts';

/** ⚠️ Constantes provisórias das verificações, copiadas da app Gabinete 1.10.30 (`saftIntegrity`). */
export const VERIFICACOES_SAFT = Object.freeze({
  /** A categoria das contas de movimento (`GroupingCategory`): as do balancete e dos saldos. */
  categoriaDeMovimento: 'GM',
  /** O mês da data só se confere nos períodos normais (sem a abertura, 0, e o apuramento, 13–16). */
  primeiroPeriodoNormal: 1,
  ultimoPeriodoNormal: 12,
  /** A conta das fichas sem conta própria no Primavera: o NIF não se confere. */
  contaDesconhecida: 'Desconhecido',
  /** Só se confere o dígito de controlo de um NIF com 9 algarismos (um estrangeiro, ou com PT, não). */
  nifConferido: /^\d{9}$/,
});

/** Uma conta do plano (de qualquer categoria), como o leitor do SAF-T a dá. */
export type ContaDoPlano = {
  readonly id: string;
  readonly descricao: string;
  /** Débito menos crédito de abertura. */
  readonly saldoAbertura: Cents;
  /** Débito menos crédito de fecho. */
  readonly saldoFecho: Cents;
  readonly categoria: string | null;
  /** A conta agregadora (`GroupingCode`). */
  readonly codigoAgrupamento: string | null;
};

/** Uma ficha de cliente ou de fornecedor, como vem no SAF-T. */
export type FichaDeTerceiro = {
  readonly conta: string;
  readonly nif: string;
  /** `CompanyName`; vazio (ou só com espaços) se a ficha não tiver nome. */
  readonly nome: string;
};

export type LinhaParaVerificar = {
  readonly conta: string;
  readonly lado: Lado;
  readonly valor: Cents;
};

export type LancamentoParaVerificar = {
  readonly id: string;
  /** `Period`. */
  readonly periodo: number;
  /**
   * A `TransactionDate` lida com o `lerDataPrimavera`, antes do ajuste pelo `Period` que dá a data
   * efetiva (nos períodos de apuramento, 31/12): como na app. Não é o texto literal do ficheiro: um
   * mês 00 escrito passa a 01/01 e um mês de 13 a 15 passa a 31/12, também como na app.
   */
  readonly dataEscrita: DataCivil;
  readonly descricao: string;
  readonly linhas: readonly LinhaParaVerificar[];
};

/** O que as verificações leem de um SAF-T de contabilidade: o que os leitores do SAF-T dão. */
export type RegistosSaft = {
  /** `StartDate` e `EndDate`, como vêm no ficheiro. */
  readonly cabecalho: { readonly inicio: string; readonly fim: string };
  /** Os totais de controlo do `GeneralLedgerEntries`; zero quando faltam. */
  readonly totais: {
    readonly lancamentos: number;
    readonly debito: Cents;
    readonly credito: Cents;
  };
  readonly planoDeContas: readonly ContaDoPlano[];
  readonly fichas: readonly FichaDeTerceiro[];
  /** Os lançamentos, de uma vez ou aos poucos (o `lerLancamentos` dá um iterador assíncrono). */
  readonly lancamentos: Iterable<LancamentoParaVerificar> | AsyncIterable<LancamentoParaVerificar>;
};

/** Passou, falhou, ou fica para uma pessoa confirmar (muitas vezes não é um erro). */
export type ResultadoVerificacao = 'passou' | 'falhou' | 'a_confirmar';

/** As 11 verificações, pela ordem em que saem (a da app). */
export type CodigoVerificacaoSaft =
  | 'lancamentos-equilibrados'
  | 'totais-do-cabecalho'
  | 'balancete-equilibrado'
  | 'abertura-movimentos-fecho'
  | 'contas-agregadoras'
  | 'datas-e-periodos'
  | 'contas-no-plano'
  | 'lancamentos-repetidos'
  | 'nifs-validos'
  | 'nif-em-varias-contas'
  | 'contas-sem-ficha';

export type VerificacaoSaft = {
  readonly codigo: CodigoVerificacaoSaft;
  readonly resultado: ResultadoVerificacao;
  /** O que se verifica, para mostrar. */
  readonly etiqueta: string;
  /** O resumo do resultado, para mostrar. */
  readonly detalhe: string;
  /** Um texto por caso a ver (lançamento, conta ou NIF). */
  readonly itens: readonly string[];
  /** Os números do resultado (contagens e valores em cêntimos), para não se tirarem do texto. */
  readonly valores: Readonly<Record<string, number>>;
};

/**
 * ⚠️ As verificações de integridade de um SAF-T de contabilidade (R4), como na app Gabinete:
 * 1. cada lançamento equilibrado (R9);
 * 2. os totais do `GeneralLedgerEntries` = os calculados, só os que lá estão e não são zero;
 * 3. o balancete equilibrado: as aberturas das contas GM somam zero, e os fechos também;
 * 4. abertura + movimentos = fecho, em cada conta GM;
 * 5. cada agregadora = a soma das filhas (pelo `GroupingCode`), na abertura e no fecho;
 * 6. as datas dentro do exercício, e o mês da data = o período (só nos períodos 1–12);
 * 7. as contas das linhas existem no plano (só aparece se falhar);
 * 8. lançamentos repetidos (a mesma data, as mesmas linhas e a mesma descrição) → a confirmar;
 * 9. os NIFs das fichas válidos (menos a conta «Desconhecido» e o consumidor final);
 * 10. o mesmo NIF em várias contas → sempre a confirmar (só informação);
 * 11. contas 21 e 22 com saldo ou movimento líquido sem ficha com NIF (as fichas que a 9 deixa de
 *     fora não contam) → a confirmar (só aparece com casos).
 *
 * Nos itens da 9 e da 10, a conta leva o nome da ficha, quando tem (#139).
 */
export async function verificarSaft(registos: RegistosSaft): Promise<readonly VerificacaoSaft[]> {
  const contas = new Map(registos.planoDeContas.map((c) => [c.id, c]));
  const lidos = await percorrerLancamentos(registos.lancamentos, contas, exercicio(registos));
  const deMovimento = [...contas.values()].filter(
    (c) => c.categoria === VERIFICACOES_SAFT.categoriaDeMovimento,
  );
  const fichas = agruparFichas(registos.fichas);
  return [
    lancamentosEquilibrados(lidos),
    totaisDoCabecalho(registos.totais, lidos),
    balanceteEquilibrado(deMovimento),
    aberturaMovimentosFecho(deMovimento, lidos.movimentos),
    contasAgregadoras(contas),
    datasEPeriodos(lidos),
    ...contasNoPlano(lidos),
    lancamentosRepetidos(lidos),
    nifsValidos(fichas),
    nifEmVariasContas(fichas),
    ...contasSemFicha(deMovimento, lidos.movimentos, fichas),
  ];
}

const passouOuFalhou = (ok: boolean): ResultadoVerificacao => (ok ? 'passou' : 'falhou');

type Exercicio = { readonly inicio: DataCivil; readonly fim: DataCivil } | null;

/** O início e o fim do exercício; `null` se algum não for uma data (e aí não se conferem as datas). */
function exercicio({ cabecalho }: RegistosSaft): Exercicio {
  const inicio = lerData(cabecalho.inicio);
  const fim = lerData(cabecalho.fim);
  return inicio && fim ? { inicio, fim } : null;
}

function lerData(texto: string): DataCivil | null {
  try {
    return lerDataPrimavera(texto)?.data ?? null;
  } catch {
    // Uma data impossível (por exemplo, 30/02): como sem data.
    return null;
  }
}

/** O primeiro lançamento de cada assinatura; os outros ids só se guardam quando ela se repete. */
type Assinatura = {
  readonly id: string;
  readonly valor: Cents;
  readonly descricao: string;
  repetidos: string[] | null;
};

/** O que se junta numa só passagem pelos lançamentos. */
type Lidos = {
  lancamentos: number;
  debito: Cents;
  credito: Cents;
  readonly desequilibrados: string[];
  readonly foraDoExercicio: string[];
  readonly foraDoPeriodo: string[];
  /** Os lançamentos com algum problema de data: um lançamento pode estar nas duas listas acima. */
  comDatasAVer: number;
  readonly desconhecidas: Set<string>;
  /** Débito menos crédito das linhas de cada conta do plano. */
  readonly movimentos: Map<string, Cents>;
  readonly assinaturas: Map<string, Assinatura>;
};

async function percorrerLancamentos(
  lancamentos: RegistosSaft['lancamentos'],
  contas: ReadonlyMap<string, ContaDoPlano>,
  datas: Exercicio,
): Promise<Lidos> {
  const lidos: Lidos = {
    lancamentos: 0,
    debito: cents(0),
    credito: cents(0),
    desequilibrados: [],
    foraDoExercicio: [],
    foraDoPeriodo: [],
    comDatasAVer: 0,
    desconhecidas: new Set(),
    movimentos: new Map(),
    assinaturas: new Map(),
  };
  for await (const lancamento of lancamentos) {
    lidos.lancamentos += 1;
    const { debito, credito } = somarLinhas(lancamento, contas, lidos);
    lidos.debito = somar([lidos.debito, debito]);
    lidos.credito = somar([lidos.credito, credito]);
    if (debito !== credito) {
      lidos.desequilibrados.push(
        `${lancamento.id}: débito ${formatar(debito)} ≠ crédito ${formatar(credito)}`,
      );
    }
    conferirDatas(lancamento, datas, lidos);
    registarAssinatura(lancamento, debito, lidos.assinaturas);
  }
  return lidos;
}

/** Os totais do lançamento; junta cada linha aos movimentos da conta, ou às contas desconhecidas. */
function somarLinhas(
  { linhas }: LancamentoParaVerificar,
  contas: ReadonlyMap<string, ContaDoPlano>,
  lidos: Lidos,
): { debito: Cents; credito: Cents } {
  let debito = cents(0);
  let credito = cents(0);
  for (const { conta, lado, valor } of linhas) {
    if (lado === 'D') debito = somar([debito, valor]);
    else credito = somar([credito, valor]);
    if (contas.has(conta)) {
      const movimento = lado === 'D' ? valor : cents(0 - valor);
      lidos.movimentos.set(conta, somar([lidos.movimentos.get(conta) ?? cents(0), movimento]));
    } else lidos.desconhecidas.add(conta);
  }
  return { debito, credito };
}

function conferirDatas(
  { id, periodo, dataEscrita: data }: LancamentoParaVerificar,
  datas: Exercicio,
  lidos: Lidos,
): void {
  const fora =
    datas !== null && (compararDatas(data, datas.inicio) < 0 || compararDatas(data, datas.fim) > 0);
  if (fora) lidos.foraDoExercicio.push(`${id}: data ${formatarData(data)} fora do exercício`);
  const { primeiroPeriodoNormal, ultimoPeriodoNormal } = VERIFICACOES_SAFT;
  const mesErrado =
    periodo >= primeiroPeriodoNormal && periodo <= ultimoPeriodoNormal && data.mes !== periodo;
  if (mesErrado) {
    lidos.foraDoPeriodo.push(`${id}: período ${periodo} com data ${formatarData(data)}`);
  }
  if (fora || mesErrado) lidos.comDatasAVer += 1;
}

/**
 * ⚠️ Dois lançamentos são repetidos com a mesma data, o mesmo conjunto de linhas (conta, lado e valor,
 * por qualquer ordem) e a mesma descrição, sem contar acentos nem maiúsculas.
 */
function registarAssinatura(
  { id, dataEscrita: data, descricao, linhas }: LancamentoParaVerificar,
  debito: Cents,
  assinaturas: Map<string, Assinatura>,
): void {
  const partes = linhas.map((l) => `${l.conta}${l.lado}${l.valor}`).sort();
  const dia = data.ano * 10_000 + data.mes * 100 + data.dia;
  const chave = JSON.stringify([dia, partes, normalizarTexto(descricao)]);
  const primeira = assinaturas.get(chave);
  if (primeira) (primeira.repetidos ??= []).push(id);
  else assinaturas.set(chave, { id, valor: debito, descricao, repetidos: null });
}

function lancamentosEquilibrados(lidos: Lidos): VerificacaoSaft {
  const n = lidos.desequilibrados.length;
  return {
    codigo: 'lancamentos-equilibrados',
    resultado: passouOuFalhou(n === 0),
    etiqueta: 'Cada lançamento está equilibrado (débito = crédito)',
    detalhe: n ? `${n} lançamento(s) desequilibrado(s)` : `${lidos.lancamentos} lançamentos`,
    itens: lidos.desequilibrados,
    valores: { lancamentos: lidos.lancamentos, desequilibrados: n },
  };
}

/** ⚠️ Só se confere um total que o cabeçalho tenha e que não seja zero. */
function totaisDoCabecalho(totais: RegistosSaft['totais'], lidos: Lidos): VerificacaoSaft {
  const bate = (doCabecalho: number, calculado: number) =>
    doCabecalho === 0 || doCabecalho === calculado;
  const ok =
    bate(totais.lancamentos, lidos.lancamentos) &&
    bate(totais.debito, lidos.debito) &&
    bate(totais.credito, lidos.credito);
  const resumo = (t: RegistosSaft['totais']) =>
    `${t.lancamentos} lanç., D ${formatar(t.debito)}, C ${formatar(t.credito)}`;
  return {
    codigo: 'totais-do-cabecalho',
    resultado: passouOuFalhou(ok),
    etiqueta: 'Totais do cabeçalho do SAF-T = soma dos lançamentos',
    detalhe: `cabeçalho: ${resumo(totais)} · calculado: ${resumo(lidos)}`,
    itens: [],
    valores: {
      lancamentosNoCabecalho: totais.lancamentos,
      debitoNoCabecalho: totais.debito,
      creditoNoCabecalho: totais.credito,
      lancamentosCalculados: lidos.lancamentos,
      debitoCalculado: lidos.debito,
      creditoCalculado: lidos.credito,
    },
  };
}

const somaDe = (contas: readonly ContaDoPlano[], saldo: (c: ContaDoPlano) => Cents): Cents =>
  somar(contas.map(saldo));

function balanceteEquilibrado(deMovimento: readonly ContaDoPlano[]): VerificacaoSaft {
  const aberturas = somaDe(deMovimento, (c) => c.saldoAbertura);
  const fechos = somaDe(deMovimento, (c) => c.saldoFecho);
  return {
    codigo: 'balancete-equilibrado',
    resultado: passouOuFalhou(aberturas === 0 && fechos === 0),
    etiqueta: 'Balancete equilibrado (abertura e fecho)',
    detalhe: `soma dos saldos de abertura ${formatar(aberturas)} · de fecho ${formatar(fechos)}`,
    itens: [],
    valores: { somaDasAberturas: aberturas, somaDosFechos: fechos },
  };
}

function aberturaMovimentosFecho(
  deMovimento: readonly ContaDoPlano[],
  movimentos: ReadonlyMap<string, Cents>,
): VerificacaoSaft {
  const itens: string[] = [];
  for (const c of deMovimento) {
    const movimento = movimentos.get(c.id) ?? cents(0);
    if (somar([c.saldoAbertura, movimento]) !== c.saldoFecho) {
      itens.push(
        `${c.id} ${c.descricao}: abertura ${formatar(c.saldoAbertura)} + movimentos ${formatar(movimento)} ≠ fecho ${formatar(c.saldoFecho)}`,
      );
    }
  }
  return {
    codigo: 'abertura-movimentos-fecho',
    resultado: passouOuFalhou(itens.length === 0),
    etiqueta: 'Abertura + movimentos = saldo de fecho, em todas as contas',
    detalhe: `${deMovimento.length} contas de movimento`,
    itens,
    valores: { contasDeMovimento: deMovimento.length, contasComDiferenca: itens.length },
  };
}

/**
 * Cada agregadora do plano, com a soma das filhas: as contas, de qualquer categoria, com o seu
 * `GroupingCode`. Pela ordem da primeira filha, como na app.
 */
function contasAgregadoras(contas: ReadonlyMap<string, ContaDoPlano>): VerificacaoSaft {
  const somas = new Map<ContaDoPlano, { abertura: Cents; fecho: Cents }>();
  for (const c of contas.values()) {
    const mae = c.codigoAgrupamento ? contas.get(c.codigoAgrupamento) : undefined;
    if (!mae) continue;
    const soma = somas.get(mae) ?? { abertura: cents(0), fecho: cents(0) };
    soma.abertura = somar([soma.abertura, c.saldoAbertura]);
    soma.fecho = somar([soma.fecho, c.saldoFecho]);
    somas.set(mae, soma);
  }
  const itens: string[] = [];
  for (const [mae, { abertura, fecho }] of somas) {
    if (abertura !== mae.saldoAbertura || fecho !== mae.saldoFecho) {
      itens.push(
        `${mae.id} ${mae.descricao}: abertura ${formatar(mae.saldoAbertura)} vs filhas ${formatar(abertura)} · fecho ${formatar(mae.saldoFecho)} vs filhas ${formatar(fecho)}`,
      );
    }
  }
  return {
    codigo: 'contas-agregadoras',
    resultado: passouOuFalhou(itens.length === 0),
    etiqueta: 'Contas agregadoras = soma das contas filhas',
    detalhe: `${somas.size} contas agregadoras`,
    itens,
    valores: { contasAgregadoras: somas.size, agregadorasComDiferenca: itens.length },
  };
}

function datasEPeriodos(lidos: Lidos): VerificacaoSaft {
  const itens = [...lidos.foraDoExercicio, ...lidos.foraDoPeriodo];
  return {
    codigo: 'datas-e-periodos',
    resultado: passouOuFalhou(itens.length === 0),
    etiqueta: 'Datas dentro do exercício e de acordo com o período',
    detalhe: lidos.comDatasAVer ? `${lidos.comDatasAVer} lançamento(s) a ver` : '',
    itens,
    valores: {
      foraDoExercicio: lidos.foraDoExercicio.length,
      foraDoPeriodo: lidos.foraDoPeriodo.length,
      lancamentosAVer: lidos.comDatasAVer,
    },
  };
}

/** ⚠️ Só aparece se alguma conta das linhas não estiver no plano. */
function contasNoPlano(lidos: Lidos): VerificacaoSaft[] {
  const n = lidos.desconhecidas.size;
  if (n === 0) return [];
  return [
    {
      codigo: 'contas-no-plano',
      resultado: 'falhou',
      etiqueta: 'Contas usadas nos lançamentos existem no plano de contas',
      detalhe: `${n} conta(s) inexistente(s)`,
      itens: [...lidos.desconhecidas],
      valores: { contasInexistentes: n },
    },
  ];
}

/** ⚠️ Os repetidos ficam a confirmar: muitas vezes são despesas iguais e legítimas. */
function lancamentosRepetidos(lidos: Lidos): VerificacaoSaft {
  const grupos: { ids: readonly string[]; valor: Cents; descricao: string }[] = [];
  for (const { id, valor, descricao, repetidos } of lidos.assinaturas.values()) {
    if (repetidos) grupos.push({ ids: [id, ...repetidos], valor, descricao });
  }
  grupos.sort((a, b) => b.valor - a.valor);
  const n = grupos.length;
  return {
    codigo: 'lancamentos-repetidos',
    resultado: n ? 'a_confirmar' : 'passou',
    etiqueta: 'Lançamentos repetidos (mesma data, contas, valores e descrição)',
    detalhe: n
      ? `${n} grupo(s) a confirmar — muitas vezes são despesas iguais e legítimas (portagens, pequenas compras)`
      : 'nenhum',
    itens: grupos.map((g) => `${formatar(g.valor)} — ${g.descricao} — ${g.ids.join(', ')}`),
    valores: { gruposRepetidos: n },
  };
}

type Fichas = {
  /** Um item por ficha com o NIF inválido. */
  readonly invalidos: readonly string[];
  /** Os NIFs inválidos distintos: um NIF em várias fichas conta uma vez. */
  readonly nifsInvalidos: ReadonlySet<string>;
  /**
   * As contas de cada NIF (não vazio), cada uma com o nome da sua última ficha com esse NIF (como na
   * app), pela ordem da primeira.
   */
  readonly contasPorNif: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** As contas com uma ficha com NIF. */
  readonly comNif: ReadonlySet<string>;
};

/** ⚠️ Ficam de fora as fichas sem conta, as da conta «Desconhecido» e as do consumidor final. */
function agruparFichas(fichas: readonly FichaDeTerceiro[]): Fichas {
  const invalidos: string[] = [];
  const nifsInvalidos = new Set<string>();
  const contasPorNif = new Map<string, Map<string, string>>();
  const comNif = new Set<string>();
  for (const { conta, nif, nome } of fichas) {
    if (!conta || conta === VERIFICACOES_SAFT.contaDesconhecida || nif === NIF_CONSUMIDOR_FINAL) {
      continue;
    }
    if (VERIFICACOES_SAFT.nifConferido.test(nif) && !nifValido(nif)) {
      invalidos.push(`${comNome(conta, nome)}: NIF ${nif} com dígito de controlo inválido`);
      nifsInvalidos.add(nif);
    }
    if (!nif) continue;
    contasPorNif.set(nif, (contasPorNif.get(nif) ?? new Map<string, string>()).set(conta, nome));
    comNif.add(conta);
  }
  return { invalidos, nifsInvalidos, contasPorNif, comNif };
}

/** A conta e o nome da ficha; sem nome, ou só com espaços, só a conta (#139). */
function comNome(conta: string, nome: string): string {
  const limpo = nome.trim();
  return limpo ? `${conta} ${limpo}` : conta;
}

/** Os dois valores e o detalhe contam NIFs distintos; os itens são um por ficha. */
function nifsValidos({ invalidos, nifsInvalidos, contasPorNif }: Fichas): VerificacaoSaft {
  return {
    codigo: 'nifs-validos',
    resultado: passouOuFalhou(invalidos.length === 0),
    etiqueta: 'NIF dos clientes e fornecedores válidos',
    detalhe: nifsInvalidos.size
      ? `${nifsInvalidos.size} NIF inválido(s)`
      : `${contasPorNif.size} NIF verificados`,
    itens: invalidos,
    valores: { nifsVerificados: contasPorNif.size, nifsInvalidos: nifsInvalidos.size },
  };
}

/** ⚠️ Só informação: fica sempre a confirmar, como na app. */
function nifEmVariasContas({ contasPorNif }: Fichas): VerificacaoSaft {
  const itens = [...contasPorNif]
    .filter(([, contas]) => contas.size > 1)
    .map(
      ([nif, contas]) =>
        `NIF ${nif}: ${[...contas].map(([conta, nome]) => comNome(conta, nome)).join(' · ')}`,
    );
  return {
    codigo: 'nif-em-varias-contas',
    resultado: 'a_confirmar',
    etiqueta: 'Mesmo NIF em várias contas',
    detalhe: itens.length
      ? `${itens.length} caso(s) — normal se a entidade é cliente e fornecedor; caso contrário, contas duplicadas`
      : 'nenhum caso',
    itens,
    valores: { casos: itens.length },
  };
}

/**
 * ⚠️ Só aparece com casos: contas de clientes e fornecedores (21 e 22, pela tabela do SNC em
 * contas-snc.ts) com saldo ou movimento (líquido) sem ficha com NIF.
 */
function contasSemFicha(
  deMovimento: readonly ContaDoPlano[],
  movimentos: ReadonlyMap<string, Cents>,
  { comNif }: Fichas,
): VerificacaoSaft[] {
  const itens = deMovimento
    .filter(
      (c) =>
        ['cliente', 'fornecedor'].includes(tipoDeConta(c.id)) &&
        (movimentos.get(c.id) || c.saldoAbertura || c.saldoFecho) &&
        !comNif.has(c.id),
    )
    .map((c) => `${c.id} ${c.descricao}`);
  if (itens.length === 0) return [];
  return [
    {
      codigo: 'contas-sem-ficha',
      resultado: 'a_confirmar',
      etiqueta: 'Contas de clientes/fornecedores sem ficha (sem NIF) no SAF-T',
      detalhe: `${itens.length} conta(s)`,
      itens,
      valores: { contasSemFicha: itens.length },
    },
  ];
}
