// Portado da app Gabinete 1.10.30: app/parser.js (em parse0, o ciclo «percorrer linhas»; finish;
// LABEL; cleanDesc). Mudanças: o modo de conta corrente por argumento, em vez da variável global
// LEDGER; sem alterar as páginas nem as geometrias recebidas (o início do descritivo aprendido fica
// numa variável da página); dinheiro em `Cents`; tolerâncias e expressões com nome, num só objeto
// congelado; saem o `g.noBalance` (nunca se lia), a condição sempre verdadeira do `near` e a do
// descritivo sem datas (já garantida pelo início do descritivo); os rótulos das páginas sem tabela,
// que a app guardava sem valor e depois deitava fora, não se guardam; a linha do meio de uma linha
// partida entra no texto bruto (a app só a punha no descritivo; #143). Desvios (erros da app;
// decisão do dono, 2026-12-11, PR #140): no empate do montante entre dois positivos (diferentes de
// zero, porque o valor se lê sem sinal), fica a coluna mais à esquerda, e não a primeira pela ordem
// das chaves de um objeto (entre zeros, e no saldo, fica a ordem da app); um movimento sem data
// cujo anterior está noutra página só se aceita se essa for a página logo anterior, e não outra
// qualquer (com o anterior na mesma página, basta estar perto dele; aceite, fica um movimento
// próprio, sem data, e não se junta ao anterior). Os dois desvios ficam ⚠️ por validar com o
// gabinete. Regra nova (#196): os números lidos com confiança 1 não vão para as colunas dos títulos
// juntas com as margens do extrato todo (`soDuvidosos`). O resto da regra fica igual.
//
// O terceiro passo do leitor de extratos em PDF (#79): com a tabela de cada página conhecida (#78),
// percorrem-se as linhas e montam-se os movimentos brutos (ainda com as datas por resolver e sem
// confrontar os saldos), os rótulos de saldo e os totais.

import { cents, type Cents } from '@bate-certo/dinheiro';
import { normalizarTexto, type LadoMovimento, type PosicaoNaPagina } from '@bate-certo/dominio';

import { lerDataExtrato, type DataNaLinha, type LinhaComDatas } from './datas.ts';
import { centro, type Coluna, type GeometriaDaPagina, type TipoDeColuna } from './geometria.ts';
import type { Linha, PaginaLida } from './linhas.ts';
import {
  numerosDaLinha,
  type MontanteExtrato,
  type NumeroDaLinha,
  type OpcoesMontante,
} from './montantes.ts';

/**
 * ⚠️ Expressões e tolerâncias provisórias da leitura das linhas, copiadas da app Gabinete 1.10.30
 * (app/parser.js: parse0, LABEL e cleanDesc). As frações são da largura da página (W) ou da altura
 * da linha; as folgas em píxeis estão ditas. As expressões dos rótulos leem o texto da linha sem
 * acentos e em maiúsculas.
 */
export const LEITURA_MOVIMENTOS = Object.freeze({
  rotulos: Object.freeze({
    /** Saldo de abertura (também «SALDO EM <data>» e «SALDO A TRANSPORTAR»). */
    abertura:
      /SALDO\s+(INICIAL|ANTERIOR)|^\W*TRANSPORTE\b|SALDO\s+EM\s+\d|SALDO\s+A\s+TRANSPORTAR|SALDO\s+DE\s+ABERTURA|^\W*ACUMULADOS?(\s+ANTERIOR(ES)?)?\b/,
    /** Saldo de fecho. */
    fecho:
      /SALDO\s+(FINAL|ACTUAL|ATUAL|CONTABILISTICO)|SALDO\s+EM\s+\d|SALDO\s+CONTABILISTICO\s+FINAL/,
    transporte: /A\s*TRANSPORTAR|TRANSPORTE/,
    /** O saldo disponível, autorizado ou cativo não é o da conta: nunca conta. */
    disponivel: /DISPONIVEL|AUTORIZADO|CATIVO/,
    /** Um rótulo de fim: depois de movimentos (e se não for disponível), a leitura para. */
    fim: /SALDO\s+(FINAL|ACTUAL|ATUAL)|SALDO\s+CONTABILISTICO\b(?!.*ABERTURA)/,
    /** Uma linha que começa por uma data só é rótulo com uma destas expressões. */
    comecaPorData: /^\W*\d{1,4}[-/.]\d{1,2}/,
    saldoComData: /SALDO\s+(ANTERIOR|INICIAL|FINAL|ACTUAL|ATUAL|CONTABILISTICO)/,
    /** A linha dos totais (só depois do 1.º movimento). */
    totais: /^\W{0,3}\w?\W{0,3}(TOTA(L|IS)|MOVIMENTOS\s+(DO\s+PERIODO|ACUMULADOS))\b/,
  }),
  /** O texto do rótulo do saldo inicial implícito (uma linha só com o saldo). */
  rotuloImplicito: 'SALDO INICIAL (IMPLICITO)',
  /** Os números dos rótulos e dos totais: à direita de 35 % de W… */
  numerosDosRotulos: 0.35,
  /** … e com confiança 0,6 ou mais. */
  confiancaDosRotulos: 0.6,
  /** Um número vai para a coluna mais próxima (pela margem direita) se estiver a até 2,5 % de W… */
  toleranciaDaColuna: 0.025,
  /** … ou a até 1,6 vezes isso (4 % de W), se for lido com confiança 1. */
  fatorComConfiancaTotal: 1.6,
  /** Só se leem os números à direita do maior: a coluna mais à esquerda − 16 % de W… */
  antesDaPrimeiraColuna: 0.16,
  /** … e o início do descritivo + 5 % de W. */
  depoisDoDescritivo: 0.05,
  /** A zona das datas acaba 2 px antes do descritivo… */
  folgaDaZonaDasDatas: 2,
  /** … mas, enquanto não houver datas, procura-se até 2 % de W depois. */
  alemDaZonaDasDatas: 0.02,
  /** Numa linha sem números, o descritivo acaba 10 % de W depois do limite dos números. */
  fimDoDescritivoSemNumeros: 0.1,
  /** Sem datas, o descritivo começa 1 % de W antes do início do descritivo. */
  antesDoDescritivo: 0.01,
  /** As palavras do descritivo acabam até 2 px depois do primeiro número. */
  folgaDoFimDoDescritivo: 2,
  /** As palavras da continuação começam até 2 % de W antes do início do descritivo. */
  continuacaoAntesDoDescritivo: 0.02,
  /** Linha partida: os valores completam o movimento em curso a menos de 2,8 × altura. */
  linhaPartida: 2.8,
  /** Movimento sem data: a menos de 3,5 × altura do anterior, na mesma página… */
  movimentoSemData: 3.5,
  /** … ou, na página logo a seguir, até à linha 2 da tabela (as 3 primeiras, a contar do zero). */
  linhasNoTopoDaPagina: 2,
  /** Continuação do descritivo: a menos de 1,3 × altura do fundo do movimento… */
  continuacao: 1.3,
  /** … e com o topo a mais de 0,5 × altura acima dele. */
  continuacaoAcima: 0.5,
  /** Duas letras seguidas: a linha tem texto. */
  letras: /[A-Za-zÀ-ÿ]{2}/,
  /** Um separador de data sozinho na zona das datas: lixo do OCR (para as estatísticas). */
  lixoNasDatas: /^[-/.]$/,
  /** A limpeza do descritivo: a pontuação no início e no fim, «EUR» no fim e «|» ou «!» soltos… */
  pontuacaoNoInicio: /^[\s|!:;,.'"`´~\-_=«»“”*]+/,
  pontuacaoNoFim: /[\s|!:;,'"`´~_=«»“”*]+$/,
  moedaNoFim: /\s+EUR$/i,
  separadoresSoltos: /\s[|!]\s/g,
  /** … e os erros de OCR conhecidos no início, por esta ordem. */
  correcoesDoDescritivo: Object.freeze([
    Object.freeze([/^TRE\b/, 'TRF'] as const),
    Object.freeze([/^TRE\./, 'TRF.'] as const),
    Object.freeze([/^TRF\.? P\/[0O]{1,2}\b/, 'TRF. P/O'] as const),
    Object.freeze([/^TRECR\b/, 'TRFCR'] as const),
  ]),
});

const L = LEITURA_MOVIMENTOS;
const ROTULOS = L.rotulos;

/** Um montante lido numa coluna: o valor, a confiança da leitura e a do OCR (de 0 a 1). */
export interface ValorLido {
  readonly valor: Cents;
  readonly confianca: number;
  readonly qualidade: number;
}

/** Um movimento como se leu, antes de resolver as datas e de confrontar os saldos. */
export interface MovimentoBruto extends LinhaComDatas {
  readonly descritivo: string;
  /** O montante sem sinal: o positivo de maior confiança; o sentido está no `lado`. */
  readonly montante: ValorLido | null;
  /** Pela coluna (D ou C, trocados em conta corrente) ou, sem ela, pelo sinal; `null` se não diz. */
  readonly lado: LadoMovimento | null;
  /** O saldo depois do movimento, com sinal. */
  readonly saldo: ValorLido | null;
  readonly posicao: PosicaoNaPagina;
  /**
   * O texto das linhas do movimento, separadas por « / » (⚠️ como na app, sem as continuações que
   * chegam depois de o movimento fechar).
   */
  readonly textoBruto: string;
  /** Sem data legível: montado de uma linha perto do movimento anterior. */
  readonly semData: boolean;
}

/** Uma linha com um rótulo de saldo (abertura, fecho, transporte…) e o último número dela. */
export interface RotuloDeSaldo {
  /** O texto da linha, sem acentos e em maiúsculas. */
  readonly texto: string;
  /** Com sinal. */
  readonly valor: Cents;
  readonly depoisDeMovimentos: boolean;
  /** Quantos movimentos se leram antes deste rótulo. */
  readonly movimentosAntes: number;
  readonly confianca: number;
}

/** Os totais a débito e a crédito da linha de totais, sem sinal. */
export interface TotaisDoExtrato {
  readonly debito: Cents;
  readonly credito: Cents;
}

/** Para a qualidade da leitura (o ticket seguinte): as linhas com números e as com lixo nas datas. */
export interface EstatisticasDaLeitura {
  readonly linhasComNumeros: number;
  /** Com um separador sozinho na zona das datas e menos de 2 datas. */
  readonly linhasComLixoNasDatas: number;
}

export interface LinhasDoExtrato {
  readonly movimentos: readonly MovimentoBruto[];
  readonly rotulos: readonly RotuloDeSaldo[];
  /** Os da primeira linha de totais com 2 números, ou `null`. */
  readonly totais: TotaisDoExtrato | null;
  readonly estatisticas: EstatisticasDaLeitura;
}

/**
 * ⚠️ Limpa um descritivo lido: um só espaço entre palavras; sem pontuação nas pontas (no fim, o
 * ponto e o traço ficam); sem «EUR» no fim; sem «|» nem «!» soltos; e corrige os erros de OCR
 * conhecidos no início («TRE» → «TRF», «TRF P/0» → «TRF. P/O», «TRECR» → «TRFCR»).
 */
export function limparDescritivo(texto: string): string {
  const limpo = texto
    .replace(/\s+/g, ' ')
    .replace(L.pontuacaoNoInicio, '')
    .replace(L.pontuacaoNoFim, '')
    .replace(L.moedaNoFim, '');
  return L.correcoesDoDescritivo
    .reduce((t, [expressao, correcao]) => t.replace(expressao, correcao), limpo)
    .replace(L.separadoresSoltos, ' ')
    .trim();
}

/** Um número já na sua coluna: o tipo e o x da coluna (para o desempate do montante). */
type NumeroNaColuna = NumeroDaLinha & { readonly tipo: TipoDeColuna; readonly colunaX: number };

type DataComFim = DataNaLinha & { readonly x1: number };

/** O movimento que se está a montar. */
interface EmCurso {
  readonly datas: readonly DataComFim[];
  readonly descritivo: string[];
  montantes: readonly NumeroNaColuna[];
  saldo: NumeroNaColuna | undefined;
  readonly colunasDasDatas: LinhaComDatas['colunasDasDatas'];
  readonly pagina: number;
  readonly topo: number;
  fundo: number;
  /** O fundo da última linha do descritivo (a referência das linhas partidas). */
  ultimoY: number;
  readonly bruto: string[];
  readonly semData: boolean;
}

interface Estado {
  readonly opcoes: OpcoesMontante;
  readonly movimentos: MovimentoBruto[];
  readonly rotulos: RotuloDeSaldo[];
  totais: TotaisDoExtrato | null;
  readonly estatisticas: { linhasComNumeros: number; linhasComLixoNasDatas: number };
  emCurso: EmCurso | null;
  parou: boolean;
}

/** A página que se está a ler, com o início do descritivo aprendido nas linhas completas. */
interface PaginaEmLeitura {
  readonly pagina: PaginaLida;
  readonly geometria: GeometriaDaPagina;
  /** A coluna mais à esquerda − 16 % de W. */
  readonly maisAEsquerda: number;
  /** Só se leem os números que acabam depois deste x. */
  readonly xMinimo: number;
  inicioDoDescritivo: number;
}

/** Uma linha da tabela, já com os números nas colunas, as datas e o descritivo. */
interface LinhaDaTabela {
  readonly linha: Linha;
  readonly indice: number;
  readonly datas: readonly DataComFim[];
  readonly nasColunas: readonly NumeroNaColuna[];
  readonly montantes: readonly NumeroNaColuna[];
  readonly saldo: NumeroNaColuna | undefined;
  readonly descritivo: string;
  readonly temLetras: boolean;
  readonly inicioDoDescritivo: number;
  readonly fimDoDescritivo: number;
}

const comSinal = (n: MontanteExtrato): Cents => (n.sinal < 0 ? cents(0 - n.valor) : n.valor);

const valorLido = (n: NumeroDaLinha, valor: Cents): ValorLido => ({
  valor,
  confianca: n.confianca,
  qualidade: n.qualidade,
});

/** ⚠️ Pela coluna (em conta corrente, o D e o C trocam) ou, numa coluna sem lado, pelo sinal. */
function ladoDe(n: NumeroNaColuna, opcoes: OpcoesMontante): LadoMovimento | null {
  const trocado = opcoes.modo === 'contaCorrente';
  if (n.tipo === 'D') return trocado ? 'C' : 'D';
  if (n.tipo === 'C') return trocado ? 'D' : 'C';
  if (n.sinal === 0) return null;
  return n.sinal < 0 ? 'D' : 'C';
}

/** Fecha o movimento em curso: sem montante nem saldo, descarta-se. */
function fechar(estado: Estado): void {
  const c = estado.emCurso;
  estado.emCurso = null;
  if (!c || (c.montantes.length === 0 && !c.saldo)) return;
  // O positivo (o valor lê-se sem sinal: diferente de zero) de maior confiança; no empate entre dois
  // positivos, o da coluna mais à esquerda (ver o cabeçalho). Entre zeros, fica a ordem da app (a do
  // `porColuna`), porque a ordenação é estável.
  const [montante] = c.montantes.toSorted(
    (a, b) =>
      (b.valor > 0 ? 1 : 0) - (a.valor > 0 ? 1 : 0) ||
      b.confianca - a.confianca ||
      (a.valor > 0 ? a.colunaX - b.colunaX : 0),
  );
  estado.movimentos.push({
    datas: c.datas.map(({ data, x }) => ({ data, x })),
    ...(c.colunasDasDatas && { colunasDasDatas: c.colunasDasDatas }),
    descritivo: limparDescritivo(c.descritivo.join(' ')),
    montante: montante ? valorLido(montante, montante.valor) : null,
    lado: montante ? ladoDe(montante, estado.opcoes) : null,
    saldo: c.saldo ? valorLido(c.saldo, comSinal(c.saldo)) : null,
    posicao: { pagina: c.pagina, topo: c.topo, fundo: c.fundo },
    textoBruto: c.bruto.join(' / '),
    semData: c.semData,
  });
}

/** Os números dos rótulos e dos totais: à direita de 35 % de W, com confiança 0,6 ou mais. */
const numerosDoRotulo = (linha: Linha, largura: number, opcoes: OpcoesMontante): NumeroDaLinha[] =>
  numerosDaLinha(linha.palavras, largura * L.numerosDosRotulos, opcoes).filter(
    (n) => n.confianca >= L.confiancaDosRotulos,
  );

/** ⚠️ A linha de totais (depois do 1.º movimento): os 2 primeiros números, só da 1.ª vez. */
function lerTotais(estado: Estado, linha: Linha, texto: string, largura: number): boolean {
  if (!ROTULOS.totais.test(texto) || estado.movimentos.length === 0) return false;
  const numeros = numerosDoRotulo(linha, largura, estado.opcoes).filter((n) => !n.traco);
  const [debito, credito] = numeros;
  if (debito && credito && !estado.totais) {
    estado.totais = { debito: debito.valor, credito: credito.valor };
  }
  fechar(estado);
  return true;
}

const eRotulo = (texto: string): boolean =>
  (ROTULOS.abertura.test(texto) || ROTULOS.fecho.test(texto) || ROTULOS.transporte.test(texto)) &&
  (!ROTULOS.comecaPorData.test(texto) || ROTULOS.saldoComData.test(texto));

/** ⚠️ Um rótulo de saldo: guarda o último número; um rótulo de fim depois de movimentos para. */
function lerRotulo(estado: Estado, linha: Linha, texto: string, largura: number): boolean {
  if (!eRotulo(texto)) return false;
  const ultimo = numerosDoRotulo(linha, largura, estado.opcoes).at(-1);
  const depoisDeMovimentos = estado.movimentos.length > 0;
  if (ultimo) {
    estado.rotulos.push({
      texto,
      valor: comSinal(ultimo),
      depoisDeMovimentos,
      movimentosAntes: estado.movimentos.length,
      confianca: ultimo.confianca,
    });
  }
  if (ROTULOS.fim.test(texto) && depoisDeMovimentos && !ROTULOS.disponivel.test(texto)) {
    estado.parou = true;
  }
  fechar(estado);
  return true;
}

/** Um x é uma chave de índice num objeto de JavaScript (as que vêm primeiro, por ordem). */
const eIndice = (x: number): boolean => Number.isInteger(x) && x >= 0 && x < 2 ** 32 - 1;

/**
 * ⚠️ Cada número vai para a coluna mais próxima (`colunas` nunca vem vazia; as `soDuvidosos`, #196,
 * só para os lidos com dúvidas), até à tolerância, e em
 * cada coluna fica o de maior confiança, com o tipo e o x da coluna. A ordem é a do objeto da app,
 * com a chave no x da coluna: primeiro as colunas com o x inteiro, por ordem, e depois as outras pela
 * ordem em que receberam o primeiro número. Conta no saldo (a primeira coluna S) e no montante, no
 * empate entre zeros.
 */
function porColuna(
  numeros: readonly NumeroDaLinha[],
  colunas: readonly Coluna[],
  largura: number,
): NumeroNaColuna[] {
  const tolerancia = largura * L.toleranciaDaColuna;
  const colocados = new Map<Coluna, NumeroNaColuna>();
  for (const numero of numeros) {
    // ⚠️ As colunas dos títulos com as margens do extrato todo só recebem os duvidosos (#196).
    const candidatas = numero.confianca === 1 ? colunas.filter((c) => !c.soDuvidosos) : colunas;
    // No empate, fica a primeira coluna.
    const maisProxima = candidatas.reduce((a, b) =>
      Math.abs(numero.x1 - b.x) < Math.abs(numero.x1 - a.x) ? b : a,
    );
    const distancia = Math.abs(numero.x1 - maisProxima.x);
    const limite = numero.confianca === 1 ? tolerancia * L.fatorComConfiancaTotal : tolerancia;
    const ja = colocados.get(maisProxima);
    if (distancia <= limite && (!ja || ja.confianca < numero.confianca)) {
      colocados.set(maisProxima, { ...numero, tipo: maisProxima.tipo, colunaX: maisProxima.x });
    }
  }
  const entradas = [...colocados];
  return [
    ...entradas.filter(([c]) => eIndice(c.x)).sort(([a], [b]) => a.x - b.x),
    ...entradas.filter(([c]) => !eIndice(c.x)),
  ].map(([, numero]) => numero);
}

/** As datas no início da linha, até ao fim da zona das datas, e o lixo do OCR nessa zona. */
function datasDaLinha(
  linha: Linha,
  fimDaZona: number,
  largura: number,
): { datas: DataComFim[]; lixo: number } {
  const datas: DataComFim[] = [];
  let lixo = 0;
  for (const { texto, caixa } of linha.palavras) {
    const limite = datas.length > 0 ? fimDaZona : fimDaZona + largura * L.alemDaZonaDasDatas;
    if (caixa.x0 >= limite) break;
    const data = lerDataExtrato(texto, { naZonaDasDatas: true });
    if (data) datas.push({ data, x: centro(caixa), x1: caixa.x1 });
    else if (L.lixoNasDatas.test(texto)) lixo++;
  }
  return { datas, lixo };
}

/** Conta a linha nas estatísticas, se tiver números nas colunas. */
function contar(estado: Estado, nasColunas: number, datas: number, lixo: number): void {
  if (nasColunas === 0) return;
  estado.estatisticas.linhasComNumeros++;
  if (lixo > 0 && datas < 2) estado.estatisticas.linhasComLixoNasDatas++;
}

/** As palavras que começam em `desde` ou depois e acabam até 2 px depois de `fimDoDescritivo`. */
const palavrasEntre = (linha: Linha, desde: number, fimDoDescritivo: number): Linha['palavras'] =>
  linha.palavras.filter(
    ({ caixa }) => caixa.x0 >= desde && caixa.x1 <= fimDoDescritivo + L.folgaDoFimDoDescritivo,
  );

/** As palavras do descritivo: entre a última data (ou o início do descritivo) e o primeiro número. */
function palavrasDoDescritivo(
  linha: Linha,
  datas: readonly DataComFim[],
  inicioDoDescritivo: number,
  fimDoDescritivo: number,
  largura: number,
): Linha['palavras'] {
  const ultima = datas.at(-1);
  const desde = ultima ? ultima.x1 + 1 : inicioDoDescritivo - largura * L.antesDoDescritivo;
  return palavrasEntre(linha, desde, fimDoDescritivo);
}

/** ⚠️ Os números nas colunas, as datas e o descritivo de uma linha da tabela. */
function lerLinhaDaTabela(
  estado: Estado,
  emLeitura: PaginaEmLeitura,
  linha: Linha,
  indice: number,
): LinhaDaTabela {
  const { geometria, maisAEsquerda } = emLeitura;
  const { largura } = emLeitura.pagina;
  const numeros = numerosDaLinha(linha.palavras, emLeitura.xMinimo, estado.opcoes);
  const nasColunas = porColuna(numeros, geometria.colunas, largura);
  const inicioDoDescritivo = Math.min(geometria.descritivoX, emLeitura.inicioDoDescritivo);
  const { datas, lixo } = datasDaLinha(linha, inicioDoDescritivo - L.folgaDaZonaDasDatas, largura);
  contar(estado, nasColunas.length, datas.length, lixo);
  const fimDoDescritivo =
    nasColunas.length > 0
      ? Math.min(...nasColunas.map((n) => n.x0))
      : maisAEsquerda + largura * L.fimDoDescritivoSemNumeros;
  const palavras = palavrasDoDescritivo(linha, datas, inicioDoDescritivo, fimDoDescritivo, largura);
  const [primeira] = palavras;
  if (datas.length > 0 && primeira && nasColunas.length > 0) {
    emLeitura.inicioDoDescritivo = Math.min(emLeitura.inicioDoDescritivo, primeira.caixa.x0);
  }
  const descritivo = palavras.map((p) => p.texto).join(' ');
  return {
    linha,
    indice,
    datas,
    nasColunas,
    montantes: nasColunas.filter((n) => n.tipo !== 'S'),
    saldo: nasColunas.find((n) => n.tipo === 'S'),
    descritivo,
    temLetras: L.letras.test(descritivo),
    inicioDoDescritivo,
    fimDoDescritivo,
  };
}

/** ⚠️ Antes de qualquer movimento, uma linha só com o saldo, sem datas nem letras. */
function saldoImplicito(estado: Estado, l: LinhaDaTabela): boolean {
  const { saldo } = l;
  const so =
    !saldo ||
    estado.movimentos.length > 0 ||
    estado.emCurso ||
    l.datas.length > 0 ||
    l.temLetras ||
    l.montantes.some((m) => m.valor !== 0);
  if (so) return false;
  estado.rotulos.push({
    texto: L.rotuloImplicito,
    valor: comSinal(saldo),
    depoisDeMovimentos: false,
    movimentosAntes: 0,
    confianca: saldo.confianca,
  });
  return true;
}

function novoMovimento(
  emLeitura: PaginaEmLeitura,
  l: LinhaDaTabela,
  datas: readonly DataComFim[],
): EmCurso {
  return {
    datas,
    descritivo: [l.descritivo],
    montantes: l.montantes,
    saldo: l.saldo,
    colunasDasDatas: emLeitura.geometria.colunasDasDatas,
    pagina: emLeitura.pagina.numero,
    topo: l.linha.y0,
    fundo: l.linha.y1,
    ultimoY: l.linha.y1,
    bruto: [l.linha.texto],
    semData: datas.length === 0,
  };
}

/**
 * ⚠️ Uma linha com datas (2 ou mais, uma que não seja DDMM sem separador, ou com números) começa um
 * movimento: fechado, se tiver números; em curso (linha partida), se não tiver.
 */
function comecarMovimento(estado: Estado, emLeitura: PaginaEmLeitura, l: LinhaDaTabela): boolean {
  const [primeira] = l.datas;
  if (!primeira) return false;
  const fraca = primeira.data.tipo === 'curta' && primeira.data.fraca;
  if (l.datas.length < 2 && fraca && l.nasColunas.length === 0) return false;
  fechar(estado);
  estado.emCurso = novoMovimento(emLeitura, l, l.datas);
  if (l.nasColunas.length > 0) fechar(estado);
  return true;
}

/**
 * ⚠️ Uma linha com números e sem datas: completa a linha partida em curso, se estiver perto; ou é
 * um movimento sem data, com montante, saldo e letras, perto do movimento anterior.
 */
function lerLinhaSoComNumeros(estado: Estado, emLeitura: PaginaEmLeitura, l: LinhaDaTabela): void {
  const { linha } = l;
  const emCurso = estado.emCurso;
  if (emCurso && linha.y0 - emCurso.ultimoY < linha.altura * L.linhaPartida) {
    emCurso.montantes = l.montantes;
    emCurso.saldo = l.saldo;
    emCurso.descritivo.push(l.descritivo);
    emCurso.bruto.push(linha.texto);
    emCurso.fundo = linha.y1;
    fechar(estado);
    return;
  }
  const anterior = estado.movimentos.at(-1);
  if (!anterior || !l.saldo || l.montantes.length === 0 || !l.temLetras) return;
  const { pagina, fundo } = anterior.posicao;
  // Noutra página, só a logo a seguir (ver o cabeçalho).
  const perto =
    pagina === emLeitura.pagina.numero
      ? linha.y0 - fundo < linha.altura * L.movimentoSemData
      : pagina === emLeitura.pagina.numero - 1 &&
        l.indice - emLeitura.geometria.primeiraLinha <= L.linhasNoTopoDaPagina;
  if (!perto) return;
  fechar(estado);
  estado.emCurso = novoMovimento(emLeitura, l, []);
  fechar(estado);
}

/** O texto da continuação: as palavras da zona do descritivo, se tiver letras. */
function textoDaContinuacao(emLeitura: PaginaEmLeitura, l: LinhaDaTabela): string | null {
  const desde = l.inicioDoDescritivo - emLeitura.pagina.largura * L.continuacaoAntesDoDescritivo;
  const texto = palavrasEntre(l.linha, desde, l.fimDoDescritivo)
    .map((p) => p.texto)
    .join(' ');
  return L.letras.test(texto) ? texto : null;
}

/** O movimento a que a continuação se junta (o em curso ou o anterior, na mesma página). */
function alvoDaContinuacao(
  estado: Estado,
  emLeitura: PaginaEmLeitura,
): { emCurso: EmCurso } | { anterior: MovimentoBruto } | null {
  if (estado.emCurso) return { emCurso: estado.emCurso };
  const anterior = estado.movimentos.at(-1);
  return anterior?.posicao.pagina === emLeitura.pagina.numero ? { anterior } : null;
}

/**
 * ⚠️ Uma linha com letras e sem números, perto do movimento em curso ou do anterior (na mesma
 * página): as palavras da zona do descritivo juntam-se ao descritivo.
 */
function continuarDescritivo(estado: Estado, emLeitura: PaginaEmLeitura, l: LinhaDaTabela): void {
  const { linha } = l;
  const alvo = alvoDaContinuacao(estado, emLeitura);
  if (!alvo) return;
  const ultimoY = 'emCurso' in alvo ? alvo.emCurso.ultimoY : alvo.anterior.posicao.fundo;
  const perto =
    linha.y0 - ultimoY < linha.altura * L.continuacao &&
    linha.y0 > ultimoY - linha.altura * L.continuacaoAcima;
  const texto = perto ? textoDaContinuacao(emLeitura, l) : null;
  if (texto === null) return;
  if ('emCurso' in alvo) {
    alvo.emCurso.descritivo.push(texto);
    alvo.emCurso.bruto.push(linha.texto);
    alvo.emCurso.ultimoY = linha.y1;
    return;
  }
  const { anterior } = alvo;
  estado.movimentos[estado.movimentos.length - 1] = {
    ...anterior,
    descritivo: `${anterior.descritivo} ${limparDescritivo(texto)}`,
    posicao: { ...anterior.posicao, fundo: linha.y1 },
  };
}

/** Uma linha da tabela: saldo implícito, início de movimento, só com números ou continuação. */
function lerLinhaNaTabela(
  estado: Estado,
  emLeitura: PaginaEmLeitura,
  linha: Linha,
  indice: number,
): void {
  if (indice < emLeitura.geometria.primeiraLinha) return;
  const l = lerLinhaDaTabela(estado, emLeitura, linha, indice);
  if (saldoImplicito(estado, l) || comecarMovimento(estado, emLeitura, l)) return;
  if (l.nasColunas.length > 0) lerLinhaSoComNumeros(estado, emLeitura, l);
  else if (l.temLetras) continuarDescritivo(estado, emLeitura, l);
}

/** A página com a geometria e os limites que não mudam de linha para linha. */
function emLeituraDe(pagina: PaginaLida, geometria: GeometriaDaPagina): PaginaEmLeitura {
  const { largura } = pagina;
  const maisAEsquerda =
    Math.min(...geometria.colunas.map((c) => c.x)) - largura * L.antesDaPrimeiraColuna;
  return {
    pagina,
    geometria,
    maisAEsquerda,
    xMinimo: Math.max(maisAEsquerda, geometria.descritivoX + largura * L.depoisDoDescritivo),
    inicioDoDescritivo: Number.POSITIVE_INFINITY,
  };
}

function lerPagina(estado: Estado, pagina: PaginaLida, geometria: GeometriaDaPagina | null): void {
  const saltar = new Set(geometria?.linhasASaltar);
  const emLeitura =
    geometria && geometria.colunas.length > 0 ? emLeituraDe(pagina, geometria) : null;
  for (const [indice, linha] of pagina.linhas.entries()) {
    if (estado.parou) break;
    if (saltar.has(indice)) continue;
    const texto = normalizarTexto(linha.texto);
    const eRotuloOuTotais =
      lerTotais(estado, linha, texto, pagina.largura) ||
      lerRotulo(estado, linha, texto, pagina.largura);
    if (!eRotuloOuTotais && emLeitura) lerLinhaNaTabela(estado, emLeitura, linha, indice);
  }
  fechar(estado);
}

/**
 * ⚠️ Percorre as linhas de cada página e monta os movimentos brutos, os rótulos de saldo e os
 * totais, pelas regras da app (por linha, por esta ordem): linha de totais; rótulo de saldo; números
 * nas colunas; datas no início; descritivo entre a última data e o primeiro número; saldo inicial
 * implícito; início de movimento; linha só com números (completa a linha partida, ou movimento sem
 * data); continuação do descritivo. As páginas são as das linhas limpas (`limparLinhas`) e as
 * geometrias as do `geometriasDoExtrato`, pela mesma ordem; uma página sem geometria só tem rótulos
 * e totais. Um rótulo de fim depois de movimentos para a leitura. Não altera a entrada.
 */
export function lerLinhasDoExtrato(
  paginas: readonly PaginaLida[],
  geometrias: readonly (GeometriaDaPagina | null)[],
  opcoes: OpcoesMontante = { modo: 'banco' },
): LinhasDoExtrato {
  const estado: Estado = {
    opcoes,
    movimentos: [],
    rotulos: [],
    totais: null,
    estatisticas: { linhasComNumeros: 0, linhasComLixoNasDatas: 0 },
    emCurso: null,
    parou: false,
  };
  for (const [i, pagina] of paginas.entries()) {
    lerPagina(estado, pagina, geometrias[i] ?? null);
    if (estado.parou) break;
  }
  const { movimentos, rotulos, totais, estatisticas } = estado;
  return { movimentos, rotulos, totais, estatisticas };
}
