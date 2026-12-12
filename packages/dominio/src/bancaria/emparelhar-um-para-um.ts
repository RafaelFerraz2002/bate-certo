// Portado da app Gabinete 1.10.30: app/recengine.js (o passo 1:1 de reconcile). Mudanças: o modelo
// de domínio ganha à app (R2, R6): só o par exato (um só candidato dos dois lados) é aceite pelo
// sistema; os outros ficam sugeridos, ordenados pelo custo, para uma pessoa confirmar (a app aceitava
// todos de forma gulosa). A janela entra como parâmetro; dinheiro em Cents; datas civis de comum.
// A afinidade compara o descritivo do banco com a descrição da linha, como a app faz com as linhas do
// SAF-T (aí o número do documento chega vazio).

import type { Cents } from '@bate-certo/dinheiro';

import { afinidade, diasEntre, termosDoDescritivo, type DataCivil } from '../comum/index.ts';

/** O que o emparelhamento usa de um movimento do banco (por exemplo, um `Movimento`). */
export interface MovimentoAEmparelhar {
  readonly data: DataCivil;
  /** R5: positivo, entrou dinheiro; negativo, saiu. */
  readonly valor: Cents;
  readonly descritivo: string;
}

/** O que o emparelhamento usa de uma linha da conta 12 (por exemplo, uma `LinhaDaConta`). */
export interface LinhaAEmparelhar {
  readonly data: DataCivil;
  /** R5: débito menos crédito, com o mesmo sinal do movimento que lhe corresponde. */
  readonly valor: Cents;
  readonly descricao: string;
}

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
 * @throws RangeError se a janela não for um inteiro de dias ≥ 0.
 */
export function emparelharUmParaUm<M extends MovimentoAEmparelhar, L extends LinhaAEmparelhar>(
  movimentos: readonly M[],
  linhas: readonly L[],
  opcoes: Partial<JanelaDoPar> = {},
): EmparelhamentoUmParaUm<M, L> {
  const { janela, janelaAntes } = completarJanela(opcoes);
  const maisAntes = -Math.max(janela, janelaAntes);
  const linhasPorValor = new Map<number, number[]>();
  linhas.forEach((linha, l) => {
    const mesmoValor = linhasPorValor.get(linha.valor);
    if (mesmoValor === undefined) linhasPorValor.set(linha.valor, [l]);
    else mesmoValor.push(l);
  });
  const termosDasLinhas = linhas.map((linha) => termosDoDescritivo(linha.descricao));

  const candidatos: Candidato[] = [];
  movimentos.forEach((movimento, m) => {
    const termos = termosDoDescritivo(movimento.descritivo);
    for (const l of linhasPorValor.get(movimento.valor) ?? []) {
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
