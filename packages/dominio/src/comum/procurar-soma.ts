// Portado da app Gabinete 1.10.30: app/recengine.js (subset, nos grupos e na diferença de abertura)
// e app/ccengine.js (subset em analyze; a procura em confront). Mudanças: uma só função; os limites
// são parâmetros com nome; o resultado distingue "sem solução" de "limite atingido"; valores em
// Cents; o corte "passou do alvo" só se aplica quando o pool não mistura sinais (a app cortava
// sempre e perdia soluções na diferença de abertura); opção de preferir a solução com menos itens.

import { cents, somar, type Cents } from '@bate-certo/dinheiro';

/** `'primeira'`: a primeira solução pela ordem do pool (como a app); `'menor'`: a de menos itens. */
export type PreferenciaSoma = 'primeira' | 'menor';

export interface LimitesSoma {
  /** Máximo de itens numa solução (inclusive). */
  readonly maxItens: number;
  /** Só se procura nos primeiros `maxPool` itens, pela ordem recebida. */
  readonly maxPool: number;
  /** Máximo de passos (nós visitados) antes de desistir com `limiteAtingido`. */
  readonly maxPassos: number;
  readonly preferir: PreferenciaSoma;
}

/**
 * Os limites da app Gabinete 1.10.30 nos grupos vários-para-um (app/recengine.js, subset).
 * ⚠️ Provisórios (#67): cada uso passa os seus quando precisar de outros.
 */
export const LIMITES_SOMA_POR_OMISSAO: LimitesSoma = Object.freeze({
  maxItens: 8,
  maxPool: 22,
  maxPassos: 60_000,
  preferir: 'primeira',
});

export interface ItemSoma {
  readonly valor: Cents;
}

/**
 * `itens`: a solução, com 2 itens ou mais, pela ordem do pool. `semSolucao`: a procura acabou e não
 * há nenhuma. `limiteAtingido`: a procura parou em `maxPassos` antes de dar uma resposta certa (com
 * `preferir: 'menor'`, também quando já tinha uma solução mas não sabia se havia outra mais pequena).
 */
export type ResultadoSoma<T> =
  | { readonly itens: readonly T[] }
  | { readonly semSolucao: true }
  | { readonly limiteAtingido: true };

/** Uma solução tem pelo menos 2 itens: um só item igual ao alvo é o emparelhamento 1:1, não este. */
const MIN_ITENS = 2;

/**
 * Os limites pedidos, com os por omissão onde faltam (um `undefined` explícito também falta).
 *
 * @throws RangeError se um limite não for um inteiro ≥ 0, ou `preferir` não for um dos dois.
 */
export function completarLimites(limites: Partial<LimitesSoma>): LimitesSoma {
  const omissao = LIMITES_SOMA_POR_OMISSAO;
  const completos = {
    maxItens: limites.maxItens ?? omissao.maxItens,
    maxPool: limites.maxPool ?? omissao.maxPool,
    maxPassos: limites.maxPassos ?? omissao.maxPassos,
    preferir: limites.preferir ?? omissao.preferir,
  };
  for (const nome of ['maxItens', 'maxPool', 'maxPassos'] as const) {
    const valor = completos[nome];
    if (!Number.isSafeInteger(valor) || valor < 0) {
      throw new RangeError(`O limite ${nome} tem de ser um inteiro ≥ 0 (recebido: ${valor}).`);
    }
  }
  if (completos.preferir !== 'primeira' && completos.preferir !== 'menor') {
    throw new RangeError(
      `preferir tem de ser 'primeira' ou 'menor' (recebido: ${String(completos.preferir)}).`,
    );
  }
  return completos;
}

/**
 * "Passou do alvo": com todos os valores do mesmo lado do zero, a soma só se afasta nesse sentido e o
 * ramo corta-se (o sentido vem dos itens, por isso um alvo do outro lado do zero corta logo). Com
 * sinais misturados não se corta (a app cortava e perdia soluções).
 */
function criarCorte(alvo: Cents, pool: readonly ItemSoma[]): (soma: number) => boolean {
  const temPositivos = pool.some((item) => item.valor > 0);
  const temNegativos = pool.some((item) => item.valor < 0);
  if (temPositivos && temNegativos) return () => false;
  return temNegativos ? (soma) => soma < alvo : (soma) => soma > alvo;
}

/**
 * Procura, em profundidade e pela ordem do pool, um conjunto de 2 a `maxItens` itens cujos valores
 * somam exatamente `alvo` (R6, nível 3). Devolve os próprios itens recebidos.
 *
 * @throws RangeError se um limite não for um inteiro ≥ 0, ou se a soma dos valores do pool (em
 * absoluto) sair do limite exato dos inteiros: as somas parciais da procura ficam sempre exatas.
 */
export function procurarSoma<T extends ItemSoma>(
  alvo: Cents,
  itens: readonly T[],
  limites: Partial<LimitesSoma> = {},
): ResultadoSoma<T> {
  const { maxItens, maxPool, maxPassos, preferir } = completarLimites(limites);
  const pool = itens.slice(0, maxPool);
  somar(pool.map((item) => cents(Math.abs(item.valor))));
  const passaDoAlvo = criarCorte(alvo, pool);

  let melhor: T[] | undefined;
  let passos = 0;
  const escolha: T[] = [];
  // Com 'menor', depois de uma solução só interessam outras mais pequenas.
  const tamanhoMaximo = (): number => (melhor === undefined ? maxItens : melhor.length - 1);
  const acabou = (): boolean =>
    passos > maxPassos ||
    (melhor !== undefined && (preferir === 'primeira' || tamanhoMaximo() < MIN_ITENS));

  const visitar = (inicio: number, soma: number): void => {
    passos += 1;
    if (passos > maxPassos) return;
    if (soma === alvo && escolha.length >= MIN_ITENS) {
      melhor = [...escolha];
      return;
    }
    if (escolha.length >= tamanhoMaximo()) return;
    for (let posicao = inicio; posicao < pool.length; posicao += 1) {
      const item = pool[posicao];
      if (item === undefined) break;
      const novaSoma = soma + item.valor;
      if (passaDoAlvo(novaSoma)) continue;
      escolha.push(item);
      visitar(posicao + 1, novaSoma);
      escolha.pop();
      // Com 'menor', uma solução encontrada encolhe o tamanho máximo: os irmãos já não cabem.
      if (acabou() || escolha.length >= tamanhoMaximo()) return;
    }
  };
  visitar(0, 0);

  if (passos > maxPassos) return { limiteAtingido: true };
  return melhor === undefined ? { semSolucao: true } : { itens: melhor };
}
