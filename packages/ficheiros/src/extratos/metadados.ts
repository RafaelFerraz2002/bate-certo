// Portado da app Gabinete 1.10.30: app/parser.js (meta, BANKS, BANK_WORDS, fullDate). Mudanças: a
// validação do IBAN é a de `comum` (`validarIban`); as tabelas dos bancos e as expressões são
// constantes com nome, tipadas e congeladas, num só sítio; as datas do período são datas civis
// (`DataCivil`), por isso uma data que não existe no calendário fica de fora, e o fim da forma
// «anterior/atual» conta-se com `diaAnterior`, sem `Date` (e fica de fora se o atual for 01/01/0001);
// o separador do n.º de conta tem as duas formas à parte (sem retrocesso quadrático); devolve um
// resultado novo, sem campos vazios, em vez de escrever em `res.meta`. Desvios (erros da app,
// decisão do dono, 2026-12-11, #141): o rótulo curto «DE» do período só conta no início de uma
// palavra; o n.º do extrato não se tira de uma data AAAA/MM/DD; o rótulo «CONTA» só conta como
// palavra inteira; um período ao contrário (o início depois do fim) não se aceita e dá um aviso.
//
// Os metadados do cabeçalho de um extrato (#77): o IBAN (e se o controlo está certo), o banco, o BIC,
// o n.º de conta, o período e o n.º do extrato. Sem o IBAN não se sabe a que conta pertence o extrato.

import {
  compararDatas,
  diaAnterior,
  formatarData,
  normalizarTexto,
  validarIban,
  type DataCivil,
  type MetadadosExtrato,
} from '@bate-certo/dominio';

import { dataCivilSeExistir, lerDataExtrato, type PeriodoDoCabecalho } from './datas.ts';

/**
 * ⚠️ Provisório (a tabela `BANKS` da app Gabinete 1.10.30): o banco pelos 4 algarismos do código no
 * IBAN, a seguir ao PT50. São dados públicos dos bancos.
 */
export const BANCOS_POR_CODIGO: Readonly<Record<string, string>> = Object.freeze({
  '0033': 'Millennium BCP',
  '0035': 'Caixa Geral de Depósitos',
  '0010': 'Banco BPI',
  '0018': 'Santander',
  '0036': 'Banco Montepio',
  '0045': 'Crédito Agrícola',
  '0170': 'ABANCA',
  '0007': 'Novo Banco',
  '0269': 'Bankinter',
  '0079': 'EuroBic',
  '0023': 'ActivoBank',
  '0193': 'Banco CTT',
  '0019': 'BBVA',
  '0061': 'Banco BiG',
  '0065': 'Best',
  '0038': 'Banif',
  '0043': 'Deutsche Bank',
  '0032': 'Barclays',
  '5180': 'Caixa Leiria',
});

/** As palavras de um banco no texto normalizado (sem acentos, em maiúsculas) e o nome do banco. */
export interface PalavrasDoBanco {
  readonly palavras: RegExp;
  readonly banco: string;
}

/**
 * ⚠️ Provisório (a tabela `BANK_WORDS` da app Gabinete 1.10.30): o banco pelas palavras do texto,
 * quando o IBAN não o diz. Procura-se por esta ordem, e fica o primeiro que aparecer no texto.
 */
export const BANCOS_POR_PALAVRAS: readonly PalavrasDoBanco[] = Object.freeze(
  (
    [
      [/MILLENNIUM/, 'Millennium BCP'],
      [/CAIXA GERAL|CAIXADIRECTA|\bCGD\b/, 'Caixa Geral de Depósitos'],
      [/\bBPI\b/, 'Banco BPI'],
      [/SANTANDER/, 'Santander'],
      [/MONTEPIO/, 'Banco Montepio'],
      [/CREDITO AGRICOLA|CCAM/, 'Crédito Agrícola'],
      [/ABANCA/, 'ABANCA'],
      [/NOVO BANCO|NOVOBANCO/, 'Novo Banco'],
      [/BANKINTER/, 'Bankinter'],
      [/EUROBIC/, 'EuroBic'],
      [/ACTIVOBANK/, 'ActivoBank'],
      [/BANCO CTT/, 'Banco CTT'],
    ] as const
  ).map(([palavras, banco]) => Object.freeze({ palavras, banco })),
);

/** O separador das partes de uma data: `-`, `/` ou `.`, como no `meta` da app. */
const SEPARADOR_DATA = '[-/.]';
/** Uma data completa DD-MM-AAAA, como no `meta` da app. */
const DATA_DIA_PRIMEIRO = String.raw`\d{1,2}${SEPARADOR_DATA}\d{1,2}${SEPARADOR_DATA}\d{4}`;
/** Uma data completa, AAAA-MM-DD ou DD-MM-AAAA, como no `meta` da app (um grupo). */
const DATA = String.raw`(\d{4}${SEPARADOR_DATA}\d{1,2}${SEPARADOR_DATA}\d{1,2}|${DATA_DIA_PRIMEIRO})`;
/** O número não continua numa data: a seguir, não há um separador da data e um algarismo (#141). */
const SEM_CONTINUAR_NUMA_DATA = String.raw`(?!${SEPARADOR_DATA}\d)`;

/** «DATA (DO) EXTRATO ANTERIOR» ou «… ATUAL» e a data, DD-MM-AAAA, até 20 caracteres depois. */
const dataDoExtrato = (qual: 'ANTERIOR' | 'ATUAL'): RegExp =>
  new RegExp(String.raw`DATA\s+(?:DO\s+)?EXTRATO\s+${qual}\D{0,20}(${DATA_DIA_PRIMEIRO})`);

/**
 * ⚠️ Provisório (as expressões do `meta` da app Gabinete 1.10.30): como se leem os metadados no
 * texto normalizado (sem acentos, em maiúsculas).
 */
export const METADADOS_EXTRATO = Object.freeze({
  /**
   * Um IBAN português, com o rótulo «IBAN» opcional até 30 caracteres antes (sem letras nem
   * algarismos pelo meio). Aceita os erros do OCR em «PT50» (`P7S0`, `PI5O`…) e espaços ou pontos
   * entre os 21 algarismos. Só lê IBAN portugueses.
   */
  iban: /(IBAN[^A-Z0-9]{0,30})?\bP[T7I][S5][O0]\s*((?:\d[\s.]*){21})/,
  /** O prefixo com que o IBAN lido se escreve: todos os IBAN portugueses começam por PT50. */
  prefixoIban: 'PT50',
  /** Um IBAN válido sem rótulo só ganha se começar nesta fração inicial do texto. */
  fracaoDoInicio: 0.3,
  /** O rótulo do BIC: «BIC», «BIC/SWIFT», «SWIFT» ou «SWIFT/BIC». */
  rotuloDoBic: /\bBIC(?:\/SWIFT)?|SWIFT(?:\/BIC)?/,
  /** Quantos caracteres, a contar do início do rótulo, se procura o código do BIC. */
  janelaDoBic: 60,
  /** Um BIC português (com PT nas posições 5 e 6), depois de `:`, de um espaço ou de `|`. */
  bic: /[:\s|]\s*([A-Z]{4}PT[A-Z0-9]{2,5})\b/,
  /**
   * «CONTA», «CONTA N.º», «CONTA EXTRACTO» ou «CONTA NEGOCIO N.º», um «:» e/ou espaços, e o número
   * (só os algarismos). O separador lê o mesmo que o `\s*[:\s]\s*` da app, mas com as duas formas
   * à parte, para muitos espaços seguidos sem número não darem um retrocesso quadrático. «CONTA» só
   * conta como palavra inteira (na app, também dentro de «DESCONTA» ou «CONTAS»; #141).
   */
  numeroConta:
    /\bCONTA\b(?:\s+(?:N[.ºO°]*|EXTRACTO|NEGOCIO\s+N[.ºO°]*))?(?:\s*:\s*|\s+)(\d[\d.-]{5,})/,
  /**
   * «PERIODO», «EXTRATO DE» ou «DE», e duas datas completas na mesma linha. O «DE» só conta no
   * início de uma palavra (na app, também no meio, como em «UNIDADE»; #141).
   */
  periodo: new RegExp(
    String.raw`(?:PERIODO|EXTRA[C]?TO\s+DE|\bDE)[^\d\n]{0,40}${DATA}[^\d\n]{1,12}${DATA}`,
  ),
  /**
   * A outra forma do período, só se faltar a primeira e com as duas datas: início = a data do
   * extrato anterior; fim = a data do extrato atual menos 1 dia.
   */
  dataDoExtratoAnterior: dataDoExtrato('ANTERIOR'),
  dataDoExtratoAtual: dataDoExtrato('ATUAL'),
  /**
   * O n.º do extrato: «EXTRATO» ou «NR EXT» e `n/AAAA` ou `AAAA/n`; senão, «EXTRATO N.º n». O número
   * não conta se continuar numa data (`-`, `/` ou `.` e um algarismo), como «2026/03» ou «2026» em
   * «2026/03/01» (na app, contava; #141). O `(?=(…))\1` lê o `n/AAAA` ou `AAAA/n` de uma vez, como a
   * app (o maior possível), sem voltar atrás para um mais curto que escapasse à data («2026/0»).
   */
  numeroExtrato: Object.freeze([
    new RegExp(
      String.raw`(?:EXTRA[C]?TO|NR\.?\s*EXT\.?)[^\n\d]{0,14}(?=(\d{1,4}\s*\/\s*\d{4}|\d{4}\s*\/\s*\d{1,4}))\1${SEM_CONTINUAR_NUMA_DATA}`,
    ),
    new RegExp(String.raw`EXTRA[C]?TO\s+N[.ºO°]*\s*:?\s*(\d{1,5})\b${SEM_CONTINUAR_NUMA_DATA}`),
  ]),
  /** O aviso de um período ao contrário (o início depois do fim), que não se usa (#141). */
  avisoPeriodoAoContrario: (inicio: DataCivil, fim: DataCivil): string =>
    `Período do cabeçalho ao contrário (de ${formatarData(inicio)} a ${formatarData(fim)}): o início é depois do fim, por isso não se usou.`,
});

/**
 * O que o cabeçalho do extrato diz: os metadados, o período (cada ponta só se se leu) e os avisos
 * da leitura, em português.
 */
export interface MetadadosLidos {
  readonly metadados: MetadadosExtrato;
  readonly periodo: PeriodoDoCabecalho;
  readonly avisos: readonly string[];
}

interface CandidatoIban {
  readonly iban: string;
  readonly rotulado: boolean;
  readonly valido: boolean;
  readonly posicao: number;
}

/**
 * ⚠️ O IBAN do extrato, pela ordem da app: o que vem a seguir a «IBAN» e é válido; um válido no
 * primeiro terço do texto; o que vem a seguir a «IBAN»; o primeiro.
 */
function escolherIban(texto: string): CandidatoIban | undefined {
  const candidatos = [...texto.matchAll(new RegExp(METADADOS_EXTRATO.iban, 'g'))].map(
    (m): CandidatoIban => {
      const iban = `${METADADOS_EXTRATO.prefixoIban}${(m[2] ?? '').replace(/[\s.]/g, '')}`;
      return { iban, rotulado: m[1] !== undefined, valido: validarIban(iban), posicao: m.index };
    },
  );
  const inicio = texto.length * METADADOS_EXTRATO.fracaoDoInicio;
  return (
    candidatos.find((c) => c.rotulado && c.valido) ??
    candidatos.find((c) => c.valido && c.posicao < inicio) ??
    candidatos.find((c) => c.rotulado) ??
    candidatos[0]
  );
}

/** ⚠️ O banco pelo código no IBAN; senão, pelas palavras do texto. */
function lerBanco(texto: string, iban: string | undefined): string | undefined {
  const codigo = iban?.slice(4, 8);
  const peloCodigo = codigo === undefined ? undefined : BANCOS_POR_CODIGO[codigo];
  return peloCodigo ?? BANCOS_POR_PALAVRAS.find(({ palavras }) => palavras.test(texto))?.banco;
}

/** ⚠️ O BIC, procurado só a seguir ao primeiro rótulo. */
function lerBic(texto: string): string | undefined {
  const rotulo = METADADOS_EXTRATO.rotuloDoBic.exec(texto);
  if (!rotulo) return undefined;
  const janela = texto.slice(rotulo.index, rotulo.index + METADADOS_EXTRATO.janelaDoBic);
  return METADADOS_EXTRATO.bic.exec(janela)?.[1];
}

/** Uma data completa lida de um texto já recortado, se existir no calendário. */
function dataCompleta(texto: string | undefined): DataCivil | undefined {
  const lida = lerDataExtrato(texto ?? '');
  if (lida?.tipo !== 'completa') return undefined;
  return dataCivilSeExistir(lida.ano, lida.mes, lida.dia) ?? undefined;
}

/** O dia antes de `data`; o 01/01/0001 é a primeira data civil, e não tem dia antes. */
function diaAnteriorSeExistir(data: DataCivil): DataCivil | undefined {
  const primeiroDia = data.ano === 1 && data.mes === 1 && data.dia === 1;
  return primeiroDia ? undefined : diaAnterior(data);
}

type PeriodoLido = Pick<MetadadosLidos, 'periodo' | 'avisos'>;

/**
 * O período com as pontas que se leram. Ao contrário (o início depois do fim), não se usa e dá um
 * aviso (#141); com uma ponta só, não há o que conferir.
 */
function comPontas(inicio?: DataCivil, fim?: DataCivil): PeriodoLido {
  if (inicio && fim && compararDatas(inicio, fim) > 0) {
    return { periodo: {}, avisos: [METADADOS_EXTRATO.avisoPeriodoAoContrario(inicio, fim)] };
  }
  return { periodo: { ...(inicio && { inicio }), ...(fim && { fim }) }, avisos: [] };
}

/**
 * ⚠️ O período: a primeira forma; senão, «data do extrato anterior/atual» (fim = atual − 1 dia, por
 * isso as duas na mesma data dão um período ao contrário).
 */
function lerPeriodo(texto: string): PeriodoLido {
  const periodo = METADADOS_EXTRATO.periodo.exec(texto);
  if (periodo) return comPontas(dataCompleta(periodo[1]), dataCompleta(periodo[2]));
  const anterior = METADADOS_EXTRATO.dataDoExtratoAnterior.exec(texto);
  const atual = METADADOS_EXTRATO.dataDoExtratoAtual.exec(texto);
  if (!anterior || !atual) return comPontas();
  const fimMaisUm = dataCompleta(atual[1]);
  return comPontas(dataCompleta(anterior[1]), fimMaisUm && diaAnteriorSeExistir(fimMaisUm));
}

/** ⚠️ O n.º do extrato, sem espaços. */
function lerNumeroExtrato(texto: string): string | undefined {
  for (const expressao of METADADOS_EXTRATO.numeroExtrato) {
    const numero = expressao.exec(texto)?.[1];
    if (numero !== undefined) return numero.replace(/\s/g, '');
  }
  return undefined;
}

/**
 * ⚠️ Lê os metadados do cabeçalho de um extrato a partir do seu texto (as linhas de todas as páginas,
 * separadas por `\n`), pelas regras da app Gabinete: o IBAN português (com os erros do OCR em «PT50»
 * e se o controlo está certo), o banco, o BIC, o n.º de conta, o período e o n.º do extrato. O que não
 * se leu fica de fora. Um período ao contrário fica de fora, com um aviso.
 */
export function lerMetadadosExtrato(texto: string): MetadadosLidos {
  const normalizado = normalizarTexto(texto);
  const iban = escolherIban(normalizado);
  const banco = lerBanco(normalizado, iban?.iban);
  const bic = lerBic(normalizado);
  const conta = METADADOS_EXTRATO.numeroConta.exec(normalizado)?.[1];
  const numeroExtrato = lerNumeroExtrato(normalizado);
  const { periodo, avisos } = lerPeriodo(normalizado);
  return {
    metadados: {
      ...(iban && { iban: iban.iban, ibanValido: iban.valido }),
      ...(banco !== undefined && { banco }),
      ...(bic !== undefined && { bic }),
      ...(conta !== undefined && { numeroConta: conta.replace(/\D/g, '') }),
      ...(numeroExtrato !== undefined && { numeroExtrato }),
    },
    periodo,
    avisos,
  };
}
