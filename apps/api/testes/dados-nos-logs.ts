// O teste dos logs sem dados (ADR-004, secções 4 e 9; #50): procura nos logs de uma corrida os dados
// fictícios que os pedidos levaram, e qualquer coisa com a forma de um NIF ou de um IBAN. Os testes
// ponta a ponta que vierem depois usam-no da mesma maneira: correm os pedidos com um ficheiro de logs
// numa pasta temporária e, no fim, esperam uma lista vazia.

/** Os dados fictícios que os pedidos levaram. Os valores em cêntimos (`Cents`). */
export interface DadosDosPedidos {
  readonly nifs?: readonly string[];
  readonly ibans?: readonly string[];
  readonly valores?: readonly number[];
  /** Nomes, descritivos e outros textos. */
  readonly textos?: readonly string[];
}

/** Os campos que o pino põe em todas as linhas e que têm números: não são dados. */
const CAMPOS_TECNICOS = ['level', 'time', 'pid', 'hostname', 'responseTime'] as const;

/** Nove algarismos seguidos, sem mais algarismos à volta. */
const FORMA_DE_NIF = /(?<!\d)\d{9}(?!\d)/g;
/**
 * Duas letras, dois algarismos, pelo menos três grupos de quatro e o resto, juntos ou separados por
 * espaços ou mudanças de linha.
 */
const FORMA_DE_IBAN = /\b[A-Z]{2}\d{2}(?:\s*[A-Z0-9]{4}){3,}(?:\s*[A-Z0-9]{1,3})?/g;
/** O que pode separar os milhares de um valor escrito: espaço, ponto ou os espaços do Intl. */
const MILHARES = '[ .\\u00a0\\u202f]?';

/** `1234,56`: o valor absoluto em euros, sem milhares (como o MT940 o escreve). */
export function emEuros(cents: number): string {
  const absoluto = Math.abs(cents);
  return `${Math.trunc(absoluto / 100)},${String(absoluto % 100).padStart(2, '0')}`;
}

/** Um valor em cêntimos em todas as formas em que um texto o pode escrever. */
function formasDoValor(cents: number): RegExp {
  const [euros = '', centimos = ''] = emEuros(cents).split(',');
  const comSeparadores = [...euros].join(MILHARES);
  return new RegExp(`(?<!\\d)(?:${comSeparadores}[,.]${centimos}|${Math.abs(cents)})(?!\\d)`);
}

/** As linhas dos logs (JSON, uma por linha), já lidas. */
export function linhasDosLogs(logs: string): Record<string, unknown>[] {
  return logs
    .split('\n')
    .filter((linha) => linha.trim() !== '')
    .map((linha) => JSON.parse(linha) as Record<string, unknown>);
}

/** As linhas dos logs, sem os campos técnicos de cada linha. */
function semCamposTecnicos(logs: string): Record<string, unknown>[] {
  return linhasDosLogs(logs).map((entrada) => {
    for (const campo of CAMPOS_TECNICOS) delete entrada[campo];
    return entrada;
  });
}

/** Todos os textos de um valor lido do JSON, já sem os escapes (aspas, barras, mudanças de linha). */
function textosDe(valor: unknown): string[] {
  if (typeof valor === 'string') return [valor];
  if (typeof valor !== 'object' || valor === null) return [];
  return Object.values(valor).flatMap(textosDe);
}

/**
 * O que os logs têm e não deviam ter: cada dado dos pedidos que lá aparece e cada NIF ou IBAN que
 * lá esteja, venha de onde vier. Uma lista vazia é o que se espera.
 */
export function dadosNosLogs(logs: string, dados: DadosDosPedidos): string[] {
  const entradas = semCamposTecnicos(logs);
  const texto = entradas.map((entrada) => JSON.stringify(entrada)).join('\n');
  const descodificado = entradas.flatMap(textosDe).join('\n');
  const semEspacos = descodificado.replace(/\s/g, '');
  // Um texto vazio estaria em todo o lado: não conta.
  const naoVazios = (valores: readonly string[] = []) => valores.filter((v) => v.trim() !== '');
  const encontrados = [
    ...naoVazios(dados.nifs)
      .filter((nif) => texto.includes(nif))
      .map((nif) => `NIF ${nif}`),
    ...naoVazios(dados.ibans)
      .filter((iban) => semEspacos.includes(iban.replace(/\s/g, '')))
      .map((iban) => `IBAN ${iban}`),
    ...(dados.valores ?? [])
      .filter((valor) => formasDoValor(valor).test(texto))
      .map((valor) => `valor ${valor} cêntimos`),
    // Nos textos já descodificados: no JSON, as aspas, as barras e as mudanças de linha vêm escapadas.
    ...naoVazios(dados.textos)
      .filter((t) => descodificado.includes(t))
      .map((t) => `texto «${t}»`),
    ...[...texto.matchAll(FORMA_DE_NIF)].map(([nif]) => `forma de NIF ${nif}`),
    // Também nos textos descodificados: no JSON, uma mudança de linha a meio do IBAN vem escapada.
    ...[...texto.matchAll(FORMA_DE_IBAN), ...descodificado.matchAll(FORMA_DE_IBAN)].map(
      ([iban]) => `forma de IBAN ${iban.replace(/\s/g, '')}`,
    ),
  ];
  return [...new Set(encontrados)];
}
