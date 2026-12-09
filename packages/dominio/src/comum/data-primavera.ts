// Portado da app Gabinete 1.10.30: app/ccengine.js (pDate). Mudanças: devolve uma DataCivil
// validada (uma data impossível, como 30/02, dá erro em vez de passar para março); só os meses 13 a
// 15 passam a 31 de dezembro (um mês acima de 15 é impossível); o período fica também nas datas
// normais e nas da série do Excel (o mês); a série do Excel conta dias inteiros, sem Date.

import { criarDataCivil, somarDias, type DataCivil } from './data-civil.ts';

/**
 * Constantes provisórias ⚠️ das datas do Primavera, copiadas da app Gabinete 1.10.30
 * (app/ccengine.js, pDate). Ficam aqui, num só sítio, para se mudarem depois de validadas com o
 * gabinete.
 */
export const DATAS_PRIMAVERA = Object.freeze({
  /**
   * Um número só é lido como série do Excel (o número que o Excel guarda numa célula de data) se
   * for maior do que este (20000 é 03/10/1954)...
   */
  serieExcelAcimaDe: 20_000,
  /** ...e menor do que este (80000 é 11/01/2119). Fora disso, não é data. */
  serieExcelAbaixoDe: 80_000,
  /**
   * O dia 0 da série do Excel. O Excel conta 1900 como bissexto (erro antigo que manteve), por isso,
   * a partir de março de 1900, a série é a contagem de dias desde 30/12/1899.
   */
  serieExcelDiaZero: criarDataCivil(1899, 12, 30),
  /** Mês 00: o período de abertura do exercício (saldos iniciais). Passa a 1 de janeiro. */
  mesAbertura: 0,
  /** Meses 13 a 15: os períodos de apuramento e regularizações do fim do exercício. */
  primeiroMesApuramento: 13,
  /** Passam todos a 31 de dezembro, e o período guarda o mês original. */
  ultimoMesApuramento: 15,
});

/** Uma data lida do Primavera. */
export interface DataPrimavera {
  /** O dia a usar nas contas: 1 de janeiro na abertura, 31 de dezembro nos meses 13 a 15. */
  readonly data: DataCivil;
  /** O mês como veio escrito (0 na abertura, 13 a 15 no apuramento); na série do Excel, o mês. */
  readonly periodo: number;
}

const AAAA_MM_DD = /^(\d{4})-(\d{2})-(\d{2})$/;
const DD_MM_AAAA = /^(\d{2})[-/.](\d{2})[-/.](\d{4})$/;

function lerSerieExcel(serie: number): DataPrimavera | null {
  const { serieExcelAcimaDe, serieExcelAbaixoDe, serieExcelDiaZero } = DATAS_PRIMAVERA;
  if (!(serie > serieExcelAcimaDe && serie < serieExcelAbaixoDe)) return null;
  const data = somarDias(serieExcelDiaZero, Math.floor(serie));
  return Object.freeze({ data, periodo: data.mes });
}

/**
 * Os algarismos de uma parte da data. As expressões regulares só deixam passar algarismos (nunca
 * vazio), por isso `Number.parseInt` lê-os por inteiro.
 */
function algarismos(parte: string | undefined): number {
  return Number.parseInt(parte ?? '', 10);
}

/** O ano, o mês e o dia como vêm escritos, ou `null` se o texto não tem um formato conhecido. */
function partesDoTexto(texto: string): [ano: number, mes: number, dia: number] | null {
  const limpo = texto.trim();
  const iso = AAAA_MM_DD.exec(limpo);
  if (iso) return [algarismos(iso[1]), algarismos(iso[2]), algarismos(iso[3])];
  const portugues = DD_MM_AAAA.exec(limpo);
  if (portugues) {
    return [algarismos(portugues[3]), algarismos(portugues[2]), algarismos(portugues[1])];
  }
  return null;
}

function dataEfetiva(ano: number, mes: number, dia: number): DataCivil {
  const { mesAbertura, primeiroMesApuramento, ultimoMesApuramento } = DATAS_PRIMAVERA;
  if (mes === mesAbertura) return criarDataCivil(ano, 1, 1);
  if (mes >= primeiroMesApuramento && mes <= ultimoMesApuramento) {
    return criarDataCivil(ano, 12, 31);
  }
  return criarDataCivil(ano, mes, dia);
}

/**
 * Lê uma data como o Primavera a escreve: `AAAA-MM-DD`, `DD-MM-AAAA` (com `-`, `/` ou `.`) ou, num
 * número, a série do Excel. Os meses 00 e 13 a 15 são os períodos especiais do Primavera ⚠️.
 *
 * Devolve `null` se o valor não tiver um formato de data (por exemplo, o cabeçalho de uma coluna ou
 * uma célula vazia) e dá erro se o formato for de data mas a data não existir (por exemplo,
 * `2031-02-30`). Nos meses 00 e 13 a 15, como na app, o dia escrito não conta e não se verifica.
 */
export function lerDataPrimavera(valor: string | number): DataPrimavera | null {
  if (typeof valor === 'number') return lerSerieExcel(valor);
  // Uma célula de folha de cálculo pode chegar sem tipo (vazia, booleana): não é data, como na app.
  if (typeof valor !== 'string') return null;
  const partes = partesDoTexto(valor);
  if (partes === null) return null;
  const [ano, mes, dia] = partes;
  return Object.freeze({ data: dataEfetiva(ano, mes, dia), periodo: mes });
}
