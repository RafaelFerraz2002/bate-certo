// Portado da app Gabinete 1.10.30: app/recengine.js (suggestAccount e BANKWORDS) e app/rec_ui.js
// (a ordem de escolha de chooseAcc e as contas 1x de useBook, regras que estavam na interface).
// Mudanças: a regra sai da interface para o domínio; a associação guardada entra como parâmetro (a
// base de dados fica na API); só as contas da empresa do extrato (R15); Cents; as razões dos pontos
// têm tipo, em vez de texto; com os mesmos pontos, as contas ordenam-se pelo número; o nome do banco
// que não está na tabela procura-se como texto (a app punha-o numa expressão regular sem escapar os
// sinais, e um parêntese dava erro), inteiro mesmo que comece ou acabe num sinal, e um nome vazio ou só com espaços não dá pontos.

import type { Cents } from '@bate-certo/dinheiro';

import { normalizarTexto, tipoDeConta } from '../comum/index.ts';

/**
 * ⚠️ Provisório (como a app): as palavras que, no nome de uma conta, indicam cada banco. A chave é o
 * nome do banco como vem no extrato; um banco fora da tabela procura-se pelo próprio nome.
 */
export const PALAVRAS_DOS_BANCOS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'Caixa Geral de Depósitos': Object.freeze(['CGD', 'CAIXA GERAL']),
  'Millennium BCP': Object.freeze(['BCP', 'MILLENIUM', 'MILLENNIUM']),
  'Novo Banco': Object.freeze(['NOVO BANCO', 'NOVOBANCO', 'BES']),
  'Banco BPI': Object.freeze(['BPI']),
  Santander: Object.freeze(['SANTANDER', 'TOTTA']),
  'Banco Montepio': Object.freeze(['MONTEPIO']),
  'Crédito Agrícola': Object.freeze(['CREDITO AGRICOLA', 'CCAM', 'CCA', 'AGRICOLA']),
  ABANCA: Object.freeze(['ABANCA']),
  Bankinter: Object.freeze(['BANKINTER']),
  'Banco CTT': Object.freeze(['CTT']),
  EuroBic: Object.freeze(['BIC', 'EUROBIC']),
});

/**
 * ⚠️ Provisório (como a app): os pontos de cada sinal de que uma conta 12 é a do IBAN, e o mínimo
 * para a melhor se escolher sem perguntar.
 * - `numeroDeConta`: por cada grupo de 4 algarismos ou mais do nome que está nos algarismos do IBAN
 *   (mais o comprimento do grupo);
 * - `banco`: o nome tem uma palavra do banco;
 * - `saldo`: o saldo da conta na data de referência é igual ao do banco.
 */
export const PONTOS_DA_SUGESTAO = Object.freeze({
  numeroDeConta: 10,
  banco: 5,
  saldo: 4,
  minimoParaEscolher: 5,
});

/** O extrato (ou os extratos) de um IBAN ainda sem conta associada. */
export interface ExtratoSemConta {
  /** A empresa do extrato (R15). */
  readonly empresa: string;
  readonly iban: string;
  /** O nome do banco, como vem no extrato. */
  readonly banco?: string;
}

/** Uma conta da contabilidade que pode ser a do IBAN (por exemplo, lida do SAF-T). */
export interface ContaParaSugerir {
  readonly empresa: string;
  /** O número da conta do SNC (por exemplo, 1201). */
  readonly id: string;
  readonly nome: string;
}

/** Os saldos na data de referência (por exemplo, o fim do último extrato). */
export interface SaldosNaReferencia {
  /** O saldo do banco (`saldoBancoEm`); sem ele, o saldo não dá pontos. */
  readonly banco: Cents | undefined;
  /** O saldo de cada conta da empresa do extrato (`saldoContabilidadeEm`), pelo número da conta. */
  readonly contas: ReadonlyMap<string, Cents>;
}

export type RazaoDosPontos =
  | { readonly tipo: 'numeroDeConta'; readonly algarismos: string }
  | { readonly tipo: 'banco' }
  | { readonly tipo: 'saldo' };

export interface PontuacaoDaConta {
  /** O número da conta. */
  readonly conta: string;
  readonly pontos: number;
  readonly razoes: readonly RazaoDosPontos[];
}

export interface SugestaoDeConta {
  /** O número da conta escolhida sem perguntar; falta se é preciso perguntar. */
  readonly conta: string | undefined;
  /**
   * A escolha é do sistema e pode mudar-se. Associar uma conta não muda a contabilidade, por isso não
   * é uma decisão do R2.
   */
  readonly automatica: boolean;
  /** Porque se escolheu: a associação guardada, a única conta 1x ou a pontuação. */
  readonly origem: 'guardada' | 'unica' | 'pontuacao' | undefined;
  /** As contas 12 da empresa, da melhor para a pior (com os mesmos pontos, pelo número). */
  readonly pontuacoes: readonly PontuacaoDaConta[];
}

/** As palavras do banco: as da tabela ou, fora dela, o próprio nome (vazio, nenhuma). */
function palavrasDoBanco(banco: string | undefined): readonly string[] {
  if (banco === undefined) return [];
  if (Object.hasOwn(PALAVRAS_DOS_BANCOS, banco)) return PALAVRAS_DOS_BANCOS[banco] ?? [];
  const nome = normalizarTexto(banco).trim();
  return nome === '' ? [] : [nome];
}

const SINAIS_DAS_EXPRESSOES = /[.*+?^${}()|[\]\\]/g;

/**
 * Procura a `palavra` inteira, lida como texto e não como expressão: sem letras nem algarismos
 * colados antes ou depois. Nas palavras da tabela é o `\b` da app; num nome que começa ou acaba num
 * sinal (por exemplo, um parêntese), o `\b` não encontraria o nome sozinho.
 */
const palavraInteira = (palavra: string): RegExp =>
  new RegExp(`(?<!\\w)${palavra.replace(SINAIS_DAS_EXPRESSOES, '\\$&')}(?!\\w)`);

function pontuar(
  conta: ContaParaSugerir,
  algarismosDoIban: string,
  palavras: readonly RegExp[],
  saldos: SaldosNaReferencia,
): PontuacaoDaConta {
  const nome = normalizarTexto(conta.nome);
  const razoes: RazaoDosPontos[] = [];
  let pontos = 0;
  for (const algarismos of nome.match(/\d{4,}/g) ?? []) {
    if (algarismosDoIban.includes(algarismos)) {
      pontos += PONTOS_DA_SUGESTAO.numeroDeConta + algarismos.length;
      razoes.push(Object.freeze({ tipo: 'numeroDeConta', algarismos }));
    }
  }
  if (palavras.some((palavra) => palavra.test(nome))) {
    pontos += PONTOS_DA_SUGESTAO.banco;
    razoes.push(Object.freeze({ tipo: 'banco' }));
  }
  if (saldos.banco !== undefined && saldos.contas.get(conta.id) === saldos.banco) {
    pontos += PONTOS_DA_SUGESTAO.saldo;
    razoes.push(Object.freeze({ tipo: 'saldo' }));
  }
  return Object.freeze({ conta: conta.id, pontos, razoes: Object.freeze(razoes) });
}

/**
 * ⚠️ Provisório (como a app): a conta 12 de um IBAN que ainda não está associado. Só contam as contas
 * da empresa do extrato (R15) e, entre elas, as da classe 1, se houver (como a app). Por esta ordem:
 * a associação guardada, se a conta existir; se só há uma conta, essa; senão, a pontuação das contas
 * 12, e a melhor só se escolhe sem perguntar com pelo menos `minimoParaEscolher` pontos e
 * estritamente acima da segunda.
 */
export function sugerirConta(
  extrato: ExtratoSemConta,
  contas: readonly ContaParaSugerir[],
  saldos: SaldosNaReferencia,
  associacaoGuardada?: string,
): SugestaoDeConta {
  const daEmpresa = contas.filter((conta) => conta.empresa === extrato.empresa);
  const daClasse1 = daEmpresa.filter((conta) => tipoDeConta(conta.id) === 'meios');
  const candidatas = daClasse1.length > 0 ? daClasse1 : daEmpresa;
  const algarismosDoIban = extrato.iban.replace(/\D/g, '');
  const palavras = palavrasDoBanco(extrato.banco).map(palavraInteira);
  const pontuacoes = Object.freeze(
    candidatas
      .filter((conta) => conta.id.startsWith('12'))
      .map((conta) => pontuar(conta, algarismosDoIban, palavras, saldos))
      .sort((a, b) => b.pontos - a.pontos || (a.conta < b.conta ? -1 : 1)),
  );
  const escolha = (conta: string | undefined, origem: SugestaoDeConta['origem']): SugestaoDeConta =>
    Object.freeze({ conta, automatica: conta !== undefined, origem, pontuacoes });

  if (associacaoGuardada !== undefined && candidatas.some((c) => c.id === associacaoGuardada)) {
    return escolha(associacaoGuardada, 'guardada');
  }
  const [unica, outra] = candidatas;
  if (unica !== undefined && outra === undefined) return escolha(unica.id, 'unica');
  const [melhor, segunda] = pontuacoes;
  const clara =
    melhor !== undefined &&
    melhor.pontos >= PONTOS_DA_SUGESTAO.minimoParaEscolher &&
    (segunda === undefined || melhor.pontos > segunda.pontos);
  return clara ? escolha(melhor.conta, 'pontuacao') : escolha(undefined, undefined);
}
