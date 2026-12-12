// Portado da app Gabinete 1.10.30: app/parser.js (similar, K, reconcile e, no fim de parse0, o saldo
// final confirmado pelo documento, textLossy e quality). Mudanças: R2, a app trocava sozinha o saldo
// final lido pelo calculado quando este aparecia 2 ou 3 vezes no documento (closingConfirmed); aqui o
// saldo final não muda e só se sugere, com um aviso, para uma pessoa decidir; os pesos são uma
// constante congelada, passada por parâmetro, sem o `K` mutável e exportado; sem alterar o
// resultado da leitura (a app escrevia nas linhas); dinheiro em `Cents`, com contas exatas (um saldo
// candidato fora dos inteiros exatos, ou longe demais do anterior, não conta); o IBAN lê-se com o
// `lerMetadadosExtrato` (#77). Desvio (erro da app, decisão do dono, 2026-12-12, #80): os traços
// sozinhos (o zero de uma coluna vazia) não contam como aparições do saldo final calculado. O resto
// da regra fica igual.
//
// O último passo do leitor de extratos em PDF (#80): em vez de confiar em cada número lido, escolhe o
// caminho de saldos mais coerente com os montantes e os saldos lidos, corrige os erros do OCR e diz
// de cada linha se está `ok`, `auto` (corrigida) ou `rever`.

import { cents, formatar, type Cents } from '@bate-certo/dinheiro';
import {
  normalizarTexto,
  type EstadoLeitura,
  type LadoMovimento,
  type SaldoFinal,
  type SaldoInicial,
} from '@bate-certo/dominio';

import type { PaginaLida } from './linhas.ts';
import { lerMetadadosExtrato } from './metadados.ts';
import { numerosDaLinha, type OpcoesMontante } from './montantes.ts';
import type { LinhasDoExtrato, MovimentoBruto, ValorLido } from './movimentos.ts';
import { saldosDoExtrato } from './saldos.ts';

/** Os pesos da reconciliação (ver `PESOS_RECONCILIACAO`). */
export interface PesosReconciliacao {
  readonly saldo: number;
  readonly montante: number;
  readonly qualidade: number;
  readonly saldoParecido: number;
  readonly montanteParecido: number;
  readonly sentidoContrario: number;
  readonly montanteZero: number;
  readonly pontoDeControlo: number;
  readonly saldoFinal: number;
  readonly larguraDoFeixe: number;
}

/**
 * ⚠️ Os pesos provisórios da reconciliação, os da app Gabinete 1.10.30 (app/parser.js: `K` e as
 * constantes de `reconcile`). Foram afinados pela app com extratos reais, que não vêm para o Bate
 * Certo: não se mudam sem esses extratos. Cada passo do caminho soma pontos:
 * - o saldo lido bate: `saldo` × w(confiança) × (1 − `qualidade` + `qualidade` × qualidade do OCR);
 *   é parecido: `saldoParecido`;
 * - o montante lido bate: `montante` × o mesmo fator; é parecido: `montanteParecido`;
 * - o sentido contrário ao lado lido: `sentidoContrario`; um montante zero: `montanteZero`;
 * - o saldo de um ponto de controlo (o transporte de página): `pontoDeControlo`;
 * - no fim, o saldo final lido: `saldoFinal`.
 *
 * w(c) = 0,5 + 0,5 × min(1, c). O feixe guarda os `larguraDoFeixe` melhores caminhos.
 */
export const PESOS_RECONCILIACAO: PesosReconciliacao = Object.freeze({
  saldo: 2,
  montante: 1.8,
  qualidade: 0.3,
  saldoParecido: 0.8,
  montanteParecido: 0.4,
  sentidoContrario: -0.6,
  montanteZero: -2,
  pontoDeControlo: 4,
  saldoFinal: 6,
  larguraDoFeixe: 12,
});

/**
 * ⚠️ Os limites provisórios do fim da leitura, os da app Gabinete 1.10.30 (app/parser.js, parse0).
 */
export const RECONCILIACAO_LEITURA = Object.freeze({
  /** As aparições do saldo calculado no documento contam com esta confiança ou mais… */
  confiancaDasAparicoes: 0.6,
  /** … e sugere-se com estas aparições… */
  aparicoesSempre: 3,
  /** … ou com estas, se nenhuma linha ficar `rever` ou se não houver saldo final. */
  aparicoesComCadeiaCerta: 2,
  /** Texto com perdas: mais desta fração das linhas com números tem lixo na zona das datas… */
  fracaoComLixo: 0.3,
  /** … ou o texto tem «IBAN» e não se leu nenhum. */
  iban: /\bIBAN\b/,
  /** Qualidade: este peso × as linhas `ok` / as linhas… */
  pesoDasLinhasOk: 0.7,
  /** … mais este, se o saldo final calculado for o do extrato. */
  pesoDoSaldoFinal: 0.3,
  avisoSemSaldoInicial: 'Saldo inicial não encontrado.',
});

/** Uma linha do extrato depois de reconciliada. */
export interface MovimentoReconciliado {
  /** O movimento como se leu. */
  readonly lido: MovimentoBruto;
  /** O montante pela diferença entre os saldos, sem sinal. Pode ser zero: a linha fica `rever`. */
  readonly valor: Cents;
  /** Pelos saldos: `C` se o saldo sobe (ou fica igual), `D` se desce. */
  readonly lado: LadoMovimento;
  /** O saldo depois do movimento, no caminho escolhido. */
  readonly saldo: Cents;
  readonly estado: EstadoLeitura;
}

/**
 * R2: o saldo final calculado aparece várias vezes no documento e não é o do extrato. A app trocava-o
 * sozinha; aqui só se sugere, e uma pessoa decide.
 */
export interface SugestaoSaldoFinal {
  /** O saldo final do extrato (lido ou pelos totais), se existir. Não muda. */
  readonly lido?: SaldoFinal;
  readonly calculado: Cents;
  /** Quantas vezes o calculado (sem sinal) aparece no documento. */
  readonly aparicoes: number;
}

export interface LeituraReconciliada {
  /** Pela ordem dos movimentos lidos. */
  readonly movimentos: readonly MovimentoReconciliado[];
  /** Falta se o extrato não o diz e não se pôde deduzir: a cadeia parte então do zero. */
  readonly saldoInicial?: SaldoInicial;
  /** O do extrato, que a reconciliação nunca muda (R2). */
  readonly saldoFinal?: SaldoFinal;
  /** O saldo depois do último movimento reconciliado (sem movimentos, o inicial, ou zero). */
  readonly saldoFinalCalculado: Cents;
  readonly sugestaoSaldoFinal?: SugestaoSaldoFinal;
  /** Para a pessoa, em português. */
  readonly avisos: readonly string[];
  /** O texto do PDF perdeu-se em parte (por exemplo, um OCR mau): convém rever o original. */
  readonly textoComPerdas: boolean;
  /** De 0 a 1: as linhas `ok` e se o saldo final calculado bate com o do extrato. */
  readonly qualidade: number;
}

export interface EntradaReconciliacao {
  /** As páginas da leitura (as linhas limpas), para o texto todo e as aparições do saldo. */
  readonly paginas: readonly PaginaLida[];
  /** O resultado do `lerLinhasDoExtrato` dessas páginas. */
  readonly linhas: LinhasDoExtrato;
}

export interface OpcoesReconciliacao extends OpcoesMontante {
  /** Por omissão, `PESOS_RECONCILIACAO`. */
  readonly pesos?: PesosReconciliacao;
}

const L = RECONCILIACAO_LEITURA;

/**
 * ⚠️ O erro típico do OCR: os algarismos dos dois valores (sem sinal) diferem em até 2 posições, com
 * o mesmo número de algarismos, ou um tem um algarismo a mais ou a menos.
 */
export function parecido(a: Cents, b: Cents): boolean {
  const x = Math.abs(a).toString();
  const y = Math.abs(b).toString();
  if (x.length === y.length) return [...x].filter((d, i) => d !== y[i]).length <= 2;
  if (Math.abs(x.length - y.length) !== 1) return false;
  const [maior, menor] = x.length > y.length ? [x, y] : [y, x];
  return [...maior].some((_, i) => maior.slice(0, i) + maior.slice(i + 1) === menor);
}

/**
 * O resultado de uma soma ou diferença de dois valores em cêntimos, ou `undefined` se tiver saído dos
 * inteiros exatos. Basta o `isSafeInteger`: um resultado verdadeiro fora deles arredonda para fora
 * deles. Não usa o `somar` (em `bigint`, como o `somaExata` de `saldos.ts`) porque corre centenas de vezes por linha.
 */
function exato(valor: number): Cents | undefined {
  return Number.isSafeInteger(valor) ? cents(valor) : undefined;
}

/** Os sinais possíveis de um movimento: o do lado lido, ou os dois (primeiro o débito). */
const sinais = (lado: LadoMovimento | null): readonly (-1 | 1)[] => {
  if (lado === 'D') return [-1];
  return lado === 'C' ? [1] : [-1, 1];
};

/** Um caminho no feixe: o saldo a que chegou, os pontos e o caminho de onde veio. */
interface Caminho {
  readonly saldo: Cents;
  readonly pontos: number;
  readonly anterior?: Caminho;
}

/** Os saldos de cada passo de um caminho, do primeiro movimento ao último. */
function saldosDe(caminho: Caminho | undefined): Cents[] {
  const saldos: Cents[] = [];
  for (let c = caminho; c?.anterior; c = c.anterior) saldos.push(c.saldo);
  return saldos.reverse();
}

/** O fator de confiança de uma leitura: w(confiança) × (1 − q + q × qualidade do OCR). */
function fator({ confianca, qualidade }: ValorLido, pesoDaQualidade: number): number {
  // Como na app: uma confiança que não é um número conta como 0, e uma qualidade em falta como 1.
  const w = 0.5 + 0.5 * Math.min(1, confianca || 0);
  const q = Number.isFinite(qualidade) ? qualidade : 1;
  return w * (1 - pesoDaQualidade + pesoDaQualidade * q);
}

/**
 * ⚠️ Os saldos candidatos depois de um movimento, pela ordem da app: o saldo lido; cada saldo do
 * feixe mais ou menos o montante lido; o saldo lido do movimento seguinte menos ou mais o montante
 * dele. Sem repetidos e sem os que saem dos inteiros exatos.
 */
function candidatos(
  m: MovimentoBruto,
  seguinte: MovimentoBruto | undefined,
  feixe: readonly Caminho[],
): Cents[] {
  const lista: (Cents | undefined)[] = [m.saldo?.valor];
  const { montante } = m;
  if (montante) {
    for (const { saldo } of feixe) {
      lista.push(...sinais(m.lado).map((s) => exato(saldo + s * montante.valor)));
    }
  }
  if (seguinte?.saldo && seguinte.montante) {
    const { saldo, montante: depois } = seguinte;
    lista.push(...sinais(seguinte.lado).map((s) => exato(saldo.valor - s * depois.valor)));
  }
  return [...new Set(lista.filter((c) => c !== undefined))];
}

/** Se a leitura bate com o valor e se está perto (bate, é parecida ou não se leu). */
function comparar(lido: ValorLido | null, valor: Cents): { bate: boolean; perto: boolean } {
  if (!lido) return { bate: false, perto: true };
  const bate = lido.valor === valor;
  return { bate, perto: bate || parecido(lido.valor, valor) };
}

/** Os pontos de uma leitura (saldo ou montante): bate, com o fator de confiança, ou é parecida. */
function pontosDaLeitura(
  lido: ValorLido | null,
  valor: Cents,
  tipo: 'saldo' | 'montante',
  pesos: PesosReconciliacao,
): number {
  if (!lido) return 0;
  const { bate, perto } = comparar(lido, valor);
  if (bate) return pesos[tipo] * fator(lido, pesos.qualidade);
  return perto ? pesos[`${tipo}Parecido`] : 0;
}

/** ⚠️ Os pontos de um passo do caminho, de `antes` para `saldo`, com o montante `montante`. */
function pontosDoPasso(
  m: MovimentoBruto,
  passo: { readonly antes: Cents; readonly saldo: Cents; readonly montante: Cents },
  pontoDeControlo: Cents | undefined,
  pesos: PesosReconciliacao,
): number {
  const { antes, saldo, montante } = passo;
  const contrario =
    m.montante !== null &&
    m.lado !== null &&
    montante !== 0 &&
    Math.sign(saldo - antes) !== (m.lado === 'D' ? -1 : 1);
  return (
    pontosDaLeitura(m.saldo, saldo, 'saldo', pesos) +
    pontosDaLeitura(m.montante, montante, 'montante', pesos) +
    (contrario ? pesos.sentidoContrario : 0) +
    (montante === 0 ? pesos.montanteZero : 0) +
    (pontoDeControlo === saldo ? pesos.pontoDeControlo : 0)
  );
}

/**
 * ⚠️ Um passo do feixe: para cada candidato, o melhor caminho que lá chega (no empate, o primeiro do
 * feixe); ficam os `larguraDoFeixe` melhores (no empate, pela ordem dos candidatos).
 */
function avancar(
  m: MovimentoBruto,
  feixe: readonly Caminho[],
  lista: readonly Cents[],
  pontoDeControlo: Cents | undefined,
  pesos: PesosReconciliacao,
): Caminho[] {
  const seguintes: Caminho[] = [];
  for (const saldo of lista) {
    let melhor: Caminho | undefined;
    for (const anterior of feixe) {
      const montante = exato(Math.abs(saldo - anterior.saldo));
      if (montante === undefined) continue;
      const passo = { antes: anterior.saldo, saldo, montante };
      const pontos = anterior.pontos + pontosDoPasso(m, passo, pontoDeControlo, pesos);
      if (!melhor || pontos > melhor.pontos) melhor = { saldo, pontos, anterior };
    }
    if (melhor) seguintes.push(melhor);
  }
  return seguintes.toSorted((a, b) => b.pontos - a.pontos).slice(0, pesos.larguraDoFeixe);
}

/**
 * ⚠️ A pesquisa em feixe (como a app, uma escolha global à Viterbi): o caminho de saldos com mais
 * pontos, do saldo inicial ao último movimento; no fim, o saldo final lido ganha pontos.
 */
function escolherCaminho(
  movimentos: readonly MovimentoBruto[],
  inicial: Cents,
  final: Cents | undefined,
  pontosDeControlo: ReadonlyMap<number, Cents>,
  pesos: PesosReconciliacao,
): Cents[] {
  let feixe: Caminho[] = [{ saldo: inicial, pontos: 0 }];
  for (const [i, m] of movimentos.entries()) {
    const ponto = pontosDeControlo.get(i);
    const proximo = avancar(m, feixe, candidatos(m, movimentos[i + 1], feixe), ponto, pesos);
    // Sem candidatos, ou todos longe demais dos caminhos (fora dos inteiros exatos), como na app,
    // os candidatos são os saldos do feixe: fica-se no mesmo saldo.
    const mesmoSaldo = feixe.map((c) => c.saldo);
    feixe = proximo.length > 0 ? proximo : avancar(m, feixe, mesmoSaldo, ponto, pesos);
  }
  const pontosNoFim = (c: Caminho): number =>
    c.saldo === final ? c.pontos + pesos.saldoFinal : c.pontos;
  // O primeiro com mais pontos (como a ordenação estável da app).
  const melhor = feixe.reduce((a, b) => (pontosNoFim(b) > pontosNoFim(a) ? b : a));
  return saldosDe(melhor);
}

/**
 * ⚠️ O estado de uma linha: `rever` com o montante zero; `ok` se o saldo e o montante lidos batem;
 * `auto` se um bate e o outro falta, é igual ou é parecido; `rever` no resto.
 */
function estadoDe(m: MovimentoBruto, saldo: Cents, valor: Cents): EstadoLeitura {
  if (valor === 0) return 'rever';
  const s = comparar(m.saldo, saldo);
  const v = comparar(m.montante, valor);
  if (s.bate && v.bate) return 'ok';
  return (s.bate || v.bate) && s.perto && v.perto ? 'auto' : 'rever';
}

/** O montante, o lado e o estado de cada linha, pelo caminho escolhido. */
function reconciliarMovimentos(
  movimentos: readonly MovimentoBruto[],
  inicial: Cents,
  caminho: readonly Cents[],
): MovimentoReconciliado[] {
  let antes = inicial;
  return movimentos.map((lido, i) => {
    // O caminho tem um saldo por movimento: o `?? antes` é só para o tipo.
    const saldo = caminho[i] ?? antes;
    // O caminho só tem passos com a diferença dentro dos inteiros exatos.
    const valor = cents(Math.abs(saldo - antes));
    const reconciliado = {
      lido,
      valor,
      lado: saldo >= antes ? ('C' as const) : ('D' as const),
      saldo,
      estado: estadoDe(lido, saldo, valor),
    };
    antes = saldo;
    return reconciliado;
  });
}

/**
 * ⚠️ Quantas vezes o valor (sem sinal) aparece nos números de todas as linhas, com confiança 0,6 ou
 * mais. Um traço sozinho (o zero de uma coluna vazia) não conta (desvio à app, #80).
 */
function aparicoes(paginas: readonly PaginaLida[], valor: Cents, opcoes: OpcoesMontante): number {
  const procurado = Math.abs(valor);
  return paginas
    .flatMap((p) => p.linhas)
    .flatMap((linha) => numerosDaLinha(linha.palavras, 0, opcoes))
    .filter((n) => !n.traco && n.valor === procurado && n.confianca >= L.confiancaDasAparicoes)
    .length;
}

function avisoDaSugestao({ lido, calculado, aparicoes: vezes }: SugestaoSaldoFinal): string {
  if (!lido) {
    return `O extrato não indica o saldo final; o calculado (${formatar(calculado)}) aparece ${vezes} vezes no documento.`;
  }
  const qual = lido.origem === 'totais' ? 'pelos totais' : 'lido';
  return `O saldo final ${qual} (${formatar(lido.valor)}) difere do calculado (${formatar(calculado)}), que aparece ${vezes} vezes no documento.`;
}

/**
 * ⚠️ R2: com movimentos e o saldo final calculado diferente do do extrato, sugere-se o calculado se
 * aparecer 3 ou mais vezes no documento, ou 2 se nenhuma linha ficar `rever` ou se o extrato não
 * tiver saldo final. O saldo final do extrato nunca muda.
 */
function sugerirSaldoFinal(
  paginas: readonly PaginaLida[],
  movimentos: readonly MovimentoReconciliado[],
  calculado: Cents,
  saldoFinal: SaldoFinal | undefined,
  opcoes: OpcoesMontante,
): SugestaoSaldoFinal | undefined {
  if (movimentos.length === 0 || calculado === saldoFinal?.valor) return undefined;
  const vezes = aparicoes(paginas, calculado, opcoes);
  const cadeiaCerta = movimentos.every((m) => m.estado !== 'rever');
  const chega =
    vezes >= L.aparicoesSempre ||
    (vezes >= L.aparicoesComCadeiaCerta && (cadeiaCerta || !saldoFinal));
  if (!chega) return undefined;
  return { ...(saldoFinal && { lido: saldoFinal }), calculado, aparicoes: vezes };
}

/** ⚠️ Mais de 30 % das linhas com números com lixo nas datas, ou «IBAN» no texto sem IBAN lido. */
function comPerdas({ paginas, linhas }: EntradaReconciliacao): boolean {
  const { linhasComNumeros, linhasComLixoNasDatas } = linhas.estatisticas;
  if (linhasComNumeros > 0 && linhasComLixoNasDatas / linhasComNumeros > L.fracaoComLixo) {
    return true;
  }
  const texto = paginas.map((p) => p.linhas.map((l) => l.texto).join('\n')).join('\n');
  const normalizado = normalizarTexto(texto);
  return L.iban.test(normalizado) && !lerMetadadosExtrato(normalizado).metadados.iban;
}

/** ⚠️ 0,7 × as linhas `ok` / as linhas + 0,3 se o saldo final calculado for o do extrato. */
function qualidadeDe(
  movimentos: readonly MovimentoReconciliado[],
  calculado: Cents,
  saldoFinal: SaldoFinal | undefined,
): number {
  if (movimentos.length === 0) return 0;
  const ok = movimentos.filter((m) => m.estado === 'ok').length;
  const final = calculado === saldoFinal?.valor ? L.pesoDoSaldoFinal : 0;
  return (ok / movimentos.length) * L.pesoDasLinhasOk + final;
}

/** Sem saldo inicial, o aviso de que se partiu do zero; com uma sugestão (R2), o seu aviso. */
function avisosDaReconciliacao(
  saldoInicial: SaldoInicial | undefined,
  sugestao: SugestaoSaldoFinal | undefined,
): string[] {
  return [
    ...(saldoInicial ? [] : [L.avisoSemSaldoInicial]),
    ...(sugestao ? [avisoDaSugestao(sugestao)] : []),
  ];
}

/**
 * ⚠️ Reconcilia a leitura de um extrato em PDF, pelas regras da app: escolhe os saldos inicial e
 * final (`saldosDoExtrato`); sem saldo inicial, parte do zero, com um aviso; escolhe o caminho de
 * saldos mais coerente com o que se leu (pesquisa em feixe, com os pesos `PESOS_RECONCILIACAO`); o
 * montante e o lado de cada linha saem da diferença entre os saldos, com o estado `ok`, `auto` ou
 * `rever`. No fim, R2: se o saldo final calculado for diferente do do extrato e aparecer várias vezes
 * no documento, sugere-se, com um aviso, sem mudar o saldo final. Não altera a entrada.
 */
export function reconciliarLeitura(
  entrada: EntradaReconciliacao,
  opcoes: OpcoesReconciliacao = { modo: 'banco' },
): LeituraReconciliada {
  const { movimentos: lidos } = entrada.linhas;
  const { pontosDeControlo, avisos, ...doExtrato } = saldosDoExtrato(entrada.linhas, opcoes);
  // O `doExtrato` só tem o saldo inicial e o final, cada um se existir.
  const { saldoInicial, saldoFinal } = doExtrato;
  const inicial = saldoInicial?.valor ?? cents(0);
  const pesos = opcoes.pesos ?? PESOS_RECONCILIACAO;
  const caminho = escolherCaminho(lidos, inicial, saldoFinal?.valor, pontosDeControlo, pesos);
  const movimentos = reconciliarMovimentos(lidos, inicial, caminho);
  const calculado = movimentos.at(-1)?.saldo ?? inicial;
  const sugestao = sugerirSaldoFinal(entrada.paginas, movimentos, calculado, saldoFinal, opcoes);
  return {
    movimentos,
    ...doExtrato,
    saldoFinalCalculado: calculado,
    ...(sugestao && { sugestaoSaldoFinal: sugestao }),
    avisos: [...avisos, ...avisosDaReconciliacao(saldoInicial, sugestao)],
    textoComPerdas: comPerdas(entrada),
    qualidade: qualidadeDe(movimentos, calculado, saldoFinal),
  };
}
