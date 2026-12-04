// Procura NIFs e IBANs portugueses com o dígito de controlo válido (ADR-004, secção 7): um número
// assim pode ser de um cliente real do gabinete. É a mesma regra do hook do Claude Code no
// computador do dono, com uma diferença: aqui contam também os NIFs começados por 7.

export type Achado = { tipo: 'NIF' | 'IBAN'; tapado: string; linha: number };

// 1, 2, 3: pessoas; 45: não residentes; 5: empresas; 6: Estado; 7: heranças, fundos e outras
// entidades; 8: empresários em nome individual (antigos); 9: condomínios e outras.
const NIF_RE = /(?<![\w])(45\d{7}|[12356789]\d{8})(?![\w])/g;
const IBAN_RE = /(?<![\w])PT50(?:\s?\d){21}(?![\w])/gi;

export function nifValido(nif: string): boolean {
  if (!/^\d{9}$/.test(nif)) return false;
  let soma = 0;
  for (let i = 0; i < 8; i++) soma += Number(nif[i]) * (9 - i);
  const resto = soma % 11;
  const controlo = resto < 2 ? 0 : 11 - resto;
  return controlo === Number(nif[8]);
}

/** Controlo mod 97 do IBAN (ISO 13616), feito aos bocados para não sair dos inteiros exatos. */
export function ibanValido(iban: string): boolean {
  const limpo = semEspacos(iban).toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(limpo)) return false;
  const rearranjado = `${limpo.slice(4)}${limpo.slice(0, 4)}`;
  let resto = 0;
  for (const c of rearranjado) {
    const valor = parseInt(c, 36);
    resto = (resto * (valor > 9 ? 100 : 10) + valor) % 97;
  }
  return resto === 1;
}

/** Lê a lista de números fictícios autorizados: um por linha, com `#` para comentários. */
export function lerFicticios(texto: string): Set<string> {
  const ficticios = new Set<string>();
  for (const linha of texto.split(/\r?\n/)) {
    const valor = semEspacos(linha.split('#')[0] ?? '').toUpperCase();
    if (valor) ficticios.add(valor);
  }
  return ficticios;
}

export function procurarDadosReais(texto: string, ficticios: ReadonlySet<string>): Achado[] {
  const achados: Achado[] = [];
  texto.split(/\r?\n/).forEach((conteudo, indice) => {
    const linha = indice + 1;
    for (const [, nif = ''] of conteudo.matchAll(NIF_RE)) {
      if (!ficticios.has(nif) && nifValido(nif)) {
        achados.push({ tipo: 'NIF', tapado: `NIF ${nif.slice(0, 3)}******`, linha });
      }
    }
    for (const [encontrado] of conteudo.matchAll(IBAN_RE)) {
      const iban = semEspacos(encontrado).toUpperCase();
      if (!ficticios.has(iban) && ibanValido(iban)) {
        achados.push({
          tipo: 'IBAN',
          tapado: `IBAN ${iban.slice(0, 4)} **** ${iban.slice(-2)}`,
          linha,
        });
      }
    }
  });
  return achados;
}

/**
 * O texto de um ficheiro, ou `null` se for binário (tem o byte 0). Um ficheiro que não seja UTF-8
 * lê-se na mesma: os carateres estranhos não mexem nos dígitos.
 */
export function textoParaVerificar(conteudo: Uint8Array): string | null {
  if (conteudo.includes(0)) return null;
  return new TextDecoder('utf-8').decode(conteudo);
}

function semEspacos(texto: string): string {
  return texto.replace(/\s/g, '');
}
