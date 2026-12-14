// Portado da app Gabinete 1.10.30: app/recengine.js (o passo 1:1 de reconcile). Mudanças: o modelo
// de domínio ganha à app (R2, R6): só o par exato (um só candidato dos dois lados) é aceite pelo
// sistema; os outros ficam sugeridos, ordenados pelo custo, para uma pessoa confirmar (a app aceitava
// todos de forma gulosa). A janela entra como parâmetro; dinheiro em Cents; datas civis de comum.
// A afinidade compara o descritivo do banco com a descrição da linha, como a app faz com as linhas do
// SAF-T (aí o número do documento chega vazio).

import { cents } from '@bate-certo/dinheiro';

import { afinidade, diasEntre, termosDoDescritivo } from '../comum/index.ts';
import type { LinhaDaConta } from './conta-12.ts';
import type { Movimento } from './extrato-lido.ts';

/** R15: de que empresa e de que conta bancária é um movimento ou uma linha da conta 12. */
export interface DaEmpresaEConta {
  /** O identificador da empresa. */
  readonly empresa: string;
  /**
   * O identificador da conta bancária (a que liga o IBAN à sua subconta da 12): o movimento vem do
   * seu extrato; a linha, da sua subconta da 12.
   */
  readonly conta: string;
}

/** O que o emparelhamento usa de um movimento do banco. */
export type MovimentoAEmparelhar = Pick<Movimento, 'data' | 'valor' | 'descritivo'> &
  DaEmpresaEConta;

/** O que o emparelhamento usa de uma linha da conta 12. */
export type LinhaAEmparelhar = Pick<LinhaDaConta, 'data' | 'valor' | 'descricao'> & DaEmpresaEConta;

/**
 * R6 ✅ (decidido a 2026-11-16, com os valores da app): a distância máxima, em dias, entre um
 * movimento e a sua linha. `janela`: a contabilidade depois do banco; `janelaAntes`: a contabilidade
 * antes do banco (cheques). Mudam-se, mais tarde, nas definições do gabinete.
 */
export interface JanelaDoPar {
  readonly janela: number;
  readonly janelaAntes: number;
}

export const JANELA_DO_PAR: JanelaDoPar = Object.freeze({ janela: 45, janelaAntes: 60 });

/**
 * ⚠️ Provisório (os pesos da app, app/recengine.js): o custo de um par provável é
 * `|dias| + diaDepois·[dias > 0] − porPontoDeAfinidade·min(afinidade; maximoAfinidade)`.
 */
export const CUSTO_DO_PAR = Object.freeze({
  diaDepois: 0.5,
  porPontoDeAfinidade: 1.5,
  maximoAfinidade: 6,
});

/** Um movimento e uma linha com o mesmo valor e sentido, dentro da janela. */
export interface ParUmParaUm<M, L> {
  readonly movimento: M;
  readonly linha: L;
  /** A data da linha menos a data do movimento: negativo, a contabilidade veio antes do banco. */
  readonly dias: number;
  /** Quanto menor, mais provável (`CUSTO_DO_PAR`). */
  readonly custo: number;
}

export interface EmparelhamentoUmParaUm<M, L> {
  /** R2: os pares exatos, com um só candidato dos dois lados. Nenhum elemento está em dois (R7). */
  readonly aceitesPeloSistema: readonly ParUmParaUm<M, L>[];
  /** R6, nível provável: os outros pares, para uma pessoa confirmar. Um elemento pode estar em vários. */
  readonly sugeridos: readonly ParUmParaUm<M, L>[];
  /** Os movimentos e as linhas sem nenhum candidato, pela ordem recebida. */
  readonly semPar: SemPar<M, L>;
}

export interface SemPar<M, L> {
  readonly movimentos: readonly M[];
  readonly linhas: readonly L[];
}

/** R15: os movimentos e as linhas a emparelhar, todos da `empresa` e da `conta` indicadas. */
export interface ListasAEmparelhar<M, L> extends SemPar<M, L>, DaEmpresaEConta {}

/**
 * R15: um emparelhamento só liga movimentos e linhas da mesma empresa e da mesma conta. Confere
 * que todos os elementos são da `empresa` e da `conta` das listas, antes de se procurar qualquer
 * par. A mensagem diz o que não bate e a posição do elemento, sem os identificadores. `outras`
 * são mais listas a conferir, pelo nome de cada elemento (por exemplo, «a linha emparelhada»).
 *
 * @throws RangeError se a empresa ou a conta das listas vier vazia, ou um elemento for de outra
 * empresa ou de outra conta.
 */
export function conferirEmpresaEConta(
  { empresa, conta, movimentos, linhas }: ListasAEmparelhar<DaEmpresaEConta, DaEmpresaEConta>,
  outras: Readonly<Record<string, readonly DaEmpresaEConta[]>> = {},
): void {
  for (const [nome, valor] of [
    ['empresa', empresa],
    ['conta', conta],
  ] as const) {
    if (typeof valor !== 'string' || valor.trim() === '') {
      throw new RangeError(`R15: a ${nome} das listas a emparelhar não pode vir vazia.`);
    }
  }
  const conferir = (elementos: readonly DaEmpresaEConta[], qual: string): void => {
    elementos.forEach((elemento, i) => {
      const outra =
        elemento.empresa !== empresa ? 'empresa' : elemento.conta !== conta ? 'conta' : undefined;
      if (outra !== undefined) {
        throw new RangeError(
          `R15: ${qual} ${i + 1} é de outra ${outra}; um emparelhamento só liga elementos da mesma empresa e da mesma conta.`,
        );
      }
    });
  };
  conferir(movimentos, 'o movimento');
  conferir(linhas, 'a linha');
  for (const [qual, elementos] of Object.entries(outras)) conferir(elementos, qual);
}

function completarJanela(opcoes: Partial<JanelaDoPar>): JanelaDoPar {
  const janela = {
    janela: opcoes.janela ?? JANELA_DO_PAR.janela,
    janelaAntes: opcoes.janelaAntes ?? JANELA_DO_PAR.janelaAntes,
  };
  for (const [nome, dias] of Object.entries(janela)) {
    if (!Number.isSafeInteger(dias) || dias < 0) {
      throw new RangeError(`A ${nome} tem de ser um inteiro de dias ≥ 0 (recebido: ${dias}).`);
    }
  }
  return janela;
}

function custoDoPar(dias: number, pontos: number): number {
  const { diaDepois, porPontoDeAfinidade, maximoAfinidade } = CUSTO_DO_PAR;
  return (
    Math.abs(dias) +
    (dias > 0 ? diaDepois : 0) -
    porPontoDeAfinidade * Math.min(pontos, maximoAfinidade)
  );
}

interface Candidato {
  readonly m: number;
  readonly l: number;
  readonly dias: number;
  readonly custo: number;
}

function contar(posicoes: readonly number[]): Map<number, number> {
  const vezes = new Map<number, number>();
  for (const posicao of posicoes) vezes.set(posicao, (vezes.get(posicao) ?? 0) + 1);
  return vezes;
}

/**
 * R6, níveis exato e provável: junta cada movimento às linhas com o mesmo valor e sentido (ao
 * cêntimo) e cuja data fica entre `max(janela; janelaAntes)` dias antes e `janela` dias depois da
 * data do movimento (não a data-valor), como a app. Um par com um só candidato dos dois lados é
 * exato e aceite pelo sistema (R2); os outros ficam sugeridos, ordenados pelo custo, depois pela
 * ordem dos movimentos e depois pela das linhas.
 *
 * **R15:** `movimentos` e `linhas` são todos da `empresa` e da `conta` indicadas; a função
 * confere-o (`conferirEmpresaEConta`) antes de procurar candidatos e recusa listas misturadas.
 *
 * @throws RangeError se a empresa ou a conta vier vazia, um elemento for de outra empresa ou conta
 * (R15), a janela não for um inteiro de dias ≥ 0, ou um valor não for um inteiro seguro de cêntimos.
 */
export function emparelharUmParaUm<M extends MovimentoAEmparelhar, L extends LinhaAEmparelhar>(
  listas: ListasAEmparelhar<M, L>,
  opcoes: Partial<JanelaDoPar> = {},
): EmparelhamentoUmParaUm<M, L> {
  const { janela, janelaAntes } = completarJanela(opcoes);
  conferirEmpresaEConta(listas);
  const { movimentos, linhas } = listas;
  const maisAntes = -Math.max(janela, janelaAntes);
  const linhasPorValor = new Map<number, number[]>();
  linhas.forEach((linha, l) => {
    // Os valores podem chegar de fora (JSON, base de dados): só cêntimos inteiros seguros, para um NaN
    // não fazer par com outro NaN.
    const valor = cents(linha.valor);
    const mesmoValor = linhasPorValor.get(valor);
    if (mesmoValor === undefined) linhasPorValor.set(valor, [l]);
    else mesmoValor.push(l);
  });
  const termosDasLinhas = linhas.map((linha) => termosDoDescritivo(linha.descricao));

  const candidatos: Candidato[] = [];
  movimentos.forEach((movimento, m) => {
    const termos = termosDoDescritivo(movimento.descritivo);
    for (const l of linhasPorValor.get(cents(movimento.valor)) ?? []) {
      const linha = linhas[l] as L;
      const dias = diasEntre(movimento.data, linha.data);
      if (dias > janela || dias < maisAntes) continue;
      candidatos.push({
        m,
        l,
        dias,
        custo: custoDoPar(dias, afinidade(termos, termosDasLinhas[l] as ReadonlySet<string>)),
      });
    }
  });
  candidatos.sort((a, b) => a.custo - b.custo || a.m - b.m || a.l - b.l);

  const porMovimento = contar(candidatos.map((c) => c.m));
  const porLinha = contar(candidatos.map((c) => c.l));
  const par = ({ m, l, dias, custo }: Candidato): ParUmParaUm<M, L> =>
    Object.freeze({ movimento: movimentos[m] as M, linha: linhas[l] as L, dias, custo });
  const exato = (c: Candidato): boolean => porMovimento.get(c.m) === 1 && porLinha.get(c.l) === 1;

  return Object.freeze({
    aceitesPeloSistema: Object.freeze(candidatos.filter(exato).map(par)),
    sugeridos: Object.freeze(candidatos.filter((c) => !exato(c)).map(par)),
    semPar: Object.freeze({
      movimentos: Object.freeze(movimentos.filter((_, m) => !porMovimento.has(m))),
      linhas: Object.freeze(linhas.filter((_, l) => !porLinha.has(l))),
    }),
  });
}
