// Portado da app Gabinete 1.10.30: app/recengine.js (o passo 6 de reconcile: a diferença no início
// do período e a procura do que a explica). Mudanças: a soma de subconjuntos é a comum (procurarSoma,
// #67), que não perde as soluções com sinais misturados (erro da app na procura (a), que cortava como
// se fossem todos do mesmo sinal); o resultado é sempre provável, para uma pessoa confirmar (R2), e
// nada muda sozinho: devolve o mapa recalculado; Cents; datas civis de comum. Ficam iguais: quando
// atua, a ordem das procuras, os pools, os limites e a primeira solução.

import { cents, somar, type Cents } from '@bate-certo/dinheiro';

import { compararDatas, diasEntre, formatarData, procurarSoma } from '../comum/index.ts';
import type { PeriodoAReconciliar } from './conta-12.ts';
import {
  antesDe,
  mapaDeReconciliacao,
  porData,
  type AnteriorDoBanco,
  type ElementoPendente,
  type EmparelhamentoDoPeriodo,
  type MapaDeReconciliacao,
  type PendenteDaContabilidade,
} from './pendentes.ts';

/**
 * ⚠️ Provisórios (os valores da app, app/recengine.js): até 6 linhas anteriores ao início na procura
 * (a); até 4 movimentos do banco, nos 45 dias depois do início, na procura (b). Nas duas, como o
 * `subset` da app: a soma de vários só olha para os primeiros 22 do pool (o valor exato procura-se
 * no pool todo) e para ao fim de 60 000 passos; uma procura que chega ao limite de
 * passos conta como sem explicação, como na app.
 */
export const LIMITES_DIFERENCA_DE_ABERTURA = Object.freeze({
  linhasAnteriores: 6,
  movimentosDoBanco: 4,
  diasDepoisDoInicio: 45,
  maxPool: 22,
  maxPassos: 60_000,
});

export interface DadosDaAbertura<M, L> {
  /** O mesmo emparelhamento de onde saíram os pendentes do mapa. */
  readonly emparelhamento: EmparelhamentoDoPeriodo<M, L>;
  readonly periodo: PeriodoAReconciliar;
  /** O saldo da conta 12 ao fim do dia anterior ao início (`saldoContabilidadeEm`). */
  readonly saldoContabAbertura: Cents;
  /** O saldo inicial do primeiro extrato da sequência contínua. */
  readonly saldoBancoAbertura: Cents;
}

/**
 * R2: o que provavelmente explica a diferença de abertura, e o mapa como ficaria se uma pessoa o
 * confirmasse. (a) `contabilidade`: linhas anteriores ao início, ainda por movimentar no banco;
 * (b) `banco`: movimentos do período que regularizam pendentes anteriores ao início.
 */
export type ExplicacaoDaAbertura<M, L> =
  | {
      readonly procura: 'contabilidade';
      readonly difInicio: Cents;
      readonly itens: readonly PendenteDaContabilidade<L>[];
      readonly mapa: MapaDeReconciliacao<M, L>;
    }
  | {
      readonly procura: 'banco';
      readonly difInicio: Cents;
      readonly itens: readonly AnteriorDoBanco<M>[];
      readonly mapa: MapaDeReconciliacao<M, L>;
    };

/**
 * ⚠️ Provisório (como a app): `saldoContabAbertura − saldoBancoAbertura − Σ anteriores`, o que os
 * pendentes anteriores já regularizados não explicam na abertura.
 */
export function diferencaDeAbertura<M extends ElementoPendente, L extends ElementoPendente>(
  mapa: MapaDeReconciliacao<M, L>,
  {
    saldoContabAbertura,
    saldoBancoAbertura,
  }: Pick<DadosDaAbertura<M, L>, 'saldoContabAbertura' | 'saldoBancoAbertura'>,
): Cents {
  const anteriores = mapa.pendentes.anteriores.map((p) =>
    cents(0 - ('linha' in p ? p.linha.valor : p.movimento.valor)),
  );
  return somar([cents(saldoContabAbertura), cents(0 - saldoBancoAbertura), ...anteriores]);
}

/** Um só item com o valor exato, ou um subconjunto de 2 a `maxItens` (a primeira solução). */
function procurar<T extends ElementoPendente>(
  alvo: Cents,
  pool: readonly T[],
  maxItens: number,
): readonly T[] | undefined {
  const exato = pool.find((item) => item.valor === alvo);
  if (exato !== undefined) return [exato];
  const { maxPool, maxPassos } = LIMITES_DIFERENCA_DE_ABERTURA;
  const resultado = procurarSoma(alvo, pool, { maxItens, maxPool, maxPassos });
  return 'itens' in resultado ? resultado.itens : undefined;
}

/**
 * R10 ⚠️ (como a app): só atua quando a diferença do mapa não é 0 e é igual à de abertura
 * (`diferencaDeAbertura`). Procura primeiro (a), entre as linhas anteriores ao início sem par, da
 * mais recente para a mais antiga: uma com o valor exato, ou até 6 que o somem; senão (b), entre os
 * pendentes do banco sem nota até 45 dias depois do início, do mais antigo para o mais recente: um
 * com o valor exato, ou até 4. Tudo o que encontra vem marcado como provável (R2), e a diferença do
 * mapa recalculado é 0. Sem nada a explicar ou sem explicação, `undefined`.
 *
 * @throws RangeError se um valor não for um inteiro seguro de cêntimos, ou uma soma sair do limite
 * exato dos inteiros.
 */
export function explicarDiferencaDeAbertura<M extends ElementoPendente, L extends ElementoPendente>(
  mapa: MapaDeReconciliacao<M, L>,
  dados: DadosDaAbertura<M, L>,
): ExplicacaoDaAbertura<M, L> | undefined {
  const difInicio = diferencaDeAbertura(mapa, dados);
  if (mapa.diferenca === 0 || mapa.diferenca !== difInicio) return undefined;
  return pelaContabilidade(mapa, dados, difInicio) ?? peloBanco(mapa, dados.periodo, difInicio);
}

/** (a) As linhas anteriores ao início sem par, da mais recente para a mais antiga. */
function pelaContabilidade<M extends ElementoPendente, L extends ElementoPendente>(
  mapa: MapaDeReconciliacao<M, L>,
  { emparelhamento, periodo }: DadosDaAbertura<M, L>,
  difInicio: Cents,
): ExplicacaoDaAbertura<M, L> | undefined {
  const emparelhadas = new Set(emparelhamento.aceites.flatMap((aceite) => aceite.linhas));
  const anteriores = emparelhamento.linhas
    .filter((l) => antesDe(l.data, periodo.inicio) && !emparelhadas.has(l))
    .sort((a, b) => compararDatas(b.data, a.data));
  const linhas = procurar(difInicio, anteriores, LIMITES_DIFERENCA_DE_ABERTURA.linhasAnteriores);
  if (linhas === undefined) return undefined;
  const texto = 'provável pendente de período anterior (ainda não movimentado no banco)';
  const nota = Object.freeze({ tipo: 'provavel-pendente-anterior' as const, texto });
  const itens = Object.freeze(
    linhas.map((linha) => Object.freeze({ linha, nota, provavel: true as const })),
  );
  const contabilidade = porData([...mapa.pendentes.contabilidade, ...itens], (p) => p.linha.data);
  const pendentes = Object.freeze({ ...mapa.pendentes, contabilidade });
  return Object.freeze({
    procura: 'contabilidade',
    difInicio,
    itens,
    mapa: mapaDeReconciliacao(mapa, pendentes),
  });
}

/** (b) Os pendentes do banco sem nota até 45 dias depois do início, do mais antigo ao mais recente. */
function peloBanco<M extends ElementoPendente, L extends ElementoPendente>(
  mapa: MapaDeReconciliacao<M, L>,
  { inicio }: PeriodoAReconciliar,
  difInicio: Cents,
): ExplicacaoDaAbertura<M, L> | undefined {
  const doInicio = mapa.pendentes.banco
    .filter(
      (p) =>
        p.nota === undefined &&
        diasEntre(inicio, p.movimento.data) <= LIMITES_DIFERENCA_DE_ABERTURA.diasDepoisDoInicio,
    )
    .map((p) => p.movimento)
    .sort((a, b) => compararDatas(a.data, b.data));
  const movimentos = procurar(difInicio, doInicio, LIMITES_DIFERENCA_DE_ABERTURA.movimentosDoBanco);
  if (movimentos === undefined) return undefined;
  const texto = `provável regularização de um pendente anterior a ${formatarData(inicio)} (já estava no saldo contabilístico de abertura)`;
  const nota = Object.freeze({
    tipo: 'provavel-regularizacao-anterior' as const,
    data: inicio,
    texto,
  });
  const itens = Object.freeze(
    movimentos.map((movimento) => Object.freeze({ movimento, nota, provavel: true as const })),
  );
  const regularizados = new Set<M>(movimentos);
  const pendentes = Object.freeze({
    ...mapa.pendentes,
    banco: Object.freeze(mapa.pendentes.banco.filter((p) => !regularizados.has(p.movimento))),
    anteriores: Object.freeze([...mapa.pendentes.anteriores, ...itens]),
  });
  return Object.freeze({
    procura: 'banco',
    difInicio,
    itens,
    mapa: mapaDeReconciliacao(mapa, pendentes),
  });
}
