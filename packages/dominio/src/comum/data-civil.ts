// Portado da app Gabinete 1.10.30: app/recengine.js (toT, fromT), app/ccengine.js (days, dkey) e
// app/template.html (prevDay, nextDay), repetidos noutros ficheiros. Mudanças: um só sítio para
// todas as datas; tipo readonly e validado (uma data impossível dá erro, em vez de passar para o mês
// seguinte); contas com números inteiros de dias, sem Date, sem fuso e sem aritmética sobre
// AAAAMMDD; nenhuma função lê a data de hoje (relógio injetável, ADR-005, secção 6).

/**
 * Um dia do calendário, sem hora nem fuso: o dia de um movimento, a data-valor, o fim do mês.
 * Constrói-se com `criarDataCivil`, que recusa as datas impossíveis.
 */
export interface DataCivil {
  readonly ano: number;
  /** De 1 (janeiro) a 12 (dezembro). */
  readonly mes: number;
  readonly dia: number;
}

const ANO_MINIMO = 1;
const ANO_MAXIMO = 9999;

function eBissexto(ano: number): boolean {
  return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
}

const MESES_DE_30_DIAS: ReadonlySet<number> = new Set([4, 6, 9, 11]);

function diasDoMes(ano: number, mes: number): number {
  if (mes === 2) return eBissexto(ano) ? 29 : 28;
  return MESES_DE_30_DIAS.has(mes) ? 30 : 31;
}

const doisAlgarismos = (n: number): string => String(n).padStart(2, '0');

const inteiroEntre = (n: number, minimo: number, maximo: number): boolean =>
  Number.isInteger(n) && n >= minimo && n <= maximo;

/** O que está errado na data, ou `undefined` se ela existe. */
function problemaDaData(ano: number, mes: number, dia: number): string | undefined {
  if (!inteiroEntre(ano, ANO_MINIMO, ANO_MAXIMO))
    return `o ano vai de ${ANO_MINIMO} a ${ANO_MAXIMO}`;
  if (!inteiroEntre(mes, 1, 12)) return 'o mês vai de 1 a 12';
  const ultimo = diasDoMes(ano, mes);
  if (Number.isInteger(dia) && dia > ultimo) return `o mês só tem ${ultimo} dias`;
  if (!inteiroEntre(dia, 1, ultimo)) return `o dia vai de 1 a ${ultimo}`;
  return undefined;
}

/**
 * A data como se escreve em Portugal, `DD/MM/AAAA`, com o ano sempre em quatro algarismos. Não
 * valida a data, para servir também nas mensagens de erro: aí, um ano negativo aparece como veio.
 */
export function formatarData({ ano, mes, dia }: DataCivil): string {
  const anoEscrito = ano < 0 ? String(ano) : String(ano).padStart(4, '0');
  return `${doisAlgarismos(dia)}/${doisAlgarismos(mes)}/${anoEscrito}`;
}

function validar(ano: number, mes: number, dia: number): void {
  const problema = problemaDaData(ano, mes, dia);
  if (problema !== undefined) {
    throw new Error(`Data impossível: ${formatarData({ ano, mes, dia })} (${problema}).`);
  }
}

/** Cria uma data civil congelada. Dá erro se a data não existir (por exemplo, 29/02 de 2027). */
export function criarDataCivil(ano: number, mes: number, dia: number): DataCivil {
  validar(ano, mes, dia);
  return Object.freeze({ ano, mes, dia });
}

// Contagem de dias desde 1970-01-01 e o inverso, só com inteiros (calendário gregoriano, algoritmo
// "days_from_civil" de Howard Hinnant). Os anos andam de março a fevereiro, para o dia 29 de
// fevereiro ficar no fim; cada "era" tem 400 anos, que são sempre 146 097 dias.
const DIAS_POR_ERA = 146_097;
const DIAS_ATE_1970 = 719_468;

function diaNumero({ ano, mes, dia }: DataCivil): number {
  validar(ano, mes, dia);
  const anoDesdeMarco = mes <= 2 ? ano - 1 : ano;
  const era = Math.floor(anoDesdeMarco / 400);
  const anoDaEra = anoDesdeMarco - era * 400;
  const diaDoAno = Math.floor((153 * (mes > 2 ? mes - 3 : mes + 9) + 2) / 5) + dia - 1;
  const diaDaEra =
    anoDaEra * 365 + Math.floor(anoDaEra / 4) - Math.floor(anoDaEra / 100) + diaDoAno;
  return era * DIAS_POR_ERA + diaDaEra - DIAS_ATE_1970;
}

function dataDoNumero(numero: number): DataCivil {
  const z = numero + DIAS_ATE_1970;
  const era = Math.floor(z / DIAS_POR_ERA);
  const diaDaEra = z - era * DIAS_POR_ERA;
  const anoDaEra = Math.floor(
    (diaDaEra -
      Math.floor(diaDaEra / 1460) +
      Math.floor(diaDaEra / 36_524) -
      Math.floor(diaDaEra / 146_096)) /
      365,
  );
  const diaDoAno =
    diaDaEra - (365 * anoDaEra + Math.floor(anoDaEra / 4) - Math.floor(anoDaEra / 100));
  const mesDesdeMarco = Math.floor((5 * diaDoAno + 2) / 153);
  const dia = diaDoAno - Math.floor((153 * mesDesdeMarco + 2) / 5) + 1;
  const mes = mesDesdeMarco < 10 ? mesDesdeMarco + 3 : mesDesdeMarco - 9;
  const ano = anoDaEra + era * 400 + (mes <= 2 ? 1 : 0);
  return criarDataCivil(ano, mes, dia);
}

/**
 * Compara duas datas: negativo se `a` vem antes de `b`, zero se são o mesmo dia, positivo se vem
 * depois. Serve para `Array.prototype.sort`. Para ser rápida a ordenar, não valida as datas: conta
 * que foram criadas com `criarDataCivil`.
 */
export function compararDatas(a: DataCivil, b: DataCivil): number {
  return a.ano - b.ano || a.mes - b.mes || a.dia - b.dia;
}

/** Os dias de `de` até `ate`: positivo se `ate` vem depois, negativo se vem antes. */
export function diasEntre(de: DataCivil, ate: DataCivil): number {
  return diaNumero(ate) - diaNumero(de);
}

/** A data `dias` dias depois de `data` (ou antes, se `dias` for negativo). */
export function somarDias(data: DataCivil, dias: number): DataCivil {
  if (!Number.isInteger(dias)) {
    throw new Error(`O número de dias tem de ser um inteiro (veio ${dias}).`);
  }
  return dataDoNumero(diaNumero(data) + dias);
}

export function diaAnterior(data: DataCivil): DataCivil {
  return somarDias(data, -1);
}

export function diaSeguinte(data: DataCivil): DataCivil {
  return somarDias(data, 1);
}

/** O último dia do mês de `data`. */
export function fimDoMes({ ano, mes, dia }: DataCivil): DataCivil {
  validar(ano, mes, dia);
  return Object.freeze({ ano, mes, dia: diasDoMes(ano, mes) });
}
