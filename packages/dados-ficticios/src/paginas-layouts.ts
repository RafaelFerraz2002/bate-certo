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
  /** Onde acabam os saldos: o saldo anterior, o transporte e o saldo final ficam por baixo. */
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
const lancamento = (m: MovimentoFicticio): string => formatarData(m.dataLancamento, false);
const dataValor = (m: MovimentoFicticio): string => formatarData(m.dataValor, false);
const descritivo = (m: MovimentoFicticio): string =>
  m.descritivo.slice(0, MAXIMO_DESCRITIVO).trimEnd();
const euro = (): string => 'EUR';

/**
 * ⚠️ O texto da coluna «Observações» (provisório: a coluna de texto do extrato que a inspirou não se
 * leu, #184). Sem algarismos, para não parecer um montante.
 */
export const OBSERVACOES: Readonly<Record<TipoMovimento, string>> = Object.freeze({
  'transferencia-recebida': 'Transferência',
  'transferencia-emitida': 'Transferência',
  comissao: 'Comissão',
  'imposto-selo': 'Imposto',
  'debito-direto': 'Cobrança',
  'pagamento-servicos': 'Serviços',
  deposito: 'Numerário',
  levantamento: 'Numerário',
});

/** As colunas das datas e do descritivo dos layouts do #63 (as datas curtas não têm ano). */
const datasEDescritivo = (curtas: boolean): readonly ColunaDoLayout[] => [
  esquerda('Data Mov.', 80, (m) => formatarData(m.dataLancamento, curtas)),
  esquerda('Data Valor', 260, (m) => formatarData(m.dataValor, curtas)),
  esquerda('Descritivo', 440, descritivo),
];

const debitoCreditoSaldo: readonly ColunaDoLayout[] = [
  direita('Débito', 1150, debito),
  direita('Crédito', 1350, credito),
  direita('Saldo', 1580, saldo),
];

/** Uma só coluna de montante, com o saldo à direita (os layouts do #63). */
const montanteESaldo = (celula: ColunaDoLayout['celula']): readonly ColunaDoLayout[] => [
  direita('Montante', 1250, celula),
  direita('Saldo', 1580, saldo),
];

const DESENHOS: Readonly<Record<LayoutExtrato, DesenhoDoLayout>> = Object.freeze({
  'debito-credito': {
    colunas: [...datasEDescritivo(false), ...debitoCreditoSaldo],
    saldoX: 1580,
    comBanco: true,
  },
  'datas-curtas': {
    colunas: [...datasEDescritivo(true), ...debitoCreditoSaldo],
    saldoX: 1580,
    comBanco: true,
  },
  'coluna-com-sinal': {
    colunas: [...datasEDescritivo(false), ...montanteESaldo(comSinal)],
    saldoX: 1580,
    comBanco: true,
  },
  'sufixo-dc': {
    colunas: [
      ...datasEDescritivo(false),
      ...montanteESaldo((m) => `${absoluto(m)} ${m.valor < 0 ? 'D' : 'C'}`),
    ],
    saldoX: 1580,
    comBanco: true,
  },
  'moeda-valor-saldo': {
    colunas: [
      esquerda('Data', 80, lancamento),
      esquerda('Data', 260, dataValor),
      esquerda('Descrição do movimento', 440, descritivo),
      esquerda('Moeda', 980, euro),
      direita('Valor', 1300, comSinal),
      direita('Saldo', 1580, saldo),
    ],
    saldoX: 1580,
    comBanco: false,
  },
  'valor-saldo-contabilistico': {
    colunas: [
      esquerda('Data Mov.', 80, lancamento),
      esquerda('Data Valor', 260, dataValor),
      esquerda('Descrição', 440, descritivo),
      direita('Valor', 1250, comSinal),
      direita('Saldo Contabilístico', 1580, saldo),
    ],
    saldoX: 1580,
    comBanco: false,
  },
  'montante-saldo-moeda': {
    colunas: [
      esquerda('Data', 80, lancamento),
      esquerda('Data Valor', 260, dataValor),
      esquerda('Descrição', 440, descritivo),
      direita('Montante', 1150, comSinal),
      direita('Saldo', 1400, saldo),
      esquerda('Moeda', 1450, euro),
    ],
    saldoX: 1400,
    comBanco: false,
  },
  'montante-saldo-texto': {
    colunas: [
      esquerda('Data', 80, lancamento),
      esquerda('Data Valor', 260, dataValor),
      esquerda('Descrição', 440, descritivo),
      direita('Montante', 1150, comSinal),
      direita('Saldo', 1350, saldo),
      esquerda('Observações', 1390, (m) => OBSERVACOES[m.tipo]),
    ],
    saldoX: 1350,
    comBanco: false,
  },
  'debito-credito-valor': {
    colunas: [
      esquerda('Data Mov.', 80, lancamento),
      esquerda('Descritivo', 260, descritivo),
      ...debitoCreditoSaldo.slice(0, 2),
      direita('Valor', 1580, saldo),
    ],
    saldoX: 1580,
    comBanco: false,
  },
});

export const desenhoDe = (layout: LayoutExtrato): DesenhoDoLayout => DESENHOS[layout];
