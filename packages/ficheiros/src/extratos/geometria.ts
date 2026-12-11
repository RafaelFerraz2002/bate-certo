// Portado da app Gabinete 1.10.30: app/parser.js (HDR, findHeaders, inferGeo, clusterEdges e, em
// parse0, a geometria de cada página, as margens do extrato todo e os tipos das colunas). Mudanças:
// funções puras separadas, que devolvem objetos novos em vez de escrever nas páginas; tolerâncias,
// limites e palavras do cabeçalho com nome, num só objeto congelado; tipos readonly; as colunas das
// datas só existem as duas juntas (é só assim que a app as usa, no resolveDates); a expressão das
// palavras da data de lançamento junta as três da app numa só (o corte do ponto no fim não fazia
// nada). A regra fica igual.
//
// O segundo passo do leitor de extratos em PDF (#78): em cada página, onde está a tabela dos
// movimentos. O cabeçalho (Data, Descritivo, Débito, Crédito, Saldo…) diz onde começa o descritivo,
// onde estão as datas e o que é cada coluna de números; sem cabeçalho, usa-se o da página anterior ou
// deduz-se a tabela pelas linhas «data … valor». As colunas são as margens direitas dos números.

import { normalizarTexto } from '@bate-certo/dominio';

import { lerDataExtrato, type LinhaComDatas } from './datas.ts';
import type { Caixa, Linha, PaginaLida } from './linhas.ts';
import { numerosDaLinha } from './montantes.ts';

/**
 * ⚠️ Palavras, tolerâncias e limites provisórios da geometria da tabela, copiados da app Gabinete
 * 1.10.30 (app/parser.js: HDR, findHeaders, inferGeo, clusterEdges e parse0). As frações são da
 * largura da página (W), menos a do cabeçalho, que é da altura da linha.
 */
export const GEOMETRIA_EXTRATO = Object.freeze({
  /** As palavras do cabeçalho, sem acentos, em maiúsculas e sem «:» nem «|». */
  palavras: Object.freeze({
    /** Os títulos das colunas das datas (à esquerda do descritivo). */
    data: /^(DATA|DATAS|D\.?|DT\.?.*|MOV\.?|MOVIM\.?|LANC\.?|VAL\.?|CONTABILISTICA|OPERACAO|VALOR)$/,
    /** «Data», «D.» ou «Dt.»: um cabeçalho com uma destas precisa só de uma coluna de montante. */
    comecaPorData: /^(DATA|D\.|DT\.)/,
    /** Entre os títulos das datas, o da data de lançamento (do movimento)… */
    dataLancamento: /^(MOV|LANC|CONTABILISTICA)|MOVIM/,
    /** … e o da data-valor. */
    dataValor: /^VAL/,
    descritivo: /^(DESCRI.*|DESCRITIVO|HISTORICO|MOVIMENTO)$/,
    debito: /^D.?BITOS?$/,
    credito: /^CR.?DITOS?$/,
    saldo: /^SALDOS?$/,
    /** Um montante sem lado (coluna V); só conta à direita do descritivo. */
    montante: /^(VALOR|MONTANTE|IMPORTANCIA|QUANTIA)$/,
  }),
  /** Um cabeçalho tem até 3 linhas seguidas… */
  linhasDoCabecalho: 3,
  /** … com o topo a menos de 2,6 × a altura da primeira linha do topo da primeira… */
  distanciaNoCabecalho: 2.6,
  /** … e até 40 palavras. */
  palavrasDoCabecalho: 40,
  /** Os títulos das datas acabam até 5 px depois do início do descritivo. */
  folgaDasDatas: 5,
  /** Sem cabeçalho, uma linha «data … valor» tem a data nas 5 primeiras palavras… */
  palavrasAteAData: 5,
  /** … a começar nos 35 % à esquerda de W… */
  dataAEsquerda: 0.35,
  /** … e um número que acaba mais de 10 % de W depois da data… */
  numerosDepoisDaData: 0.1,
  /** … lido com confiança 0,6 ou mais. */
  confiancaParaInferir: 0.6,
  /** Deduz-se a tabela com pelo menos 2 linhas destas… */
  linhasParaInferir: 2,
  /** … e o descritivo começa no 1.º quartil dos inícios dos descritivos. */
  quartilDoDescritivo: 0.25,
  /** As margens das colunas: só os números que acabam depois do início do descritivo + 12 % de W… */
  margemDepoisDoDescritivo: 0.12,
  /** … lidos com confiança 1… */
  confiancaDasMargens: 1,
  /** … e agrupados se a margem direita ficar a até 2 % de W da anterior. */
  toleranciaDasColunas: 0.02,
  /** Com menos de 12 números na página, basta 1 número por margem; com mais, são precisos 2. */
  muitosNumerosNaPagina: 12,
  numerosPorColuna: Object.freeze({ poucos: 1, muitos: 2 }),
  /**
   * Uma margem é coluna se tiver 5 % dos números da maior e, se a maior tiver 4 ou mais, pelo menos 2
   * (com a maior abaixo de 4, basta 1).
   */
  colunaMaiorGrande: 4,
  fracaoDaColunaMaior: 0.05,
  /**
   * Uma página com menos de 2 margens usa as do extrato todo, se houver 2 ou mais com 3 números ou
   * mais (a tolerância é a da largura da 1.ª página).
   */
  numerosPorColunaNoExtrato: 3,
  colunasMinimasNaPagina: 2,
  /** O tipo da coluna vem da palavra de montante do cabeçalho mais próxima, até 8 % de W. */
  distanciaAoCabecalho: 0.08,
});

const PALAVRAS = GEOMETRIA_EXTRATO.palavras;

/** Uma palavra do cabeçalho: o texto normalizado (sem acentos, em maiúsculas, sem «:» nem «|»). */
export interface PalavraDoCabecalho {
  readonly nome: string;
  readonly caixa: Caixa;
}

export interface Cabecalho {
  /** Os índices da primeira e da última linha do cabeçalho, nas linhas recebidas. */
  readonly primeira: number;
  readonly ultima: number;
  readonly descritivo: PalavraDoCabecalho;
  /** As palavras de montante (débito, crédito, saldo e, à direita do descritivo, valor…). */
  readonly montantes: readonly PalavraDoCabecalho[];
  /** Todas as palavras das linhas do cabeçalho, pela ordem das linhas. */
  readonly palavras: readonly PalavraDoCabecalho[];
}

/** D (débito), C (crédito), S (saldo) ou V (valor, sem lado). */
export type TipoDeColuna = 'D' | 'C' | 'S' | 'V';

/** A margem direita de uma coluna de números (a mediana) e quantos números lá acabam. */
export interface Margem {
  readonly x: number;
  readonly numeros: number;
}

export interface Coluna extends Margem {
  readonly tipo: TipoDeColuna;
}

export interface GeometriaDaPagina {
  /** O x onde começa o descritivo: as datas ficam à esquerda. */
  readonly descritivoX: number;
  /** As palavras de montante do cabeçalho, que dão o tipo das colunas (vazio se inferida). */
  readonly montantesDoCabecalho: readonly PalavraDoCabecalho[];
  /** O índice da primeira linha da tabela. */
  readonly primeiraLinha: number;
  /** Os índices das linhas dos cabeçalhos da página (o primeiro e os repetidos), que se saltam. */
  readonly linhasASaltar: readonly number[];
  /** O x (o meio) dos títulos da data de lançamento e da data-valor, se o cabeçalho tiver os dois. */
  readonly colunasDasDatas?: NonNullable<LinhaComDatas['colunasDasDatas']>;
  /** Deduzida das linhas «data … valor», sem cabeçalho (nesta página ou numa anterior). */
  readonly inferida: boolean;
  /** As margens direitas dos números, da esquerda para a direita. */
  readonly margens: readonly Margem[];
  /** As colunas de montantes, da esquerda para a direita; a última é sempre o saldo (S). */
  readonly colunas: readonly Coluna[];
}

type Base = Omit<GeometriaDaPagina, 'margens' | 'colunas'>;

const nomeDe = (texto: string): string => normalizarTexto(texto).replace(/[:|]/g, '');

const centro = (caixa: Caixa): number => (caixa.x0 + caixa.x1) / 2;

const temLado = (nome: string): boolean =>
  PALAVRAS.debito.test(nome) || PALAVRAS.credito.test(nome) || PALAVRAS.saldo.test(nome);

const abreCabecalho = (nome: string): boolean =>
  PALAVRAS.descritivo.test(nome) || temLado(nome) || PALAVRAS.comecaPorData.test(nome);

/** As linhas do possível cabeçalho que começa na linha `i`; uma linha de dados acaba o grupo. */
function grupoDoCabecalho(linhas: readonly Linha[], i: number): Linha[] {
  const grupo: Linha[] = [];
  const [primeira] = linhas.slice(i);
  for (const linha of linhas.slice(i, i + GEOMETRIA_EXTRATO.linhasDoCabecalho)) {
    if (!primeira) break;
    if (linha.y0 - primeira.y0 >= primeira.altura * GEOMETRIA_EXTRATO.distanciaNoCabecalho) break;
    if (linha !== primeira && /\d[.,/-]\d/.test(linha.texto)) break;
    grupo.push(linha);
  }
  return grupo;
}

function cabecalhoEm(linhas: readonly Linha[], i: number): Cabecalho | null {
  const grupo = grupoDoCabecalho(linhas, i);
  const [primeira] = grupo;
  if (!primeira?.palavras.some((p) => abreCabecalho(nomeDe(p.texto)))) return null;
  const palavras = grupo.flatMap((l) =>
    l.palavras.map((p) => ({ nome: nomeDe(p.texto), caixa: p.caixa })),
  );
  const descritivo = palavras.find((p) => PALAVRAS.descritivo.test(p.nome));
  if (!descritivo) return null;
  const montantes = palavras.filter(
    (p) => temLado(p.nome) || (PALAVRAS.montante.test(p.nome) && p.caixa.x0 > descritivo.caixa.x1),
  );
  const temData = palavras.some((p) => PALAVRAS.comecaPorData.test(p.nome));
  const eCabecalho =
    montantes.length >= 1 &&
    (temData || montantes.length >= 2) &&
    palavras.length <= GEOMETRIA_EXTRATO.palavrasDoCabecalho;
  if (!eCabecalho) return null;
  return { primeira: i, ultima: i + grupo.length - 1, descritivo, montantes, palavras };
}

/**
 * ⚠️ Os cabeçalhos da tabela nas linhas de uma página, de cima para baixo. Um cabeçalho tem até 3
 * linhas seguidas, perto umas das outras e sem dados; a primeira tem uma palavra do cabeçalho; tem o
 * descritivo, uma palavra de montante e («Data» ou outra palavra de montante), e até 40 palavras.
 */
export function encontrarCabecalhos(linhas: readonly Linha[]): Cabecalho[] {
  const cabecalhos: Cabecalho[] = [];
  for (let i = 0; i < linhas.length; i++) {
    const cabecalho = cabecalhoEm(linhas, i);
    if (cabecalho) {
      cabecalhos.push(cabecalho);
      i = cabecalho.ultima;
    }
  }
  return cabecalhos;
}

/** A geometria do primeiro cabeçalho; os outros (repetidos mais abaixo) só se saltam. */
function baseDoCabecalho([cabecalho, ...repetidos]: readonly [Cabecalho, ...Cabecalho[]]): Base {
  const { descritivo } = cabecalho;
  const datas = cabecalho.palavras.filter(
    (p) =>
      p.caixa.x1 <= descritivo.caixa.x0 + GEOMETRIA_EXTRATO.folgaDasDatas &&
      PALAVRAS.data.test(p.nome),
  );
  const lancamento = datas.find((p) => PALAVRAS.dataLancamento.test(p.nome));
  const valor = datas.find((p) => PALAVRAS.dataValor.test(p.nome));
  return {
    descritivoX: descritivo.caixa.x0,
    montantesDoCabecalho: cabecalho.montantes,
    primeiraLinha: cabecalho.ultima + 1,
    linhasASaltar: [cabecalho, ...repetidos].flatMap((c) =>
      Array.from({ length: c.ultima - c.primeira + 1 }, (_, k) => c.primeira + k),
    ),
    ...(lancamento &&
      valor && {
        colunasDasDatas: { lancamento: centro(lancamento.caixa), valor: centro(valor.caixa) },
      }),
    inferida: false,
  };
}

/** ⚠️ Sem cabeçalho nem página anterior: a tabela deduzida das linhas «data … valor». */
function baseInferida(pagina: PaginaLida): Base | null {
  const largura = pagina.largura;
  const achados = pagina.linhas.flatMap((linha, i) => {
    const { palavras } = linha;
    const k = palavras
      .slice(0, GEOMETRIA_EXTRATO.palavrasAteAData)
      .findLastIndex(
        (p) =>
          lerDataExtrato(p.texto) !== null &&
          p.caixa.x0 < largura * GEOMETRIA_EXTRATO.dataAEsquerda,
      );
    const data = palavras[k];
    const seguinte = palavras[k + 1];
    if (k < 0 || !data || !seguinte) return [];
    const numeros = numerosDaLinha(
      palavras,
      data.caixa.x1 + largura * GEOMETRIA_EXTRATO.numerosDepoisDaData,
    ).filter((n) => n.confianca >= GEOMETRIA_EXTRATO.confiancaParaInferir);
    return numeros.length > 0 ? [{ i, descritivoX: seguinte.caixa.x0 }] : [];
  });
  const [primeiro] = achados;
  if (!primeiro || achados.length < GEOMETRIA_EXTRATO.linhasParaInferir) return null;
  const inicios = achados.map((a) => a.descritivoX).sort((a, b) => a - b);
  const quartil = inicios[Math.floor(inicios.length * GEOMETRIA_EXTRATO.quartilDoDescritivo)];
  return {
    descritivoX: quartil ?? primeiro.descritivoX,
    montantesDoCabecalho: [],
    primeiraLinha: Math.max(0, primeiro.i - 1),
    linhasASaltar: [],
    inferida: true,
  };
}

/** Agrupa as margens direitas: uma entra no grupo se ficar a até `tolerancia` da anterior. */
function agruparMargens(xs: readonly number[], tolerancia: number, minimo: number): Margem[] {
  const grupos: number[][] = [];
  for (const x of xs.toSorted((a, b) => a - b)) {
    const grupo = grupos.at(-1);
    const ultimo = grupo?.at(-1);
    if (grupo && ultimo !== undefined && x - ultimo <= tolerancia) grupo.push(x);
    else grupos.push([x]);
  }
  return grupos
    .filter((g) => g.length >= minimo)
    .map((g) => ({ x: g[Math.floor(g.length / 2)] ?? 0, numeros: g.length }));
}

/** ⚠️ As margens direitas dos números da tabela, à direita do descritivo. */
function margensDaPagina(pagina: PaginaLida, base: Base): Margem[] {
  const { largura } = pagina;
  const xMinimo = base.descritivoX + largura * GEOMETRIA_EXTRATO.margemDepoisDoDescritivo;
  const xs = pagina.linhas
    .slice(base.primeiraLinha)
    .flatMap((l) => numerosDaLinha(l.palavras, xMinimo))
    .filter((n) => n.confianca === GEOMETRIA_EXTRATO.confiancaDasMargens)
    .map((n) => n.x1);
  const { poucos, muitos } = GEOMETRIA_EXTRATO.numerosPorColuna;
  const minimo = xs.length < GEOMETRIA_EXTRATO.muitosNumerosNaPagina ? poucos : muitos;
  return agruparMargens(xs, largura * GEOMETRIA_EXTRATO.toleranciaDasColunas, minimo);
}

/** ⚠️ O tipo pela palavra de montante do cabeçalho mais próxima (do fim ou do meio), até 8 % de W. */
function tipoDaColuna(
  x: number,
  montantes: readonly PalavraDoCabecalho[],
  largura: number,
): TipoDeColuna {
  let maisProxima: PalavraDoCabecalho | undefined;
  let distancia = Number.POSITIVE_INFINITY;
  for (const palavra of montantes) {
    const d = Math.min(Math.abs(palavra.caixa.x1 - x), Math.abs(centro(palavra.caixa) - x));
    if (d < distancia) {
      distancia = d;
      maisProxima = palavra;
    }
  }
  if (!maisProxima || distancia >= largura * GEOMETRIA_EXTRATO.distanciaAoCabecalho) return 'V';
  const { nome } = maisProxima;
  if (PALAVRAS.debito.test(nome)) return 'D';
  if (PALAVRAS.credito.test(nome)) return 'C';
  return PALAVRAS.saldo.test(nome) ? 'S' : 'V';
}

/**
 * ⚠️ As colunas: as margens com números suficientes, com o tipo pelo cabeçalho. A mais à direita é
 * sempre o saldo, e outra marcada S passa a V (por isso só se leem extratos com coluna de saldo).
 */
function colunasDe(
  margens: readonly Margem[],
  montantes: readonly PalavraDoCabecalho[],
  largura: number,
): Coluna[] {
  const maior = Math.max(...margens.map((m) => m.numeros));
  const { poucos, muitos } = GEOMETRIA_EXTRATO.numerosPorColuna;
  const minimo = Math.max(
    maior < GEOMETRIA_EXTRATO.colunaMaiorGrande ? poucos : muitos,
    maior * GEOMETRIA_EXTRATO.fracaoDaColunaMaior,
  );
  const colunas = margens.filter((m) => m.numeros >= minimo);
  return colunas.map((m, i) => {
    const tipo = tipoDaColuna(m.x, montantes, largura);
    if (i === colunas.length - 1) return { ...m, tipo: 'S' };
    return { ...m, tipo: tipo === 'S' ? 'V' : tipo };
  });
}

const comMargens = (
  base: Base,
  margens: readonly Margem[],
  largura: number,
): GeometriaDaPagina => ({
  ...base,
  margens,
  colunas: colunasDe(margens, base.montantesDoCabecalho, largura),
});

/**
 * ⚠️ A geometria da tabela numa página: pelo primeiro cabeçalho (os repetidos saltam-se); sem
 * cabeçalho, a da página anterior (a começar na primeira linha, e com as margens dela se esta página
 * não tiver números); na 1.ª página sem cabeçalho, deduzida das linhas «data … valor». Devolve
 * `null` se não houver tabela. Não usa as margens do extrato todo: isso é o `geometriasDoExtrato`.
 */
export function geometriaDaPagina(
  pagina: PaginaLida,
  anterior?: GeometriaDaPagina | null,
): GeometriaDaPagina | null {
  const [primeiro, ...repetidos] = encontrarCabecalhos(pagina.linhas);
  let base: Base | null;
  let margensDaAnterior: readonly Margem[] = [];
  if (primeiro) {
    base = baseDoCabecalho([primeiro, ...repetidos]);
  } else if (anterior) {
    // As margens e as colunas da anterior também vêm, mas o `comMargens` substitui-as.
    base = { ...anterior, primeiraLinha: 0, linhasASaltar: [] };
    margensDaAnterior = anterior.margens;
  } else {
    base = baseInferida(pagina);
  }
  if (!base) return null;
  const margens = margensDaPagina(pagina, base);
  return comMargens(base, margens.length > 0 ? margens : margensDaAnterior, pagina.largura);
}

/**
 * ⚠️ A geometria de cada página do extrato (`null` nas páginas sem tabela): cada página usa a última
 * geometria encontrada antes dela; no fim, as páginas com menos de 2 margens passam a usar as margens
 * do extrato todo, se este tiver pelo menos 2 com 3 números ou mais.
 */
export function geometriasDoExtrato(paginas: readonly PaginaLida[]): (GeometriaDaPagina | null)[] {
  const [primeira] = paginas;
  if (!primeira) return [];
  const geometrias: (GeometriaDaPagina | null)[] = [];
  let anterior: GeometriaDaPagina | null = null;
  for (const pagina of paginas) {
    const geometria = geometriaDaPagina(pagina, anterior);
    geometrias.push(geometria);
    anterior = geometria ?? anterior;
  }
  const doExtrato = agruparMargens(
    geometrias.flatMap(
      (g) => g?.margens.flatMap((m) => Array.from({ length: m.numeros }, () => m.x)) ?? [],
    ),
    primeira.largura * GEOMETRIA_EXTRATO.toleranciaDasColunas,
    GEOMETRIA_EXTRATO.numerosPorColunaNoExtrato,
  );
  if (doExtrato.length < GEOMETRIA_EXTRATO.colunasMinimasNaPagina) return geometrias;
  return geometrias.map((g, i) =>
    g && g.margens.length < GEOMETRIA_EXTRATO.colunasMinimasNaPagina
      ? comMargens(g, doExtrato, paginas[i]?.largura ?? primeira.largura)
      : g,
  );
}
