// Portado da app Gabinete 1.10.30: app/ccengine.js (KIND, KIND_LBL, MATCH e o lado normal em
// analyze). Mudanças: tabelas tipadas e congeladas num só sítio; totais em `Cents`. A regra fica
// igual. Provisório ⚠️ até o gabinete validar: a tabela dos tipos, as contas picáveis e o lado
// normal (#68).
//
// O SNC (Sistema de Normalização Contabilística) é o plano de contas português: o número da conta
// diz o que ela é. A 21 são os clientes, a 22 os fornecedores, a 12 um banco (classe 1, meios
// financeiros).

import type { Cents } from '@bate-certo/dinheiro';

/** O tipo de uma conta do SNC; `outro` quando a tabela não o conhece. */
export type TipoDeConta =
  | 'cliente'
  | 'fornecedor'
  | 'pessoal'
  | 'estado'
  | 'financiamento'
  | 'socios'
  | 'outros'
  | 'diferimentos'
  | 'provisoes'
  | 'meios'
  | 'inventarios'
  | 'investimentos'
  | 'capital'
  | 'gastos'
  | 'rendimentos'
  | 'resultados'
  | 'outro';

/** Débito ou crédito. */
export type Lado = 'D' | 'C';

/** Os totais a débito e a crédito de uma conta, em cêntimos. */
export interface TotaisDebitoCredito {
  readonly debito: Cents;
  readonly credito: Cents;
}

/**
 * ⚠️ Tipo de conta pelo prefixo: os dois primeiros algarismos na classe 2 (terceiros); nas outras
 * classes, o primeiro algarismo. A classe 9 (contabilidade analítica) e a 0 não estão na tabela.
 */
export const TIPOS_DE_CONTA_POR_PREFIXO: Readonly<Record<string, Exclude<TipoDeConta, 'outro'>>> =
  Object.freeze({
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

function tipoDoPrefixo(prefixo: string): TipoDeConta | undefined {
  return Object.hasOwn(TIPOS_DE_CONTA_POR_PREFIXO, prefixo)
    ? TIPOS_DE_CONTA_POR_PREFIXO[prefixo]
    : undefined;
}

/** ⚠️ O tipo da conta pelo seu número: primeiro os dois algarismos, depois a classe. */
export function tipoDeConta(conta: string): TipoDeConta {
  return tipoDoPrefixo(conta.slice(0, 2)) ?? tipoDoPrefixo(conta.slice(0, 1)) ?? 'outro';
}

/** ⚠️ Se a conta se confere documento a documento (21, 22, 23, 25, 26 e 27). */
export function ePicavel(conta: string): boolean {
  return PREFIXOS_PICAVEIS.some((prefixo) => conta.startsWith(prefixo));
}

/**
 * ⚠️ O lado onde o saldo da conta costuma estar: débito nos clientes (devem-nos), crédito nos
 * fornecedores (devemos-lhes); nos outros, o lado com mais valor nos totais, e o débito no empate.
 */
export function ladoNormal(tipo: TipoDeConta, totais: TotaisDebitoCredito): Lado {
  if (tipo === 'cliente') return 'D';
  if (tipo === 'fornecedor') return 'C';
  return totais.credito > totais.debito ? 'C' : 'D';
}
