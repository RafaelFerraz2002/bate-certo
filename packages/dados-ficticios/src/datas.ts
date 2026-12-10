// Datas do gerador: objetos simples `{ ano, mes, dia }`, com a mesma forma da `DataCivil` do domínio,
// sem a importar (o gerador não importa o domínio, para não haver ciclos: #63). Cada pacote converte-as
// para os seus tipos num helper de teste.

/** Um dia do calendário, sem hora nem fuso. */
export interface DataFicticia {
  readonly ano: number;
  readonly mes: number;
  readonly dia: number;
}

const DIAS_POR_MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
const MS_POR_DIA = 86_400_000;

function bissexto(ano: number): boolean {
  return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
}

export function diasNoMes(ano: number, mes: number): number {
  if (mes === 2 && bissexto(ano)) return 29;
  const dias = DIAS_POR_MES[mes - 1];
  if (dias === undefined) throw new RangeError(`Mês inválido: ${mes}.`);
  return dias;
}

/** Cria uma data, recusando dias que não existem. */
export function data(ano: number, mes: number, dia: number): DataFicticia {
  // Só anos de 4 algarismos: o Date.UTC das contas passa os anos 0 a 99 para 1900 a 1999.
  if (!Number.isInteger(ano) || ano < 1000 || ano > 9999) {
    throw new RangeError(`O ano tem de ter 4 algarismos: ${ano}-${mes}-${dia}.`);
  }
  if (!Number.isInteger(mes) || mes < 1 || mes > 12) {
    throw new RangeError(`Data inválida: ${ano}-${mes}-${dia}.`);
  }
  if (!Number.isInteger(dia) || dia < 1 || dia > diasNoMes(ano, mes)) {
    throw new RangeError(`Data inválida: ${ano}-${mes}-${dia}.`);
  }
  return Object.freeze({ ano, mes, dia });
}

/** Os dias desde 1970-01-01, em UTC (só para contas; nunca lê o relógio). */
function diaJuliano({ ano, mes, dia }: DataFicticia): number {
  return Date.UTC(ano, mes - 1, dia) / MS_POR_DIA;
}

function deDiaJuliano(dias: number): DataFicticia {
  const d = new Date(dias * MS_POR_DIA);
  return data(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function somarDias(inicio: DataFicticia, dias: number): DataFicticia {
  return deDiaJuliano(diaJuliano(inicio) + dias);
}

/** Quantos dias vão de `de` até `ate` (negativo se `ate` vier antes). */
export function diasEntre(de: DataFicticia, ate: DataFicticia): number {
  return diaJuliano(ate) - diaJuliano(de);
}

/** Negativo se `a` vem antes de `b`, positivo se vem depois, 0 se é o mesmo dia. */
export function compararDatas(a: DataFicticia, b: DataFicticia): number {
  return a.ano - b.ano || a.mes - b.mes || a.dia - b.dia;
}
