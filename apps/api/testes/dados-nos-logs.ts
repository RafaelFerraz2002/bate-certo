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
/** Duas letras, dois algarismos, pelo menos três grupos de quatro e o resto, com ou sem espaços. */
const FORMA_DE_IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,}(?: ?[A-Z0-9]{1,3})?/g;
/** O que pode separar os milhares de um valor escrito: espaço, ponto ou os espaços do Intl. */
const MILHARES = '[ .\\u00a0\\u202f]?';

/** Um valor em cêntimos em todas as formas em que um texto o pode escrever. */
function formasDoValor(cents: number): RegExp {
  const absoluto = Math.abs(cents);
  const euros = String(Math.trunc(absoluto / 100));
  const centimos = String(absoluto % 100).padStart(2, '0');
  const comSeparadores = [...euros].join(MILHARES);
  return new RegExp(`(?<!\\d)(?:${comSeparadores}[,.]${centimos}|${absoluto})(?!\\d)`);
}

/** As linhas JSON dos logs, sem os campos técnicos de cada linha. */
function semCamposTecnicos(logs: string): string {
  return logs
    .split('\n')
    .filter((linha) => linha.trim() !== '')
    .map((linha) => {
      const entrada = JSON.parse(linha) as Record<string, unknown>;
      for (const campo of CAMPOS_TECNICOS) delete entrada[campo];
      return JSON.stringify(entrada);
    })
    .join('\n');
}

/**
 * O que os logs têm e não deviam ter: cada dado dos pedidos que lá aparece e cada NIF ou IBAN que
 * lá esteja, venha de onde vier. Uma lista vazia é o que se espera.
 */
export function dadosNosLogs(logs: string, dados: DadosDosPedidos): string[] {
  const texto = semCamposTecnicos(logs);
  const semEspacos = texto.replace(/\s/g, '');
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
    ...naoVazios(dados.textos)
      .filter((t) => texto.includes(t))
      .map((t) => `texto «${t}»`),
    ...[...texto.matchAll(FORMA_DE_NIF)].map(([nif]) => `forma de NIF ${nif}`),
    ...[...texto.matchAll(FORMA_DE_IBAN)].map(([iban]) => `forma de IBAN ${iban}`),
  ];
  return [...new Set(encontrados)];
}
