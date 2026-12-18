// Portado da app Gabinete 1.10.30: app/parser.js (HDR, findHeaders, inferGeo, clusterEdges e, em
// parse0, a geometria de cada página, as margens do extrato todo e os tipos das colunas). Mudanças:
// funções puras separadas, que devolvem objetos novos em vez de escrever nas páginas; tolerâncias,
// limites e palavras do cabeçalho com nome, num só objeto congelado; tipos readonly; as colunas das
// datas só existem as duas juntas (é só assim que a app as usa, no resolveDates); a expressão das
// palavras da data de lançamento junta as três da app numa só (o corte do ponto no fim não fazia
// nada). A regra fica igual, mais uma regra nova (⚠️ decisão do dono, 2026-12-14, #180; a app
// perdia o 1.º movimento): com uma só margem, a do saldo (debaixo do título «Saldo»), os montantes
// (lidos com dúvidas) não fizeram margem, e as colunas deles vêm dos títulos de montante do cabeçalho
// à esquerda do saldo («Débito», «Crédito», «Valor»…), na margem dos números duvidosos debaixo de
// cada um, sem os traços das células vazias (ou no fim do título); sem esses títulos, fica como na app.
// E outra (⚠️ decisão do dono, 2026-12-18, #196; a app perdia o débito duvidoso de uma página que não
// tinha a margem dele, mas passava às margens do extrato todo): quando uma página passa às margens do
// extrato todo, juntam-se as colunas dos títulos de montante dela sem uma coluna perto (que não são o
// título mais próximo de nenhuma coluna, até 8 % de W) e com números duvidosos debaixo, na margem
// deles, que só recebem os números duvidosos (os legíveis vão para as outras colunas, como na app);
// sem esses títulos, fica como na app. Nas duas regras, a coluna de um título a até 2 % de W de
// outra coluna (também de outro título: fica a primeira) é a mesma, e não se junta (as condições dos
// números duvidosos, dos 2 % e só dos duvidosos vêm da revisão do PR do #196, para não mudar o que
// hoje se lê).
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
  /** ⚠️ A coluna de um título com as margens do extrato todo (#196) só recebe os duvidosos. */
  readonly soDuvidosos?: true;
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
  /**
   * As colunas de montantes, da esquerda para a direita; a última é sempre o saldo (S). As que vêm
   * dos títulos do cabeçalho (#180, #196) não contam números (`numeros` 0).
   */
  readonly colunas: readonly Coluna[];
}

type Base = Omit<GeometriaDaPagina, 'margens' | 'colunas'>;

const nomeDe = (texto: string): string => normalizarTexto(texto).replace(/[:|]/g, '');

/** O x do meio de uma caixa. */
export const centro = (caixa: Caixa): number => (caixa.x0 + caixa.x1) / 2;

/** O tipo de uma palavra de montante do cabeçalho. */
function tipoDoTitulo(nome: string): TipoDeColuna {
  if (PALAVRAS.debito.test(nome)) return 'D';
  if (PALAVRAS.credito.test(nome)) return 'C';
  return PALAVRAS.saldo.test(nome) ? 'S' : 'V';
}

/** Débito, crédito ou saldo (o valor não tem lado). */
const temLado = (nome: string): boolean => tipoDoTitulo(nome) !== 'V';

const abreCabecalho = (nome: string): boolean =>
  PALAVRAS.descritivo.test(nome) || temLado(nome) || PALAVRAS.comecaPorData.test(nome);

/** As linhas do possível cabeçalho que começa em `primeira`; uma linha de dados acaba o grupo. */
function grupoDoCabecalho(linhas: readonly Linha[], i: number, primeira: Linha): Linha[] {
  const grupo: Linha[] = [];
  for (const linha of linhas.slice(i, i + GEOMETRIA_EXTRATO.linhasDoCabecalho)) {
    if (linha.y0 - primeira.y0 >= primeira.altura * GEOMETRIA_EXTRATO.distanciaNoCabecalho) break;
    if (linha !== primeira && /\d[.,/-]\d/.test(linha.texto)) break;
    grupo.push(linha);
  }
  return grupo;
}

function cabecalhoEm(linhas: readonly Linha[], i: number): Cabecalho | null {
  const primeira = linhas[i];
  if (!primeira?.palavras.some((p) => abreCabecalho(nomeDe(p.texto)))) return null;
  const grupo = grupoDoCabecalho(linhas, i, primeira);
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

/** A geometria do primeiro cabeçalho; todos (com os repetidos mais abaixo) saltam-se. */
function baseDoCabecalho(cabecalho: Cabecalho, cabecalhos: readonly Cabecalho[]): Base {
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
    linhasASaltar: cabecalhos.flatMap((c) =>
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
    if (!data || !seguinte) return [];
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

/**
 * ⚠️ As margens direitas dos números da tabela, à direita do descritivo, e o fim dos números que não
 * contam para elas (lidos com dúvidas: as colunas pelos títulos do cabeçalho, #180, ficam lá).
 */
function margensDaPagina(
  pagina: PaginaLida,
  base: Base,
): { margens: Margem[]; duvidosos: number[] } {
  const { largura } = pagina;
  const xMinimo = base.descritivoX + largura * GEOMETRIA_EXTRATO.margemDepoisDoDescritivo;
  const numeros = pagina.linhas
    .slice(base.primeiraLinha)
    .flatMap((l) => numerosDaLinha(l.palavras, xMinimo));
  const conta = (n: { confianca: number }): boolean =>
    n.confianca === GEOMETRIA_EXTRATO.confiancaDasMargens;
  const xs = numeros.filter(conta).map((n) => n.x1);
  // Os traços (o zero de uma célula vazia) não são montantes: não dizem onde acaba a coluna.
  const duvidosos = numeros.filter((n) => !conta(n) && !n.traco).map((n) => n.x1);
  const { poucos, muitos } = GEOMETRIA_EXTRATO.numerosPorColuna;
  const minimo = xs.length < GEOMETRIA_EXTRATO.muitosNumerosNaPagina ? poucos : muitos;
  const margens = agruparMargens(xs, largura * GEOMETRIA_EXTRATO.toleranciaDasColunas, minimo);
  return { margens, duvidosos };
}

/** A palavra de montante do cabeçalho mais próxima de `x` (do fim ou do meio), até 8 % de W. */
function tituloMaisProximo(
  x: number,
  montantes: readonly PalavraDoCabecalho[],
  largura: number,
): PalavraDoCabecalho | undefined {
  let maisProxima: PalavraDoCabecalho | undefined;
  let distancia = Number.POSITIVE_INFINITY;
  for (const palavra of montantes) {
    const d = Math.min(Math.abs(palavra.caixa.x1 - x), Math.abs(centro(palavra.caixa) - x));
    if (d < distancia) {
      distancia = d;
      maisProxima = palavra;
    }
  }
  return distancia < largura * GEOMETRIA_EXTRATO.distanciaAoCabecalho ? maisProxima : undefined;
}

/** ⚠️ O tipo pela palavra de montante do cabeçalho mais próxima (do fim ou do meio), até 8 % de W. */
export function tipoDaColuna(
  x: number,
  montantes: readonly PalavraDoCabecalho[],
  largura: number,
): TipoDeColuna {
  const titulo = tituloMaisProximo(x, montantes, largura);
  return titulo ? tipoDoTitulo(titulo.nome) : 'V';
}

/**
 * A mediana superior do fim dos números duvidosos debaixo de um título (com um número par, a de cima,
 * como nas margens); `undefined` sem nenhum.
 */
function xDosDuvidosos(
  titulo: PalavraDoCabecalho,
  duvidosos: readonly number[],
  montantes: readonly PalavraDoCabecalho[],
  largura: number,
): number | undefined {
  const debaixo = duvidosos
    .filter((x) => tituloMaisProximo(x, montantes, largura) === titulo)
    .toSorted((a, b) => a - b);
  return debaixo[Math.floor(debaixo.length / 2)];
}

/**
 * ⚠️ Junta às colunas as dos títulos de montante do cabeçalho à esquerda do saldo (a última coluna)
 * que não têm uma coluna perto, ou seja, que não são o título mais próximo de nenhuma (até 8 % de W,
 * como no tipo das colunas; #196). Ficam sem números contados, na mediana superior do fim dos
 * números duvidosos debaixo de cada título (o título mais próximo, até 8 % de W; os traços das
 * células vazias não contam) ou, sem eles e com `noFimDoTitulo` (#180), no fim do título; sem eles e
 * sem `noFimDoTitulo` (#196), o título não dá coluna. Uma coluna de título a até 2 % de W de outra
 * coluna (também de outro título, já junta: fica a primeira, pela ordem do cabeçalho) é a mesma (a
 * tolerância das margens), e não se junta.
 */
function comColunasDosTitulos(
  colunas: readonly Coluna[],
  montantes: readonly PalavraDoCabecalho[],
  largura: number,
  { duvidosos, noFimDoTitulo }: { duvidosos: readonly number[]; noFimDoTitulo: boolean },
): readonly Coluna[] {
  const saldo = colunas.at(-1);
  if (!saldo) return colunas;
  const comColuna = new Set(colunas.map((c) => tituloMaisProximo(c.x, montantes, largura)));
  const tolerancia = largura * GEOMETRIA_EXTRATO.toleranciaDasColunas;
  const juntas = [...colunas];
  for (const p of montantes) {
    const tipo = tipoDoTitulo(p.nome);
    if (tipo === 'S' || comColuna.has(p)) continue;
    const x =
      xDosDuvidosos(p, duvidosos, montantes, largura) ?? (noFimDoTitulo ? p.caixa.x1 : undefined);
    // Também contra as dos títulos já juntas: a até 2 % de W, fica a primeira.
    if (x !== undefined && x < saldo.x && juntas.every((c) => Math.abs(c.x - x) > tolerancia)) {
      juntas.push({ x, numeros: 0, tipo });
    }
  }
  return juntas.sort((a, b) => a.x - b.x);
}

/**
 * ⚠️ As colunas: as margens com números suficientes, com o tipo pelo cabeçalho. A mais à direita é
 * sempre o saldo, e outra marcada S passa a V (por isso só se leem extratos com coluna de saldo). Com
 * uma só margem, a do saldo (debaixo do título «Saldo»), os montantes não fizeram margem (lidos com
 * dúvidas, #180): juntam-se as colunas dos títulos (`comColunasDosTitulos`). Senão (também quando
 * há margens dos montantes, mas com poucos números para serem colunas), ficam como estão.
 */
function colunasDe(
  margens: readonly Margem[],
  montantes: readonly PalavraDoCabecalho[],
  largura: number,
  duvidosos: readonly number[],
): readonly Coluna[] {
  const maior = Math.max(...margens.map((m) => m.numeros));
  const { poucos, muitos } = GEOMETRIA_EXTRATO.numerosPorColuna;
  const minimo = Math.max(
    maior < GEOMETRIA_EXTRATO.colunaMaiorGrande ? poucos : muitos,
    maior * GEOMETRIA_EXTRATO.fracaoDaColunaMaior,
  );
  const colunas = margens.filter((m) => m.numeros >= minimo);
  const tipadas = colunas.map((m, i): Coluna => {
    if (i === colunas.length - 1) return { ...m, tipo: 'S' };
    const tipo = tipoDaColuna(m.x, montantes, largura);
    return { ...m, tipo: tipo === 'S' ? 'V' : tipo };
  });
  const [saldo] = tipadas;
  const soOSaldo =
    margens.length === 1 && saldo && tipoDaColuna(saldo.x, montantes, largura) === 'S';
  return soOSaldo
    ? comColunasDosTitulos(tipadas, montantes, largura, { duvidosos, noFimDoTitulo: true })
    : tipadas;
}

/** A geometria com estas margens; `duvidosos`, o fim dos números que não contam para elas (#180). */
const comMargens = (
  base: Base,
  margens: readonly Margem[],
  largura: number,
  duvidosos: readonly number[],
): GeometriaDaPagina => ({
  ...base,
  margens,
  colunas: colunasDe(margens, base.montantesDoCabecalho, largura, duvidosos),
});

/** A geometria de uma página e o fim dos números duvidosos dela (#196: o extrato todo usa-os). */
interface PaginaComDuvidosos {
  readonly geometria: GeometriaDaPagina;
  readonly duvidosos: readonly number[];
}

function geometriaComDuvidosos(
  pagina: PaginaLida,
  anterior?: GeometriaDaPagina | null,
): PaginaComDuvidosos | null {
  const cabecalhos = encontrarCabecalhos(pagina.linhas);
  const [primeiro] = cabecalhos;
  // Da anterior vêm também as margens e as colunas, que o `comMargens` substitui.
  const base = primeiro
    ? baseDoCabecalho(primeiro, cabecalhos)
    : anterior
      ? { ...anterior, primeiraLinha: 0, linhasASaltar: [] }
      : baseInferida(pagina);
  if (!base) return null;
  const { margens, duvidosos } = margensDaPagina(pagina, base);
  const margensDaAnterior = primeiro ? [] : (anterior?.margens ?? []);
  const usadas = margens.length > 0 ? margens : margensDaAnterior;
  return { geometria: comMargens(base, usadas, pagina.largura, duvidosos), duvidosos };
}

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
  return geometriaComDuvidosos(pagina, anterior)?.geometria ?? null;
}

/**
 * ⚠️ A geometria de cada página do extrato (`null` nas páginas sem tabela): cada página usa a última
 * geometria encontrada antes dela; no fim, as páginas com menos de 2 margens passam a usar as margens
 * do extrato todo, se este tiver pelo menos 2 com 3 números ou mais, mais as colunas dos títulos de
 * montante da página sem uma coluna perto e com números duvidosos debaixo (`comColunasDosTitulos`,
 * #196), que só recebem esses números (`soDuvidosos`).
 */
export function geometriasDoExtrato(paginas: readonly PaginaLida[]): (GeometriaDaPagina | null)[] {
  const [primeira] = paginas;
  if (!primeira) return [];
  const lidas: (PaginaComDuvidosos | null)[] = [];
  let anterior: GeometriaDaPagina | null = null;
  for (const pagina of paginas) {
    const lida = geometriaComDuvidosos(pagina, anterior);
    lidas.push(lida);
    anterior = lida?.geometria ?? anterior;
  }
  const geometrias = lidas.map((l) => l?.geometria ?? null);
  const doExtrato = agruparMargens(
    geometrias.flatMap(
      (g) => g?.margens.flatMap((m) => Array.from({ length: m.numeros }, () => m.x)) ?? [],
    ),
    primeira.largura * GEOMETRIA_EXTRATO.toleranciaDasColunas,
    GEOMETRIA_EXTRATO.numerosPorColunaNoExtrato,
  );
  if (doExtrato.length < GEOMETRIA_EXTRATO.colunasMinimasNaPagina) return geometrias;
  return lidas.map((lida, i) => {
    if (!lida || lida.geometria.margens.length >= GEOMETRIA_EXTRATO.colunasMinimasNaPagina) {
      return lida?.geometria ?? null;
    }
    const { geometria, duvidosos } = lida;
    const largura = paginas[i]?.largura ?? primeira.largura;
    const comExtrato = comMargens(geometria, doExtrato, largura, duvidosos);
    const { montantesDoCabecalho } = geometria;
    return {
      ...comExtrato,
      colunas: comColunasDosTitulos(comExtrato.colunas, montantesDoCabecalho, largura, {
        duvidosos,
        noFimDoTitulo: false,
      }).map((c) => (comExtrato.colunas.includes(c) ? c : { ...c, soDuvidosos: true })),
    };
  });
}
