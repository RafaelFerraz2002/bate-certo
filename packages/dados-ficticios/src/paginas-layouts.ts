// As colunas de cada layout das páginas de extrato sintéticas: os do #63 e os do #184, com os títulos
// e a ordem das colunas dos extratos de seis bancos (decisão do dono, 2026-12-14, #173). Só os
// títulos e a ordem vêm dos bancos: sem logótipos, cores nem o nome do banco, e os nomes dos layouts
// dizem as colunas, não o banco. Os x são em píxeis da página do leitor (1656 de largura).

import type { MovimentoFicticio, TipoMovimento } from './extratos.ts';
import { formatarData, formatarMontante, MAXIMO_DESCRITIVO } from './paginas-formatar.ts';
import type { LayoutExtrato } from './paginas.ts';

/** Uma coluna da tabela: o título, onde fica e o que escreve em cada movimento (vazio: nada). */
export interface ColunaDoLayout {
  readonly titulo: string;
  /** Onde começa (à esquerda) ou acaba (à direita) o texto da coluna e o título. */
  readonly x: number;
  readonly alinhar: 'esquerda' | 'direita';
  readonly celula: (movimento: MovimentoFicticio) => string;
}

export interface DesenhoDoLayout {
  /** Da esquerda para a direita. */
  readonly colunas: readonly ColunaDoLayout[];
  /**
   * Onde acaba a coluna do saldo: o saldo anterior, o transporte e o saldo final ficam por baixo.
   * Tira-se das colunas.
   */
  readonly saldoX: number;
  /** A primeira linha de cada página: o banco (layouts do #63) ou um título sem o nome dele. */
  readonly comBanco: boolean;
}

/** A primeira linha das páginas dos layouts sem o nome do banco (#184). */
export const TITULO_SEM_BANCO = 'Extrato de conta';

const esquerda = (titulo: string, x: number, celula: ColunaDoLayout['celula']): ColunaDoLayout => ({
  titulo,
  x,
  alinhar: 'esquerda',
  celula,
});

const direita = (titulo: string, x: number, celula: ColunaDoLayout['celula']): ColunaDoLayout => ({
  titulo,
  x,
  alinhar: 'direita',
  celula,
});

const absoluto = (m: MovimentoFicticio): string => formatarMontante(Math.abs(m.valor));
const comSinal = (m: MovimentoFicticio): string => formatarMontante(m.valor);
const saldo = (m: MovimentoFicticio): string => formatarMontante(m.saldo);
const debito = (m: MovimentoFicticio): string => (m.valor < 0 ? absoluto(m) : '');
const credito = (m: MovimentoFicticio): string => (m.valor < 0 ? '' : absoluto(m));
const descritivo = (m: MovimentoFicticio): string =>
  m.descritivo.slice(0, MAXIMO_DESCRITIVO).trimEnd();
const euro = (): string => 'EUR';

/**
 * ⚠️ O texto da coluna «Observações» (provisório: a coluna de texto do extrato que a inspirou não se
 * leu, #184). Sem algarismos, para não parecer um montante.
 */
const OBSERVACOES: Readonly<Record<TipoMovimento, string>> = Object.freeze({
  'transferencia-recebida': 'Transferência',
  'transferencia-emitida': 'Transferência',
  comissao: 'Comissão',
  'imposto-selo': 'Imposto',
  'debito-direto': 'Cobrança',
  'pagamento-servicos': 'Serviços',
  deposito: 'Numerário',
  levantamento: 'Numerário',
});

/** As datas do movimento e a data-valor, nas colunas de sempre (as curtas não têm ano). */
const datas = (
  [tituloLancamento, tituloValor]: readonly [string, string],
  curtas = false,
): readonly ColunaDoLayout[] => [
  esquerda(tituloLancamento, 80, (m) => formatarData(m.dataLancamento, curtas)),
  esquerda(tituloValor, 260, (m) => formatarData(m.dataValor, curtas)),
];

const DATA_MOV_E_VALOR = ['Data Mov.', 'Data Valor'] as const;

const debitoCredito: readonly ColunaDoLayout[] = [
  direita('Débito', 1150, debito),
  direita('Crédito', 1350, credito),
];

/** O saldo na coluna mais à direita (x 1580), como nos layouts do #63. */
const saldoADireita = (titulo: string): ColunaDoLayout => direita(titulo, 1580, saldo);

/** Os layouts do #63: as duas datas, o descritivo, os montantes e o saldo. */
const do63 = (curtas: boolean, montantes: readonly ColunaDoLayout[]): readonly ColunaDoLayout[] => [
  ...datas(DATA_MOV_E_VALOR, curtas),
  esquerda('Descritivo', 440, descritivo),
  ...montantes,
  saldoADireita('Saldo'),
];

/** Um layout com estas colunas; o x dos saldos é o da coluna do saldo, que tem de existir. */
function desenho(colunas: readonly ColunaDoLayout[], comBanco: boolean): DesenhoDoLayout {
  const doSaldo = colunas.find((c) => c.celula === saldo);
  if (!doSaldo) throw new RangeError('Um layout precisa de uma coluna de saldo.');
  return { colunas, saldoX: doSaldo.x, comBanco };
}

const DESENHOS: Readonly<Record<LayoutExtrato, DesenhoDoLayout>> = Object.freeze({
  'debito-credito': desenho(do63(false, debitoCredito), true),
  'datas-curtas': desenho(do63(true, debitoCredito), true),
  'coluna-com-sinal': desenho(do63(false, [direita('Montante', 1250, comSinal)]), true),
  'sufixo-dc': desenho(
    do63(false, [direita('Montante', 1250, (m) => `${absoluto(m)} ${m.valor < 0 ? 'D' : 'C'}`)]),
    true,
  ),
  'moeda-valor-saldo': desenho(
    [
      ...datas(['Data', 'Data']),
      esquerda('Descrição do movimento', 440, descritivo),
      esquerda('Moeda', 980, euro),
      direita('Valor', 1300, comSinal),
      saldoADireita('Saldo'),
    ],
    false,
  ),
  'valor-saldo-contabilistico': desenho(
    [
      ...datas(DATA_MOV_E_VALOR),
      esquerda('Descrição', 440, descritivo),
      direita('Valor', 1250, comSinal),
      saldoADireita('Saldo Contabilístico'),
    ],
    false,
  ),
  'montante-saldo-moeda': desenho(
    [
      ...datas(['Data', 'Data Valor']),
      esquerda('Descrição', 440, descritivo),
      direita('Montante', 1150, comSinal),
      direita('Saldo', 1400, saldo),
      esquerda('Moeda', 1450, euro),
    ],
    false,
  ),
  'montante-saldo-texto': desenho(
    [
      ...datas(['Data', 'Data Valor']),
      esquerda('Descrição', 440, descritivo),
      direita('Montante', 1150, comSinal),
      direita('Saldo', 1350, saldo),
      esquerda('Observações', 1390, (m) => OBSERVACOES[m.tipo]),
    ],
    false,
  ),
  'debito-credito-valor': desenho(
    [
      esquerda('Data Mov.', 80, (m) => formatarData(m.dataLancamento, false)),
      esquerda('Descritivo', 260, descritivo),
      ...debitoCredito,
      saldoADireita('Valor'),
    ],
    false,
  ),
});

export const desenhoDe = (layout: LayoutExtrato): DesenhoDoLayout => DESENHOS[layout];
