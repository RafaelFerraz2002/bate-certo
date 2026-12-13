// Portado da app Gabinete 1.10.30: app/recengine.js (o passo 7 de reconcile, as sugestões para os
// pendentes, e digitsSwap). Mudanças: funções puras e tipadas; Cents; a percentagem com decimal.js
// (`percentagem`, #48) em vez da vírgula flutuante; datas civis de comum; a sugestão leva o tipo e
// os elementos, além do texto, com os valores formatados como no resto do Bate Certo (GL-10). As
// regras ficam iguais.

import { cents, formatar, percentagem, type Cents } from '@bate-certo/dinheiro';

import { afinidade, diasEntre, formatarData, termosDoDescritivo } from '../comum/index.ts';
import type { LinhaDaConta } from './conta-12.ts';
import { conferirEmpresaEConta, type DaEmpresaEConta } from './emparelhar-um-para-um.ts';
import type { Movimento } from './extrato-lido.ts';
import type { Pendentes } from './pendentes.ts';

/** O que as sugestões usam de um movimento do banco. */
export type MovimentoParaSugerir = Pick<Movimento, 'data' | 'valor'> & DaEmpresaEConta;

/** O que as sugestões usam de uma linha da conta 12. */
export type LinhaParaSugerir = Pick<LinhaDaConta, 'data' | 'valor' | 'descricao'> & DaEmpresaEConta;

/**
 * R6 ⚠️ Provisórios (os valores da app, app/recengine.js, passo 7 de `reconcile`):
 * - `diasSinalOuValor`: a distância máxima, em dias, entre o movimento e a linha de uma sugestão de
 *   sinal ou de valor;
 * - `diasDuplicado`: a distância máxima entre uma linha e a sua gémea já emparelhada;
 * - `diferencaMinima` e `percentagemDoBanco`: numa sugestão de valor sem dígitos trocados, a
 *   diferença vai até max(1,00 €; 0,5 % do valor do banco, arredondado ao cêntimo);
 * - `afinidadeMinima`: os pontos de afinidade (palavras e números comuns) mínimos com a gémea.
 */
export const LIMITES_DAS_SUGESTOES = Object.freeze({
  diasSinalOuValor: 10,
  diasDuplicado: 5,
  diferencaMinima: cents(100),
  percentagemDoBanco: '0,5',
  afinidadeMinima: 1,
});

/** O movimento e a linha têm o mesmo valor, em sentidos contrários: débito e crédito trocados? */
export interface SugestaoDeSinal<M, L> {
  readonly tipo: 'sinal';
  readonly movimento: M;
  readonly linha: L;
  readonly texto: string;
}

/** O movimento e a linha têm valores próximos, ou com dois algarismos seguidos trocados. */
export interface SugestaoDeValor<M, L> {
  readonly tipo: 'valor';
  readonly movimento: M;
  readonly linha: L;
  /** A diferença entre os valores, em positivo. */
  readonly diferenca: Cents;
  readonly digitosTrocados: boolean;
  readonly texto: string;
}

/** A linha pode estar lançada em duplicado: a `gemea` já está emparelhada com o banco. */
export interface SugestaoDeDuplicado<L> {
  readonly tipo: 'duplicado';
  readonly linha: L;
  readonly gemea: L;
  readonly texto: string;
}

export type SugestaoParaPendente<M, L> =
  SugestaoDeSinal<M, L> | SugestaoDeValor<M, L> | SugestaoDeDuplicado<L>;

/**
 * Como a app (`digitsSwap`): os dois valores em cêntimos, como texto, têm o mesmo comprimento e
 * diferem em exatamente duas posições seguidas, trocadas (45,30 ↔ 43,50).
 */
export function digitosTrocados(a: Cents, b: Cents): boolean {
  const x = String(a);
  const y = String(b);
  if (x.length !== y.length) return false;
  const diferentes: number[] = [];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) diferentes.push(i);
  const [i, j] = diferentes;
  return (
    diferentes.length === 2 && i !== undefined && j === i + 1 && x[i] === y[j] && x[j] === y[i]
  );
}

const valorAbsoluto = (valor: Cents): Cents => cents(Math.abs(valor));

/** A diferença até onde um valor do banco e um da contabilidade são «próximos». */
function tolerancia(banco: Cents): Cents {
  const { diferencaMinima, percentagemDoBanco } = LIMITES_DAS_SUGESTOES;
  return cents(Math.max(diferencaMinima, percentagem(banco, percentagemDoBanco)));
}

/**
 * A sugestão de sinal ou de valor para um movimento e uma linha, se houver. `maximo` é a
 * `tolerancia` do movimento, calculada uma vez por movimento.
 */
function sinalOuValor<M extends MovimentoParaSugerir, L extends LinhaParaSugerir>(
  movimento: M,
  linha: L,
  maximo: Cents,
): SugestaoDeSinal<M, L> | SugestaoDeValor<M, L> | undefined {
  const banco = valorAbsoluto(movimento.valor);
  if (linha.valor === 0 - movimento.valor) {
    const texto = `Mesmo valor (${formatar(banco)}) mas em sentido contrário — o lançamento pode estar a débito/crédito trocado.`;
    return Object.freeze({ tipo: 'sinal', movimento, linha, texto });
  }
  if (Math.sign(linha.valor) !== Math.sign(movimento.valor)) return undefined;
  const contab = valorAbsoluto(linha.valor);
  const diferenca = valorAbsoluto(cents(contab - banco));
  if (diferenca === 0) return undefined;
  const trocados = digitosTrocados(contab, banco);
  if (!trocados && diferenca > maximo) return undefined;
  const texto = `Valores próximos: banco ${formatar(banco)} × contabilidade ${formatar(contab)} (diferença ${formatar(diferenca)})${trocados ? ' — parecem dígitos trocados' : ''}.`;
  return Object.freeze({
    tipo: 'valor',
    movimento,
    linha,
    diferenca,
    digitosTrocados: trocados,
    texto,
  });
}

/**
 * R6 ⚠️ (como a app): as causas prováveis dos pendentes sem nota (os que ficaram sem par).
 * - `sinal`: um movimento e uma linha com valores simétricos, a `diasSinalOuValor` dias ou menos;
 * - `valor`: o mesmo sentido, a `diasSinalOuValor` dias ou menos, uma diferença maior do que zero e
 *   dois algarismos seguidos trocados (`digitosTrocados`) ou uma diferença até
 *   max(`diferencaMinima`; `percentagemDoBanco` % do valor do banco);
 * - `duplicado`: uma linha com uma gémea em `emparelhados` (as linhas já emparelhadas com o banco):
 *   o mesmo valor, a `diasDuplicado` dias ou menos e pelo menos `afinidadeMinima` pontos de
 *   afinidade. A gémea é a primeira pela ordem de `emparelhados`.
 *
 * Cada movimento fica com a primeira linha que dá sinal ou valor, pela ordem dos pendentes, e cada
 * linha só entra numa dessas sugestões; uma linha pode, além disso, ser um provável duplicado. Um
 * movimento ou uma linha que apareça repetido nos pendentes (a mesma referência) conta uma vez. Saem
 * primeiro as de sinal e valor, pela ordem dos movimentos, e depois os duplicados, pela ordem das
 * linhas. R2: são sugestões, para uma pessoa ver; não mudam nada.
 *
 * **R15:** os pendentes e as linhas de `emparelhados` são todos da `empresa` e da `conta` indicadas
 * (uma gémea de outra conta dava um falso duplicado); a função confere-o
 * (`conferirEmpresaEConta`) antes de procurar sugestões e recusa listas misturadas.
 *
 * @throws RangeError se a empresa ou a conta vier vazia, um elemento for de outra empresa ou conta
 * (R15), ou um valor não for um inteiro seguro de cêntimos.
 */
export function sugerirParaPendentes<M extends MovimentoParaSugerir, L extends LinhaParaSugerir>(
  pendentes: Pick<Pendentes<M, L>, 'banco' | 'contabilidade'> & DaEmpresaEConta,
  emparelhados: readonly L[],
): readonly SugestaoParaPendente<M, L>[] {
  const { empresa, conta, banco, contabilidade } = pendentes;
  // R15: todos os pendentes, também os que têm nota, e as linhas já emparelhadas.
  conferirEmpresaEConta(
    {
      empresa,
      conta,
      movimentos: banco.map((p) => p.movimento),
      linhas: contabilidade.map((p) => p.linha),
    },
    { 'a linha emparelhada': emparelhados },
  );
  // Um elemento repetido nos pendentes (a mesma referência) conta uma vez: uma sugestão por
  // elemento. Dois objetos diferentes com a mesma data e o mesmo valor contam os dois.
  const movimentos = [
    ...new Set(banco.filter((p) => p.nota === undefined).map((p) => p.movimento)),
  ];
  const linhas = [
    ...new Set(contabilidade.filter((p) => p.nota === undefined).map((p) => p.linha)),
  ];
  // Os valores podem chegar de fora (JSON, base de dados): só cêntimos inteiros seguros.
  for (const elemento of [...movimentos, ...linhas, ...emparelhados]) cents(elemento.valor);
  const { diasSinalOuValor, diasDuplicado, afinidadeMinima } = LIMITES_DAS_SUGESTOES;

  const sugestoes: SugestaoParaPendente<M, L>[] = [];
  const usadas = new Set<L>();
  for (const movimento of movimentos) {
    const maximo = tolerancia(valorAbsoluto(movimento.valor));
    for (const linha of linhas) {
      if (usadas.has(linha)) continue;
      if (Math.abs(diasEntre(movimento.data, linha.data)) > diasSinalOuValor) continue;
      const sugestao = sinalOuValor(movimento, linha, maximo);
      if (sugestao === undefined) continue;
      sugestoes.push(sugestao);
      usadas.add(linha);
      break;
    }
  }

  const termos = new Map<L, ReadonlySet<string>>();
  const termosDe = (linha: L): ReadonlySet<string> => {
    let conhecidos = termos.get(linha);
    if (conhecidos === undefined) {
      conhecidos = termosDoDescritivo(linha.descricao);
      termos.set(linha, conhecidos);
    }
    return conhecidos;
  };
  for (const linha of linhas) {
    const gemea = emparelhados.find(
      (outra) =>
        outra !== linha &&
        outra.valor === linha.valor &&
        Math.abs(diasEntre(outra.data, linha.data)) <= diasDuplicado &&
        afinidade(termosDe(outra), termosDe(linha)) >= afinidadeMinima,
    );
    if (gemea === undefined) continue;
    const texto = `Pode estar lançado em duplicado: existe outro lançamento de ${formatar(valorAbsoluto(linha.valor))} em ${formatarData(gemea.data)} já conferido com o banco.`;
    sugestoes.push(Object.freeze({ tipo: 'duplicado', linha, gemea, texto }));
  }
  return Object.freeze(sugestoes);
}
