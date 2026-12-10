// Ruído de OCR (#63): os erros que um OCR comete ao ler um extrato, aplicados com a semente, para os
// testes do leitor verem as correções e os estados `auto` e `rever`.

import type { Aleatorio } from './aleatorio.ts';
import type { PaginaFicticia, PalavraFicticia } from './paginas.ts';

/**
 * - `caracter-trocado`: letras parecidas trocadas (O↔0, l↔1, S↔5, B↔8, rn↔m);
 * - `menos-como-aspas`: o `-` de um montante lido como `«`;
 * - `separador-perdido`: o separador decimal desaparece (12,34 → 1234);
 * - `algarismo-trocado`: um algarismo de um montante trocado por outro;
 * - `confianca-baixa`: a palavra fica igual, mas com confiança baixa.
 */
export type TipoRuido =
  | 'caracter-trocado'
  | 'menos-como-aspas'
  | 'separador-perdido'
  | 'algarismo-trocado'
  | 'confianca-baixa';

export interface OpcoesRuido {
  /** A probabilidade de cada palavra ser alterada (por omissão, 0,05). */
  readonly probabilidade?: number;
  /** Os tipos de ruído permitidos (por omissão, todos). */
  readonly tipos?: readonly TipoRuido[];
}

export interface AlteracaoRuido {
  /** A posição da página na lista e a da palavra na página. */
  readonly pagina: number;
  readonly palavra: number;
  readonly tipo: TipoRuido;
  readonly original: string;
}

export interface PaginasComRuido {
  readonly paginas: readonly PaginaFicticia[];
  /** O que mudou, para o teste saber o que esperar. */
  readonly alteracoes: readonly AlteracaoRuido[];
}

const TODOS: readonly TipoRuido[] = [
  'caracter-trocado',
  'menos-como-aspas',
  'separador-perdido',
  'algarismo-trocado',
  'confianca-baixa',
];

/** Letras e algarismos que o OCR confunde (nos dois sentidos). */
const TROCAS: readonly (readonly [string, string])[] = [
  ['O', '0'],
  ['0', 'O'],
  ['l', '1'],
  ['1', 'l'],
  ['S', '5'],
  ['5', 'S'],
  ['B', '8'],
  ['8', 'B'],
  ['rn', 'm'],
  ['m', 'rn'],
];

const ehMontante = (texto: string): boolean => /^-?\d{1,3}(\.\d{3})*,\d{2}$/.test(texto);

/** Onde, no texto, há um carácter (ou par) trocável: a posição e o par de troca. */
function trocasPossiveis(texto: string): readonly { posicao: number; de: string; para: string }[] {
  return TROCAS.flatMap(([de, para]) => {
    const achadas: { posicao: number; de: string; para: string }[] = [];
    for (let i = texto.indexOf(de); i !== -1; i = texto.indexOf(de, i + 1)) {
      achadas.push({ posicao: i, de, para });
    }
    return achadas;
  });
}

const APLICAVEL: Readonly<Record<TipoRuido, (texto: string) => boolean>> = {
  'caracter-trocado': (t) => trocasPossiveis(t).length > 0,
  'menos-como-aspas': (t) => ehMontante(t) && t.startsWith('-'),
  'separador-perdido': ehMontante,
  'algarismo-trocado': ehMontante,
  'confianca-baixa': () => true,
};

function trocarAlgarismo(aleatorio: Aleatorio, texto: string): string {
  const posicoes = [...texto].flatMap((c, i) => (/\d/.test(c) ? [i] : []));
  const posicao = aleatorio.escolher(posicoes);
  const novo = (Number.parseInt(texto.charAt(posicao), 10) + aleatorio.inteiro(1, 9)) % 10;
  return `${texto.slice(0, posicao)}${novo}${texto.slice(posicao + 1)}`;
}

function trocarCaracter(aleatorio: Aleatorio, texto: string): string {
  const { posicao, de, para } = aleatorio.escolher(trocasPossiveis(texto));
  return `${texto.slice(0, posicao)}${para}${texto.slice(posicao + de.length)}`;
}

/** O texto e a confiança de uma palavra depois de lhe aplicar um tipo de ruído. */
function aplicar(
  aleatorio: Aleatorio,
  tipo: TipoRuido,
  palavra: PalavraFicticia,
): { texto: string; confianca: number } {
  const { texto, confianca } = palavra;
  switch (tipo) {
    case 'caracter-trocado':
      return { texto: trocarCaracter(aleatorio, texto), confianca };
    case 'menos-como-aspas':
      return { texto: texto.replace('-', '«'), confianca };
    case 'separador-perdido':
      return { texto: texto.replace(',', ''), confianca };
    case 'algarismo-trocado':
      return { texto: trocarAlgarismo(aleatorio, texto), confianca };
    case 'confianca-baixa':
      return { texto, confianca: aleatorio.inteiro(300, 600) / 1000 };
  }
}

function palavraCongelada(
  palavra: PalavraFicticia,
  texto: string,
  confianca: number,
): PalavraFicticia {
  return Object.freeze({ texto, caixa: Object.freeze({ ...palavra.caixa }), confianca });
}

export function comRuidoOcr(
  aleatorio: Aleatorio,
  paginas: readonly PaginaFicticia[],
  opcoes: OpcoesRuido = {},
): PaginasComRuido {
  const probabilidade = opcoes.probabilidade ?? 0.05;
  if (!(probabilidade >= 0 && probabilidade <= 1)) {
    throw new RangeError(`A probabilidade tem de estar entre 0 e 1 (recebida: ${probabilidade}).`);
  }
  const permitidos = opcoes.tipos ?? TODOS;
  const fluxo = aleatorio.derivar('ruido');
  const alteracoes: AlteracaoRuido[] = [];

  const novas = paginas.map((pagina, indicePagina) => {
    const palavras = pagina.palavras.map((palavra, indicePalavra) => {
      const tipos = permitidos.filter((tipo) => APLICAVEL[tipo](palavra.texto));
      if (!fluxo.sorte(probabilidade) || tipos.length === 0) {
        return palavraCongelada(palavra, palavra.texto, palavra.confianca);
      }
      const tipo = fluxo.escolher(tipos);
      const { texto, confianca } = aplicar(fluxo, tipo, palavra);
      alteracoes.push(
        Object.freeze({
          pagina: indicePagina,
          palavra: indicePalavra,
          tipo,
          original: palavra.texto,
        }),
      );
      return palavraCongelada(palavra, texto, confianca);
    });
    return Object.freeze({ ...pagina, palavras: Object.freeze(palavras) });
  });

  return Object.freeze({ paginas: Object.freeze(novas), alteracoes: Object.freeze(alteracoes) });
}
