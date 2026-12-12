// Portado da app Gabinete 1.10.30: app/parser.js (em parse0, o bloco «saldos inicial e final»: o
// saldo inicial e o final pelos rótulos, o final pelos totais, os pontos de controlo e o saldo
// inicial deduzido do 1.º movimento). Mudanças: função pura, sem alterar o resultado da leitura; o
// modo de conta corrente por argumento, em vez da variável global LEDGER; dinheiro em `Cents`, com
// contas exatas (um saldo deduzido ou pelos totais fora dos inteiros exatos não conta); cada saldo
// leva a origem (`lido`, `deduzido`, `totais`), em vez das marcas openingGuess e closingFromTotals.
// Desvios (erros da app, decisão do dono, 2026-12-12, #80): o saldo disponível, autorizado ou cativo
// a meio dos movimentos não é ponto de controlo (como já não era saldo inicial nem final); sem saldo
// de onde deduzir, não sai o aviso de «deduzido» (fica só o «Saldo inicial não encontrado» da
// reconciliação). O resto da regra fica igual.
//
// O quarto passo do leitor de extratos em PDF (#80): com os movimentos e os rótulos lidos (#79),
// escolhem-se os saldos inicial e final e os pontos de controlo que puxam a reconciliação.

import { cents, somar, type Cents } from '@bate-certo/dinheiro';
import type { SaldoFinal, SaldoInicial } from '@bate-certo/dominio';

import type { OpcoesMontante } from './montantes.ts';
import { LEITURA_MOVIMENTOS, type LinhasDoExtrato, type RotuloDeSaldo } from './movimentos.ts';

/**
 * ⚠️ Expressões, limites e avisos provisórios da escolha dos saldos, copiados da app Gabinete 1.10.30
 * (app/parser.js, parse0). As expressões leem o texto do rótulo sem acentos e em maiúsculas.
 */
export const SALDOS_DO_EXTRATO = Object.freeze({
  /** Um «a transportar» depois do último movimento não é o saldo final. */
  aTransportar: /A\s+TRANSPORTAR/,
  /** Sem rótulo depois do último movimento, serve o último destes, em qualquer sítio. */
  saldoFinal: /SALDO\s+(FINAL|ACTUAL|ATUAL)/,
  /** O saldo inicial deduz-se do 1.º movimento com o saldo lido com esta confiança ou mais. */
  confiancaParaDeduzir: 0.4,
  avisoSaldoInicialDeduzido:
    'O extrato não indica o saldo inicial; foi deduzido do primeiro movimento. Confirme-o.',
});

export interface SaldosDoExtrato {
  /** Falta se o extrato não o diz e não se pôde deduzir. */
  readonly saldoInicial?: SaldoInicial;
  /** Falta se o extrato não o diz nem se pôde calcular pelos totais. */
  readonly saldoFinal?: SaldoFinal;
  /**
   * Os rótulos a meio dos movimentos (o transporte de página, por exemplo): o saldo depois do
   * movimento com este índice, a contar do zero. Com dois rótulos no mesmo sítio, fica o último. O
   * saldo disponível, autorizado ou cativo não conta.
   */
  readonly pontosDeControlo: ReadonlyMap<number, Cents>;
  readonly avisos: readonly string[];
}

const R = LEITURA_MOVIMENTOS.rotulos;
const S = SALDOS_DO_EXTRATO;

/** A soma exata, ou `undefined` se sair dos inteiros exatos. */
function somaExata(valores: readonly Cents[]): Cents | undefined {
  try {
    return somar(valores);
  } catch {
    // O `somar` só falha quando o total sai dos inteiros exatos.
    return undefined;
  }
}

const simetrico = (valor: Cents): Cents => cents(0 - valor);

const naoDisponivel = (r: RotuloDeSaldo): boolean => !R.disponivel.test(r.texto);

/** ⚠️ O último rótulo de abertura ou de transporte antes do 1.º movimento. */
function saldoInicialLido(rotulos: readonly RotuloDeSaldo[]): Cents | undefined {
  return rotulos.findLast(
    (r) =>
      !r.depoisDeMovimentos &&
      r.movimentosAntes === 0 &&
      naoDisponivel(r) &&
      (R.abertura.test(r.texto) || R.transporte.test(r.texto)),
  )?.valor;
}

/** ⚠️ O último rótulo depois do último movimento; senão, o último «SALDO FINAL/ACTUAL/ATUAL». */
function saldoFinalLido(rotulos: readonly RotuloDeSaldo[], movimentos: number): Cents | undefined {
  const depois = rotulos.findLast(
    (r) =>
      r.depoisDeMovimentos &&
      r.movimentosAntes === movimentos &&
      naoDisponivel(r) &&
      !S.aTransportar.test(r.texto),
  );
  return (depois ?? rotulos.findLast((r) => naoDisponivel(r) && S.saldoFinal.test(r.texto)))?.valor;
}

/** ⚠️ Inicial − (total D − total C); em conta corrente, inicial + (total D − total C). */
function saldoFinalPelosTotais(
  inicial: Cents,
  totais: NonNullable<LinhasDoExtrato['totais']>,
  opcoes: OpcoesMontante,
): Cents | undefined {
  const { debito, credito } = totais;
  const [sobe, desce] = opcoes.modo === 'contaCorrente' ? [debito, credito] : [credito, debito];
  return somaExata([inicial, sobe, simetrico(desce)]);
}

/**
 * ⚠️ Do 1.º movimento com o saldo lido (com confiança 0,4 ou mais) para trás: o saldo menos os
 * montantes desse movimento e dos de antes (um débito soma; um crédito, ou sem lado, subtrai).
 */
function saldoInicialDeduzido(movimentos: LinhasDoExtrato['movimentos']): Cents | undefined {
  const k = movimentos.findIndex(
    (m) => m.saldo !== null && m.saldo.confianca >= S.confiancaParaDeduzir,
  );
  const saldo = movimentos[k]?.saldo;
  if (!saldo) return undefined;
  const parcelas = movimentos
    .slice(0, k + 1)
    .flatMap(({ montante, lado }) =>
      montante ? [lado === 'D' ? montante.valor : simetrico(montante.valor)] : [],
    );
  return somaExata([saldo.valor, ...parcelas]);
}

/**
 * ⚠️ Os rótulos a meio dos movimentos, pelo índice do movimento antes deles. O saldo disponível,
 * autorizado ou cativo não conta: não é o saldo contabilístico (desvio à app, #80).
 */
function pontosDeControlo(
  rotulos: readonly RotuloDeSaldo[],
  movimentos: number,
): ReadonlyMap<number, Cents> {
  return new Map(
    rotulos
      .filter((r) => r.movimentosAntes > 0 && r.movimentosAntes < movimentos && naoDisponivel(r))
      .map((r) => [r.movimentosAntes - 1, r.valor]),
  );
}

/** O saldo inicial lido; senão, com movimentos, o deduzido do 1.º movimento com saldo. */
function escolherSaldoInicial(
  lido: Cents | undefined,
  movimentos: LinhasDoExtrato['movimentos'],
): SaldoInicial | undefined {
  if (lido !== undefined) return { valor: lido, origem: 'lido' };
  const deduzido = saldoInicialDeduzido(movimentos);
  return deduzido === undefined ? undefined : { valor: deduzido, origem: 'deduzido' };
}

/** O saldo final lido; senão, pelos totais, só com o saldo inicial lido. */
function escolherSaldoFinal(
  { movimentos, rotulos, totais }: LinhasDoExtrato,
  inicialLido: Cents | undefined,
  opcoes: OpcoesMontante,
): SaldoFinal | undefined {
  const lido = saldoFinalLido(rotulos, movimentos.length);
  if (lido !== undefined) return { valor: lido, origem: 'lido' };
  if (!totais || inicialLido === undefined) return undefined;
  const pelosTotais = saldoFinalPelosTotais(inicialLido, totais, opcoes);
  return pelosTotais === undefined ? undefined : { valor: pelosTotais, origem: 'totais' };
}

/**
 * ⚠️ Os saldos inicial e final do extrato, pelas regras da app, por esta ordem:
 * 1. o saldo inicial: o último rótulo de abertura ou transporte antes do 1.º movimento;
 * 2. o saldo final: o último rótulo depois do último movimento (menos «a transportar»); senão, o
 *    último «SALDO FINAL/ACTUAL/ATUAL»; senão, pela linha de totais, só com o saldo inicial do passo 1;
 * 3. os pontos de controlo: os rótulos a meio dos movimentos;
 * 4. sem saldo inicial e com movimentos, deduz-se do 1.º movimento com o saldo lido, com um aviso
 *    (sem saldo de onde deduzir, fica sem saldo inicial e sem aviso).
 *
 * O saldo disponível, autorizado ou cativo nunca conta como saldo inicial, final nem ponto de
 * controlo.
 */
export function saldosDoExtrato(
  linhas: LinhasDoExtrato,
  opcoes: OpcoesMontante = { modo: 'banco' },
): SaldosDoExtrato {
  const { movimentos, rotulos } = linhas;
  const inicialLido = saldoInicialLido(rotulos);
  const saldoInicial = escolherSaldoInicial(inicialLido, movimentos);
  const saldoFinal = escolherSaldoFinal(linhas, inicialLido, opcoes);
  return {
    ...(saldoInicial && { saldoInicial }),
    ...(saldoFinal && { saldoFinal }),
    pontosDeControlo: pontosDeControlo(rotulos, movimentos.length),
    avisos: saldoInicial?.origem === 'deduzido' ? [S.avisoSaldoInicialDeduzido] : [],
  };
}
