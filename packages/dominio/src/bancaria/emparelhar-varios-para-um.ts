// Portado da app Gabinete 1.10.30: app/recengine.js (groupPass, o passo 3 de reconcile). Mudanças:
// o modelo de domínio ganha à app (R2): os grupos ficam sugeridos, nunca aceites pelo sistema (a app
// aceitava-os); a soma de subconjuntos é a comum (procurarSoma, #67), que diz quando o limite de
// passos foi atingido (a app desistia em silêncio); dinheiro em Cents; datas civis de comum. Ficam
// iguais: a ordem (n:1 e depois 1:n), o pool, a soma exata e a primeira solução.

import { cents } from '@bate-certo/dinheiro';

import {
  completarLimites,
  diasEntre,
  LIMITES_SOMA_POR_OMISSAO,
  procurarSoma,
  type LimitesSoma,
} from '../comum/index.ts';
import {
  conferirEmpresaEConta,
  type DaEmpresaEConta,
  type LinhaAEmparelhar,
  type ListasAEmparelhar,
  type MovimentoAEmparelhar,
} from './emparelhar-um-para-um.ts';

/** O que os grupos usam de um movimento do banco ou de uma linha da conta 12. */
export type ElementoDoGrupo = Pick<MovimentoAEmparelhar | LinhaAEmparelhar, 'data' | 'valor'> &
  DaEmpresaEConta;

/** Os limites da procura dos grupos: os da soma de subconjuntos e os dias à volta do "um". */
export interface LimitesVariosParaUm extends LimitesSoma {
  /** Os "vários" ficam a no máximo tantos dias, para trás ou para a frente, do "um". */
  readonly dias: number;
}

/**
 * ⚠️ Provisórios (os valores da app, app/recengine.js): ±7 dias, até 8 itens, um pool de 22, 60 000
 * passos e a primeira solução.
 */
export const LIMITES_VARIOS_PARA_UM: LimitesVariosParaUm = Object.freeze({
  dias: 7,
  ...LIMITES_SOMA_POR_OMISSAO,
});

/**
 * R6, nível 3: `n:1`, uma linha = vários movimentos; `1:n`, um movimento = várias linhas. Os
 * "vários" vêm pela ordem em que foram recebidos.
 */
export interface GrupoSugerido<M, L> {
  readonly tipo: 'n:1' | '1:n';
  readonly movimentos: readonly M[];
  readonly linhas: readonly L[];
}

export interface EmparelhamentoVariosParaUm<M, L> {
  /** R2: só sugeridos, para uma pessoa confirmar. Nenhum elemento está em dois grupos (R7). */
  readonly sugeridos: readonly GrupoSugerido<M, L>[];
  /** A procura de algum grupo parou no limite de passos sem resposta certa. */
  readonly limiteAtingido: boolean;
}

/**
 * R6, nível 3, com a soma exata, como a app: primeiro procura, para cada linha sem par, vários
 * movimentos que lhe somem o valor (`n:1`); depois, para cada movimento ainda livre, várias linhas
 * (`1:n`). Os candidatos são os elementos livres do outro lado com o mesmo sinal, valor absoluto
 * menor e a ±`dias` dias, do mais perto para o mais longe; a procura é a de `procurarSoma`, com os
 * limites dados. Um elemento que entra num grupo já não entra noutro.
 *
 * **R15:** os movimentos e as linhas de `semPar` (por exemplo, os que `emparelharUmParaUm` deixou
 * sem par) são todos da `empresa` e da `conta` indicadas; a função confere-o
 * (`conferirEmpresaEConta`) antes de procurar grupos e recusa listas misturadas.
 *
 * @throws RangeError se a empresa ou a conta vier vazia, um elemento for de outra empresa ou conta
 * (R15), `dias` ou um limite não for um inteiro ≥ 0, ou um valor não for um inteiro seguro de
 * cêntimos.
 */
export function emparelharVariosParaUm<M extends ElementoDoGrupo, L extends ElementoDoGrupo>(
  semPar: ListasAEmparelhar<M, L>,
  opcoes: Partial<LimitesVariosParaUm> = {},
): EmparelhamentoVariosParaUm<M, L> {
  const dias = opcoes.dias ?? LIMITES_VARIOS_PARA_UM.dias;
  if (!Number.isSafeInteger(dias) || dias < 0) {
    throw new RangeError(`Os dias do grupo têm de ser um inteiro ≥ 0 (recebido: ${dias}).`);
  }
  const limites = completarLimites(opcoes);
  conferirEmpresaEConta(semPar);
  // Os valores podem chegar de fora (JSON, base de dados): só cêntimos inteiros seguros.
  for (const elemento of [...semPar.movimentos, ...semPar.linhas]) cents(elemento.valor);
  const usados = new Set<ElementoDoGrupo>();
  const sugeridos: GrupoSugerido<M, L>[] = [];
  let limiteAtingido = false;

  const procurar = <U extends ElementoDoGrupo, V extends ElementoDoGrupo>(
    uns: readonly U[],
    varios: readonly V[],
    agrupar: (um: U, escolhidos: V[]) => GrupoSugerido<M, L>,
  ): void => {
    // O mesmo objeto repetido entra uma vez só no pool: não se pode somar a si próprio.
    const vistos = new Set<V>();
    const primeiraVez = varios.map((item) => {
      if (vistos.has(item)) return false;
      vistos.add(item);
      return true;
    });
    for (const um of uns) {
      if (usados.has(um)) continue;
      // Os mais baratos primeiro; a distância só se calcula para os que passam.
      const pool = varios
        .map((item, posicao) => ({ item, posicao, valor: item.valor }))
        .filter(
          ({ item, posicao, valor }) =>
            primeiraVez[posicao] === true &&
            !usados.has(item) &&
            Math.sign(valor) === Math.sign(um.valor) &&
            Math.abs(valor) < Math.abs(um.valor),
        )
        .map((candidato) => ({
          ...candidato,
          distancia: Math.abs(diasEntre(um.data, candidato.item.data)),
        }))
        .filter(({ distancia }) => distancia <= dias)
        .sort((a, b) => a.distancia - b.distancia);
      if (pool.length < 2) continue;
      const resultado = procurarSoma(um.valor, pool, limites);
      if ('limiteAtingido' in resultado) limiteAtingido = true;
      if (!('itens' in resultado)) continue;
      const escolhidos = [...resultado.itens]
        .sort((a, b) => a.posicao - b.posicao)
        .map(({ item }) => item);
      for (const elemento of [um, ...escolhidos]) usados.add(elemento);
      sugeridos.push(Object.freeze(agrupar(um, escolhidos)));
    }
  };
  procurar(semPar.linhas, semPar.movimentos, (linha, movimentos) => ({
    tipo: 'n:1',
    movimentos: Object.freeze(movimentos),
    linhas: Object.freeze([linha]),
  }));
  procurar(semPar.movimentos, semPar.linhas, (movimento, linhas) => ({
    tipo: '1:n',
    movimentos: Object.freeze([movimento]),
    linhas: Object.freeze(linhas),
  }));
  return Object.freeze({ sugeridos: Object.freeze(sugeridos), limiteAtingido });
}
