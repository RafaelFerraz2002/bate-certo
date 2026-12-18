// Portado da app Gabinete 1.10.30: app/parser.js (parseNum, isNumish, lineNumbers). Mudanças: o
// valor em `Cents` (contas com inteiros, a partir do texto; um valor fora dos inteiros exatos não se
// lê); o modo de conta corrente por argumento, em vez da variável global LEDGER; confianças e
// tolerâncias com nome, num só objeto; nome diferente do `lerValor` do pacote `dinheiro` (#48), que
// lê o que as pessoas escrevem (GL-10) e é estrito; o corte dos separadores no fim do número sai,
// porque não fazia nada (o sufixo já os separa). A regra fica igual, menos as leituras erradas
// (erros da app; #128): o fim do número conta o lixo dos decimais pela mesma leitura que dá os
// cêntimos (em «1.234,56» a app punha o fim um carácter antes); ao recuperar o ponto decimal perdido
// («300» «00D»), o sufixo fica; os decimais à parte («,56») juntam-se a uma parte inteira de qualquer
// tamanho (a app só os juntava a 1 a 3 algarismos); e quando a junção com os grupos de milhares à
// esquerda não se lê, o montante da direita lê-se sozinho (a app perdia os dois), e, se nem os
// decimais à parte se juntam num número, cada pedaço tenta ler-se sozinho.
//
// Os montantes de um extrato em PDF (#75): tolerante aos erros típicos do OCR (o «−» lido como «, o
// separador decimal perdido, lixo nos decimais), com uma confiança para cada leitura. A
// reconciliação pelos saldos protege das leituras duvidosas: a linha fica `rever` se não bater.

import { cents, type Cents } from '@bate-certo/dinheiro';

import { alturaDe, type Palavra } from './linhas.ts';

/**
 * ⚠️ Confianças e tolerâncias provisórias da leitura dos montantes, copiadas da app Gabinete 1.10.30
 * (app/parser.js, parseNum e lineNumbers).
 */
export const LEITURA_MONTANTES = Object.freeze({
  /** Um número com 2 casas decimais e um separador normal (vírgula ou ponto). */
  confiancaComDecimais: 1,
  /** O separador decimal lido como «/», «:» ou «;». */
  confiancaSeparadorDuvidoso: 0.6,
  /** 3 ou 4 algarismos depois do separador: ficam os 2 primeiros, os outros são lixo do OCR. */
  confiancaLixoNosDecimais: 0.8,
  /** Sem separador decimal (o OCR perdeu-o): «184634» lê-se 1 846,34 €. */
  confiancaSemSeparador: 0.4,
  /** Um traço sozinho numa coluna: o zero de uma coluna vazia. */
  confiancaTraco: 0.9,
  /** Quantos algarismos pode ter um número sem separador decimal para se ler em cêntimos. */
  algarismosSemSeparador: Object.freeze({ minimo: 3, maximo: 9 }),
  /** Dois pedaços de número juntam-se se a distância entre eles for até 1,4 × a altura. */
  distanciaNoGrupo: 1.4,
  /** A altura mínima de uma palavra, em píxeis, para a distância entre pedaços. */
  alturaMinimaDaPalavra: 8,
});

/**
 * `banco`: o D (débito) é negativo e o C (crédito) positivo. `contaCorrente`: ao contrário, porque
 * num extrato de conta corrente um saldo D é devedor, ou seja, positivo.
 */
export type ModoMontante = 'banco' | 'contaCorrente';

export interface OpcoesMontante {
  readonly modo: ModoMontante;
}

/** −1 (negativo), 1 (positivo) ou 0 (o texto não diz). */
export type Sinal = -1 | 0 | 1;

export interface MontanteExtrato {
  /** O valor sem sinal, em cêntimos. */
  readonly valor: Cents;
  readonly sinal: Sinal;
  /** De 0 a 1: quanto confiar na leitura (ver `LEITURA_MONTANTES`). */
  readonly confianca: number;
}

export interface NumeroDaLinha extends MontanteExtrato {
  /** Onde começa e acaba o número na linha (sem o sufixo nem o lixo dos decimais). */
  readonly x0: number;
  readonly x1: number;
  /** O texto lido, com os pedaços juntos. */
  readonly texto: string;
  /** A menor confiança do OCR nos pedaços do número, de 0 a 1. */
  readonly qualidade: number;
  /** É um traço sozinho (o zero de uma coluna vazia). */
  readonly traco: boolean;
}

const BANCO: OpcoesMontante = { modo: 'banco' };

const DECIMAIS = /^(\d{1,3}(?:[ .,]\d{3})+|\d+)([.,/:;])(\d{2})$/;
const SEM_SEPARADOR = new RegExp(
  `^(\\d{1,3}(?: \\d{3})+|\\d{${LEITURA_MONTANTES.algarismosSemSeparador.minimo},${LEITURA_MONTANTES.algarismosSemSeparador.maximo}})$`,
);

/** Os algarismos lidos como cêntimos, ou `undefined` se saírem dos inteiros exatos. */
function emCents(algarismos: string): Cents | undefined {
  const total = BigInt(algarismos);
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) return undefined;
  return cents(Number.parseInt(total.toString(), 10));
}

/**
 * Quantos caracteres no fim do número são lixo do OCR nos decimais: em «12,3400», os 2 zeros (sem
 * dúvida na leitura); em «12,345» ou «12,3456», o que passa dos 2 decimais (com dúvida, `lixo`).
 */
function lixoNosDecimais(numero: string): { caracteres: number; lixo: boolean } {
  if (/[.,]\d{2}00$/.test(numero) && !/^\d{1,3}([ .,]\d{3})+$/.test(numero)) {
    return { caracteres: 2, lixo: false };
  }
  const depoisDoSeparador = /[.,/]\d{3,4}$/.exec(numero)?.[0];
  if (depoisDoSeparador) return { caracteres: depoisDoSeparador.length - 3, lixo: true };
  return { caracteres: 0, lixo: false };
}

/** Tira o lixo do OCR dos decimais: «12,3400» → «12,34»; «12,345» → «12,34» (com `lixo`). */
function semLixoNosDecimais(texto: string): { resto: string; lixo: boolean } {
  const resto = texto.replace(/\s+(?=[.,]\d{2}$)/, '');
  const { caracteres, lixo } = lixoNosDecimais(resto);
  return { resto: resto.slice(0, resto.length - caracteres), lixo };
}

function confiancaComDecimais(separador: string, lixo: boolean): number {
  if (/[/:;]/.test(separador)) return LEITURA_MONTANTES.confiancaSeparadorDuvidoso;
  return lixo ? LEITURA_MONTANTES.confiancaLixoNosDecimais : LEITURA_MONTANTES.confiancaComDecimais;
}

/** Lê os algarismos (já sem sinal nem sufixo): com 2 casas decimais ou, sem separador, em cêntimos. */
function lerAlgarismos(texto: string, sinal: Sinal): MontanteExtrato | null {
  const { resto, lixo } = semLixoNosDecimais(texto);
  const comDecimais = DECIMAIS.exec(resto);
  if (comDecimais) {
    const [, inteiros = '', separador = '', decimais = ''] = comDecimais;
    // Os decimais têm sempre 2 algarismos: juntá-los aos inteiros dá os cêntimos.
    const valor = emCents(inteiros.replace(/[ .,]/g, '') + decimais);
    if (valor === undefined) return null;
    return { valor, sinal, confianca: confiancaComDecimais(separador, lixo) };
  }
  const semSeparador = SEM_SEPARADOR.exec(resto)?.[1];
  const valor = semSeparador === undefined ? undefined : emCents(semSeparador.replace(/ /g, ''));
  if (valor === undefined) return null;
  return { valor, sinal, confianca: LEITURA_MONTANTES.confiancaSemSeparador };
}

/** O sinal do início («, “ e ~ são o − mal lido pelo OCR) e o texto sem ele nem as aspas. */
function semSinalNoInicio(texto: string): { resto: string; sinal: Sinal } {
  const sinal: Sinal = /^[«“~]/.test(texto) ? -1 : 0;
  const resto = texto
    .replace(/[«“”"'`´|[\](){}~]/g, '')
    .replace(/[−–—]/g, '-')
    .trim();
  if (resto.startsWith('-')) return { resto: resto.slice(1), sinal: -1 };
  if (resto.startsWith('+')) return { resto: resto.slice(1), sinal: 1 };
  return { resto, sinal };
}

/** O sufixo (D, C, − ou +) manda no sinal; em conta corrente, o D e o C invertem. */
function sinalDoSufixo(sufixo: string, sinal: Sinal, modo: ModoMontante): Sinal {
  const letra = /^D\b/.test(sufixo) ? 'D' : /^C\b/.test(sufixo) ? 'C' : null;
  let resultado = sinal;
  if (sufixo.startsWith('-') || letra === 'D') resultado = -1;
  else if (sufixo.startsWith('+') || letra === 'C') resultado = 1;
  if (letra && modo === 'contaCorrente') return resultado === -1 ? 1 : -1;
  return resultado;
}

/**
 * ⚠️ Lê um montante de um extrato, tolerante aos erros do OCR, pelas regras da app (pela ordem):
 * sinal no início («, “ e ~ são o − mal lido); sufixo D, C, − ou + (o que vem depois do último
 * algarismo, incluindo os separadores no fim, não entra no número); lixo nos decimais; número com 2
 * casas decimais; sem separador decimal, 3 a 9 algarismos lidos como cêntimos. Devolve `null` se o
 * texto não for um montante.
 *
 * Não é o `lerValor` (#48): em «1.234», o `lerValor` lê 1 234,00 € e este lê 1,23 € (o 4 é lixo).
 */
export function lerMontanteExtrato(
  texto: string,
  opcoes: OpcoesMontante = BANCO,
): MontanteExtrato | null {
  const { resto, sinal } = semSinalNoInicio(texto.trim());
  const partes = /^(.*?\d)(\D*)$/.exec(resto);
  if (!partes) return null;
  const [, numero = '', sufixo = ''] = partes;
  return lerAlgarismos(numero, sinalDoSufixo(sufixo.trim(), sinal, opcoes.modo));
}

/** A palavra parece um pedaço de número: algarismos, separadores e até 3 caracteres no fim. */
export function pareceNumero(texto: string): boolean {
  return /^[«“"'(~\-+−–]?[\d.,/ ]*\d[\d.,/]*[^\d\s]{0,3}$/.test(texto);
}

/** Os algarismos do início de um texto (depois do sinal): o grupo mais à esquerda. */
const grupoDaEsquerda = (texto: string): string =>
  /^\d+/.exec(texto.replace(/^[-+«“"']+/, ''))?.[0] ?? '';

/**
 * O fim do número na última palavra, sem o sufixo (D, C, sinal) nem o lixo dos decimais. O sufixo e o
 * lixo contam-se no texto junto (`texto`, que acaba nesta palavra), pela mesma leitura dos cêntimos.
 */
function fimDoNumero(ultima: Palavra, texto: string): number {
  const { caixa } = ultima;
  const nucleo = /^.*\d/.exec(texto)?.[0] ?? texto;
  const { caracteres } = lixoNosDecimais(nucleo.replace(/^\D+/, ''));
  const cauda = texto.length - nucleo.length + caracteres;
  if (cauda === 0) return caixa.x1;
  const largura = ultima.texto.length;
  return caixa.x0 + ((caixa.x1 - caixa.x0) * (largura - cauda)) / largura;
}

interface Juntos {
  readonly texto: string;
  /** A posição do primeiro pedaço. */
  readonly k: number;
}

/**
 * Os decimais num pedaço à parte («1 234» «,56»), ou sem o ponto decimal («300» «00», com o sufixo
 * que tiver: «300» «00D»).
 */
function juntarDecimais(textos: readonly string[], j: number): Juntos {
  const texto = textos[j] ?? '';
  const anterior = textos[j - 1] ?? '';
  if (/^[.,]\d{2}/.test(texto) && /^[-«“]?\d+$/.test(anterior)) {
    return { texto: anterior + texto, k: j - 1 };
  }
  if (/^\d{2}[^\d\s]{0,2}$/.test(texto) && /^[-«“]?\d{1,3}$/.test(anterior)) {
    return { texto: `${anterior}.${texto}`, k: j - 1 };
  }
  return { texto, k: j };
}

/** Junta ao número os grupos de milhares à esquerda («1» «234,56»). */
function juntarMilhares(textos: readonly string[], juntos: Juntos): Juntos {
  let { texto, k } = juntos;
  while (
    /^[-«“"']?\d{1,4}$/.test(textos[k - 1] ?? '') &&
    grupoDaEsquerda(texto).length === 3 &&
    /[.,/]\d{2}/.test(texto)
  ) {
    k--;
    texto = `${textos[k] ?? ''} ${texto}`;
  }
  return { texto, k };
}

/**
 * Junta o pedaço `j` ao da esquerda quando são os decimais à parte ou quando o OCR perdeu o ponto
 * decimal, e depois os grupos de milhares à esquerda, e lê o número. Se a junção com os milhares não
 * se ler («1234» «567,89»), lê-se o número sem eles; se nem a dos decimais se ler («1234» «,56789»),
 * o pedaço `j` tenta ler-se sozinho (`,56789` não é um número), e os da esquerda ficam para se
 * lerem à parte.
 */
function lerPedacos(
  textos: readonly string[],
  j: number,
  opcoes: OpcoesMontante,
): Juntos & { lido: MontanteExtrato | null } {
  const decimais = juntarDecimais(textos, j);
  const sozinho = { texto: textos[j] ?? '', k: j };
  for (const juntos of [juntarMilhares(textos, decimais), decimais, sozinho]) {
    const lido = lerMontanteExtrato(juntos.texto, opcoes);
    if (lido) return { ...juntos, lido };
  }
  return { ...sozinho, lido: null };
}

/** Lê os números de um grupo de pedaços seguidos, da direita para a esquerda. */
function numerosDoGrupo(grupo: readonly Palavra[], opcoes: OpcoesMontante): NumeroDaLinha[] {
  const numeros: NumeroDaLinha[] = [];
  const textos = grupo.map((p) => p.texto);
  for (let j = grupo.length - 1; j >= 0;) {
    const { texto, k, lido } = lerPedacos(textos, j, opcoes);
    const pedacos = grupo.slice(k, j + 1);
    const [primeira] = pedacos;
    const ultima = pedacos.at(-1);
    if (lido && primeira && ultima) {
      numeros.push({
        ...lido,
        x0: primeira.caixa.x0,
        x1: fimDoNumero(ultima, texto),
        texto,
        qualidade: Math.min(...pedacos.map((p) => p.confianca)) / 100,
        traco: false,
      });
    }
    j = k - 1;
  }
  return numeros;
}

/** Dois pedaços seguidos estão longe demais para serem o mesmo número. */
function afastadas(anterior: Palavra, palavra: Palavra): boolean {
  const altura = Math.max(
    LEITURA_MONTANTES.alturaMinimaDaPalavra,
    alturaDe(palavra),
    alturaDe(anterior),
  );
  return palavra.caixa.x0 - anterior.caixa.x1 > altura * LEITURA_MONTANTES.distanciaNoGrupo;
}

/** Um traço sozinho: o zero de uma coluna vazia. */
const tracoComoZero = (palavra: Palavra): NumeroDaLinha => ({
  valor: cents(0),
  sinal: 0,
  confianca: LEITURA_MONTANTES.confiancaTraco,
  x0: palavra.caixa.x0,
  x1: palavra.caixa.x1,
  texto: '-',
  qualidade: 1,
  traco: true,
});

/**
 * ⚠️ Os números de uma linha do extrato, da esquerda para a direita, só com as palavras que acabam
 * depois de `xMinimo`: junta os pedaços de um número (milhares, decimais à parte), lê-os com o
 * `lerMontanteExtrato` e dá um traço sozinho como o zero de uma coluna vazia.
 */
export function numerosDaLinha(
  palavras: readonly Palavra[],
  xMinimo: number,
  opcoes: OpcoesMontante = BANCO,
): NumeroDaLinha[] {
  const numeros: NumeroDaLinha[] = [];
  let grupo: Palavra[] = [];
  const fecharGrupo = (): void => {
    numeros.push(...numerosDoGrupo(grupo, opcoes));
    grupo = [];
  };
  const ordenadas = palavras
    .filter((p) => p.caixa.x1 > xMinimo)
    .sort((a, b) => a.caixa.x0 - b.caixa.x0);
  for (const palavra of ordenadas) {
    const anterior = grupo.at(-1);
    if (/^[-–—]$/.test(palavra.texto)) {
      fecharGrupo();
      numeros.push(tracoComoZero(palavra));
    } else if (!pareceNumero(palavra.texto)) {
      fecharGrupo();
    } else {
      if (anterior && afastadas(anterior, palavra)) fecharGrupo();
      grupo.push(palavra);
    }
  }
  fecharGrupo();
  return numeros.sort((a, b) => a.x0 - b.x0);
}
