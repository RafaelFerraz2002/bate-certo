// Páginas de extrato sintéticas (#63): o que um leitor de PDF ou de OCR devolve de um extrato,
// palavra a palavra, com a caixa de cada palavra e a confiança, em vários layouts de banco.

import type { Aleatorio } from './aleatorio.ts';
import type { ExtratoFicticio, MovimentoFicticio } from './extratos.ts';
import {
  ALTURA_PAGINA,
  MARGEM,
  PASSO_LINHA,
  direita,
  esquerda,
  formatarData,
  formatarMontante,
  palavrasDoBloco,
  type Bloco,
} from './paginas-formatar.ts';
import {
  desenhoDe,
  TITULO_SEM_BANCO,
  type ColunaDoLayout,
  type DesenhoDoLayout,
} from './paginas-layouts.ts';

/** A largura das páginas, em píxeis (a do leitor da app Gabinete). */
export const LARGURA_PAGINA = 1656;

/** O retângulo de uma palavra na página: canto superior esquerdo (x0, y0) e inferior direito. */
export interface Caixa {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface PalavraFicticia {
  readonly texto: string;
  readonly caixa: Caixa;
  /** A confiança do OCR nesta palavra, de 0 a 1 (1 num PDF com texto). */
  readonly confianca: number;
}

export interface PaginaFicticia {
  /** A contar do 1. */
  readonly numero: number;
  readonly largura: number;
  readonly altura: number;
  /** Pela ordem de leitura: de cima para baixo e, na mesma linha, da esquerda para a direita. */
  readonly palavras: readonly PalavraFicticia[];
}

/**
 * Os do #63, com o nome do banco no topo de cada página:
 * - `debito-credito`: Data Mov., Data Valor, Descritivo, Débito, Crédito, Saldo;
 * - `coluna-com-sinal`: uma só coluna de montante, com o sinal (−) nas saídas;
 * - `sufixo-dc`: uma só coluna, com o montante seguido de D ou C;
 * - `datas-curtas`: débito e crédito separados, com as datas dos movimentos sem ano (DD-MM).
 *
 * Os do #184, com os títulos e a ordem das colunas dos extratos de cinco bancos, sem o nome do
 * banco (⚠️ provisórios; os montantes de uma só coluna levam o sinal − nas saídas):
 * - `moeda-valor-saldo`: Data, Data, Descrição do movimento, Moeda, Valor, Saldo;
 * - `valor-saldo-contabilistico`: Data Mov., Data Valor, Descrição, Valor, Saldo Contabilístico;
 * - `montante-saldo-moeda`: Data, Data Valor, Descrição, Montante, Saldo, Moeda;
 * - `montante-saldo-texto`: Data, Data Valor, Descrição, Montante, Saldo, Observações (⚠️ o título
 *   e o texto da última coluna são provisórios);
 * - `debito-credito-valor`: Data Mov., Descritivo, Débito, Crédito, Valor (que é o saldo; ⚠️ o
 *   título pode estar incompleto).
 */
export const LAYOUTS_EXTRATO = Object.freeze([
  'debito-credito',
  'coluna-com-sinal',
  'sufixo-dc',
  'datas-curtas',
  'moeda-valor-saldo',
  'valor-saldo-contabilistico',
  'montante-saldo-moeda',
  'montante-saldo-texto',
  'debito-credito-valor',
] as const);
export type LayoutExtrato = (typeof LAYOUTS_EXTRATO)[number];

/**
 * O maior montante, em valor absoluto, que cabe nas colunas da página: 99.999.999,99 €. Com mais
 * algarismos, o saldo tocava na coluna do crédito e o débito no descritivo.
 */
export const MAXIMO_MONTANTE_NA_PAGINA = 9_999_999_999;

/** O máximo de movimentos que cabe numa página (a altura é fixa). */
export const MAXIMO_MOVIMENTOS_POR_PAGINA = 45;

export interface OpcoesPaginas {
  readonly layout: LayoutExtrato;
  /** Quantos movimentos cabem numa página; com mais, há várias páginas, com transporte de saldo. */
  readonly movimentosPorPagina?: number;
}

const PRIMEIRA_LINHA = 100;

/** Os blocos de um movimento: o texto de cada coluna, sem as células vazias. */
const blocoDe = ({ x, alinhar }: ColunaDoLayout, texto: string): Bloco => ({ texto, x, alinhar });

const blocosDoMovimento = (desenho: DesenhoDoLayout, movimento: MovimentoFicticio): Bloco[] =>
  desenho.colunas.flatMap((coluna) => {
    const texto = coluna.celula(movimento);
    return texto === '' ? [] : [blocoDe(coluna, texto)];
  });

const blocosDosTitulos = (desenho: DesenhoDoLayout): Bloco[] =>
  desenho.colunas.map((coluna) => blocoDe(coluna, coluna.titulo));

const comSaldo = (desenho: DesenhoDoLayout, rotulo: string, saldo: number): readonly Bloco[] => [
  esquerda(rotulo, MARGEM),
  direita(formatarMontante(saldo), desenho.saldoX),
];

/**
 * As linhas de cima da página: o banco (ou, nos layouts do #184, um título sem ele) e, na primeira, o
 * IBAN, o período e o saldo anterior.
 */
function linhasDoCabecalho(
  extrato: ExtratoFicticio,
  primeira: boolean,
  saldoEntrada: number,
  desenho: DesenhoDoLayout,
): readonly (readonly Bloco[])[] {
  const banco = [esquerda(desenho.comBanco ? extrato.conta.banco.nome : TITULO_SEM_BANCO, MARGEM)];
  const titulos = blocosDosTitulos(desenho);
  if (!primeira) return [banco, comSaldo(desenho, 'TRANSPORTE', saldoEntrada), titulos];
  const periodo = `Período ${formatarData(extrato.inicio, false)} a ${formatarData(extrato.fim, false)}`;
  return [
    banco,
    [esquerda(`IBAN ${extrato.conta.iban}`, MARGEM)],
    [esquerda(periodo, MARGEM)],
    comSaldo(desenho, 'SALDO ANTERIOR', saldoEntrada),
    titulos,
  ];
}

interface Troco {
  readonly movimentos: readonly MovimentoFicticio[];
  readonly saldoEntrada: number;
}

/** Parte os movimentos por páginas; cada troço sabe o saldo com que a página começa. */
function dividir(extrato: ExtratoFicticio, porPagina: number): readonly Troco[] {
  const trocos: Troco[] = [];
  let saldoEntrada: number = extrato.saldoInicial;
  const total = Math.max(extrato.movimentos.length, 1);
  for (let i = 0; i < total; i += porPagina) {
    const movimentos = extrato.movimentos.slice(i, i + porPagina);
    trocos.push({ movimentos, saldoEntrada });
    saldoEntrada = movimentos.at(-1)?.saldo ?? saldoEntrada;
  }
  return trocos;
}

function paginaDoTroco(
  aleatorio: Aleatorio,
  extrato: ExtratoFicticio,
  opcoes: OpcoesPaginas,
  troco: Troco,
  indice: number,
  ultima: boolean,
): PaginaFicticia {
  const desenho = desenhoDe(opcoes.layout);
  const saldoSaida: number = troco.movimentos.at(-1)?.saldo ?? troco.saldoEntrada;
  const linhas = [
    ...linhasDoCabecalho(extrato, indice === 0, troco.saldoEntrada, desenho),
    ...troco.movimentos.map((m) => blocosDoMovimento(desenho, m)),
    ultima
      ? comSaldo(desenho, 'SALDO FINAL', extrato.saldoFinal)
      : comSaldo(desenho, 'A TRANSPORTAR', saldoSaida),
  ];
  const confianca = (): number => aleatorio.inteiro(900, 1000) / 1000;
  const palavras = linhas.flatMap((blocos, i) => {
    // O espaço extra antes do saldo anterior e dos títulos separa o cabeçalho da tabela.
    const y = PRIMEIRA_LINHA + i * PASSO_LINHA + (i >= 3 && indice === 0 ? 20 : 0);
    return blocos
      .flatMap((bloco) => palavrasDoBloco(bloco, y, confianca))
      .toSorted((a, b) => a.caixa.x0 - b.caixa.x0);
  });
  return Object.freeze({
    numero: indice + 1,
    largura: LARGURA_PAGINA,
    altura: ALTURA_PAGINA,
    palavras: Object.freeze(palavras),
  });
}

/** Recusa um saldo ou um movimento que não cabe nas colunas (as caixas sobrepunham-se). */
function validarMontantes(extrato: ExtratoFicticio): void {
  const montantes = [
    extrato.saldoInicial,
    extrato.saldoFinal,
    ...extrato.movimentos.flatMap((m) => [m.valor, m.saldo]),
  ];
  const grande = montantes.find((valor) => Math.abs(valor) > MAXIMO_MONTANTE_NA_PAGINA);
  if (grande !== undefined) {
    throw new RangeError(
      `O montante ${formatarMontante(grande)} não cabe nas colunas da página (máximo: ${formatarMontante(MAXIMO_MONTANTE_NA_PAGINA)}).`,
    );
  }
}

export function paginasDoExtrato(
  aleatorio: Aleatorio,
  extrato: ExtratoFicticio,
  opcoes: OpcoesPaginas,
): readonly PaginaFicticia[] {
  const pedido = opcoes.movimentosPorPagina ?? MAXIMO_MOVIMENTOS_POR_PAGINA;
  if (!Number.isInteger(pedido) || pedido < 1) {
    throw new RangeError(
      `movimentosPorPagina tem de ser um inteiro a partir de 1 (recebido: ${pedido}).`,
    );
  }
  validarMontantes(extrato);
  const porPagina = Math.min(pedido, MAXIMO_MOVIMENTOS_POR_PAGINA);
  const trocos = dividir(extrato, porPagina);
  const confiancas = aleatorio.derivar('paginas');
  return Object.freeze(
    trocos.map((troco, i) =>
      paginaDoTroco(confiancas, extrato, opcoes, troco, i, i === trocos.length - 1),
    ),
  );
}
