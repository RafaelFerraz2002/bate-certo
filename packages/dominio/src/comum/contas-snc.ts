// Portado da app Gabinete 1.10.30: app/ccengine.js (KIND, KIND_LBL, MATCH e o lado normal em
// analyze). Mudanças: tabelas tipadas e congeladas num só sítio; totais em `Cents`; o lado normal
// recebe o número da conta e tem exceções pelos três primeiros algarismos (218 e 219 a crédito,
// 228 a débito), onde a app punha toda a 21 a débito e toda a 22 a crédito (desvio decidido pelo
// dono no #113). Provisório ⚠️ até o gabinete validar: a tabela dos tipos, as contas picáveis e o
// lado normal, com as exceções (#68, #113).
//
// O SNC (Sistema de Normalização Contabilística) é o plano de contas português: o número da conta
// diz o que ela é. A 21 são os clientes, a 22 os fornecedores, a 12 um banco (classe 1, meios
// financeiros).

import type { Cents } from '@bate-certo/dinheiro';

/**
 * ⚠️ Tipo de conta pelo prefixo: os dois primeiros algarismos na classe 2 (terceiros); nas outras
 * classes, o primeiro algarismo. A classe 9 (contabilidade analítica) e a 0 não estão na tabela.
 */
export const TIPOS_DE_CONTA_POR_PREFIXO = Object.freeze({
  '21': 'cliente',
  '22': 'fornecedor',
  '23': 'pessoal',
  '24': 'estado',
  '25': 'financiamento',
  '26': 'socios',
  '27': 'outros',
  '28': 'diferimentos',
  '29': 'provisoes',
  '1': 'meios',
  '3': 'inventarios',
  '4': 'investimentos',
  '5': 'capital',
  '6': 'gastos',
  '7': 'rendimentos',
  '8': 'resultados',
});

/** O tipo de uma conta do SNC; `outro` quando a tabela não o conhece. */
export type TipoDeConta =
  (typeof TIPOS_DE_CONTA_POR_PREFIXO)[keyof typeof TIPOS_DE_CONTA_POR_PREFIXO] | 'outro';

/** Débito ou crédito. */
export type Lado = 'D' | 'C';

/**
 * Os totais a débito e a crédito dos movimentos de uma conta no período, em cêntimos, sem o saldo
 * nem as linhas de abertura (como na app).
 */
export interface TotaisDebitoCredito {
  readonly debito: Cents;
  readonly credito: Cents;
}

/** ⚠️ O nome de cada tipo, para mostrar. */
export const ETIQUETAS_TIPO_DE_CONTA: Readonly<Record<TipoDeConta, string>> = Object.freeze({
  cliente: 'Cliente',
  fornecedor: 'Fornecedor',
  pessoal: 'Pessoal',
  estado: 'Estado',
  financiamento: 'Financiamento',
  socios: 'Sócios',
  outros: 'Outros dev./cred.',
  diferimentos: 'Diferimentos',
  provisoes: 'Provisões',
  meios: 'Meios financeiros',
  inventarios: 'Inventários',
  investimentos: 'Investimentos',
  capital: 'Capital',
  gastos: 'Gastos',
  rendimentos: 'Rendimentos',
  resultados: 'Resultados',
  outro: 'Outra',
});

/**
 * ⚠️ Prefixos das contas "picáveis": as que se conferem documento a documento (cada fatura com o
 * seu pagamento). Nas outras só se conferem os saldos e os lançamentos repetidos.
 */
export const PREFIXOS_PICAVEIS: readonly string[] = Object.freeze([
  '21',
  '22',
  '23',
  '25',
  '26',
  '27',
]);

/**
 * ⚠️ Os tipos com lado normal fixo, como na app: débito na 21 (os clientes devem à empresa) e
 * crédito na 22 (a empresa deve aos fornecedores), menos as subcontas de `LADO_NORMAL_EXCECOES`.
 */
const LADO_NORMAL_FIXO: Readonly<Partial<Record<TipoDeConta, Lado>>> = Object.freeze({
  cliente: 'D',
  fornecedor: 'C',
});

/**
 * ⚠️ As subcontas da 21 e da 22 com o saldo normal do outro lado, pelos três primeiros algarismos
 * (#113, a validar com o gabinete; a app não as tem):
 * - 218 adiantamentos de clientes: o cliente pagou antes da fatura, por isso é a empresa que lhe
 *   deve (crédito);
 * - 219 perdas por imparidade acumuladas: o que a empresa já dá como provavelmente perdido nas
 *   dívidas de clientes; abate ao que eles devem (crédito);
 * - 228 adiantamentos a fornecedores: a empresa pagou antes da fatura, por isso é o fornecedor que
 *   lhe deve (débito).
 *
 * A 229 (imparidade dos adiantamentos a fornecedores) abate à 228 e fica a crédito, como o resto da
 * 22. Nas 23 a 27 o lado vem dos totais: uma exceção lá passa a subconta para um lado fixo.
 */
const LADO_NORMAL_EXCECOES: Readonly<Record<string, Lado>> = Object.freeze({
  '218': 'C',
  '219': 'C',
  '228': 'D',
});

const tipoPorPrefixo: Readonly<Record<string, TipoDeConta>> = TIPOS_DE_CONTA_POR_PREFIXO;

/** O valor do prefixo na tabela, só com as chaves dela (sem as herdadas, como `constructor`). */
function doPrefixo<T>(tabela: Readonly<Record<string, T>>, prefixo: string): T | undefined {
  return Object.hasOwn(tabela, prefixo) ? tabela[prefixo] : undefined;
}

/** ⚠️ O tipo da conta pelo seu número: primeiro os dois algarismos, depois a classe. */
export function tipoDeConta(conta: string): TipoDeConta {
  return (
    doPrefixo(tipoPorPrefixo, conta.slice(0, 2)) ??
    doPrefixo(tipoPorPrefixo, conta.slice(0, 1)) ??
    'outro'
  );
}

/**
 * ⚠️ Se a conta se confere documento a documento (começa por um dos `PREFIXOS_PICAVEIS`). Na app,
 * uma pessoa pode ligar essa conferência noutra conta, a pedido; isso fica para as contas
 * correntes (M3).
 */
export function ePicavel(conta: string): boolean {
  return PREFIXOS_PICAVEIS.some((prefixo) => conta.startsWith(prefixo));
}

/**
 * ⚠️ O lado onde o saldo da conta costuma estar: o das exceções (`LADO_NORMAL_EXCECOES`), senão o
 * fixo do tipo (`LADO_NORMAL_FIXO`); nos outros, o lado com mais valor nos totais, e o débito no
 * empate.
 */
export function ladoNormalDaConta(conta: string, totais: TotaisDebitoCredito): Lado {
  return (
    doPrefixo(LADO_NORMAL_EXCECOES, conta.slice(0, 3)) ??
    LADO_NORMAL_FIXO[tipoDeConta(conta)] ??
    (totais.credito > totais.debito ? 'C' : 'D')
  );
}
