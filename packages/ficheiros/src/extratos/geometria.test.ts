import {
  criarGerador,
  LARGURA_PAGINA,
  SEMENTE_DOS_TESTES,
  type LayoutExtrato,
  type PaginaFicticia,
  type PalavraFicticia,
} from '@bate-certo/dados-ficticios';
import { describe, expect, it } from 'vitest';

import {
  encontrarCabecalhos,
  GEOMETRIA_EXTRATO,
  geometriaDaPagina,
  geometriasDoExtrato,
  type GeometriaDaPagina,
} from './geometria.ts';
import { agruparEmLinhas, limparLinhas, type ItemDeTexto, type PaginaLida } from './linhas.ts';

// Páginas inventadas: as do gerador (#63) e outras feitas à mão, com palavras de 14 px por carácter e
// 30 px de altura (como as do gerador). Na largura de 1656 px: 2 % = 33,12 px; 8 % = 132,48 px;
// 10 % = 165,6 px; 12 % = 198,72 px; 35 % = 579,6 px. Altura 30: 2,6 × 30 = 78 px.

const W = LARGURA_PAGINA;
const LETRA = 14;
const ALTURA = 30;

/** Uma palavra que começa em `x`, na linha com o topo em `y`. */
const em = (texto: string, x: number, y: number): ItemDeTexto => ({
  texto,
  x,
  y: y + ALTURA,
  altura: ALTURA,
  largura: texto.length * LETRA,
});

/** Uma palavra que acaba em `x1` (os montantes e os títulos alinhados à direita). */
const ate = (texto: string, x1: number, y: number): ItemDeTexto =>
  em(texto, x1 - texto.length * LETRA, y);

const paginaCom = (itens: readonly ItemDeTexto[], numero = 1): PaginaLida =>
  limparLinhas({ largura: W, numero, linhas: agruparEmLinhas(itens) });

/** O cabeçalho mais simples, com as colunas do gerador: débito em 1150, crédito em 1350, saldo em 1580. */
const cabecalhoSimples = (y: number): ItemDeTexto[] => [
  em('Data', 80, y),
  em('Descritivo', 440, y),
  ate('Débito', 1150, y),
  ate('Crédito', 1350, y),
  ate('Saldo', 1580, y),
];

/** Uma linha de movimento: data, descritivo e os montantes, cada um a acabar no seu x. */
const movimento = (y: number, ...montantes: [texto: string, x1: number][]): ItemDeTexto[] => [
  em('05-03-2026', 80, y),
  em('COMPRA', 440, y),
  ...montantes.map(([texto, x1]) => ate(texto, x1, y)),
];

/** `n` linhas de movimento, a partir do topo `y`, de 40 em 40 px. */
const movimentos = (
  y: number,
  n: number,
  ...montantes: [texto: string, x1: number][]
): ItemDeTexto[] => Array.from({ length: n }, (_, i) => movimento(y + i * 40, ...montantes)).flat();

const tipos = (geometria: GeometriaDaPagina | null | undefined): string[] =>
  geometria?.colunas.map((c) => c.tipo) ?? [];

// --- Páginas do gerador ---------------------------------------------------------------------------

/**
 * Com esta semente, o extrato de 24 movimentos tem pelo menos 2 créditos e 2 débitos em cada uma das
 * 3 páginas (com a dos testes, há páginas só com um crédito, e a coluna dele não chega a ser coluna).
 */
const SEMENTE_COM_CREDITOS = 16;

/** Os montantes de uma página do gerador que acabam em `x1` (a coluna do crédito acaba em 1350). */
const montantesEm = (pagina: PaginaFicticia, x1: number): number =>
  pagina.palavras.filter((p) => p.caixa.x1 === x1 && /\d/.test(p.texto)).length;

function paginasDoGerador(
  layout: LayoutExtrato,
  semente = SEMENTE_COM_CREDITOS,
): readonly PaginaFicticia[] {
  const gerador = criarGerador(semente);
  const [conta] = gerador.gabinetes()[0]?.empresas[0]?.contas ?? [];
  if (!conta) throw new Error('O gerador devia dar uma conta.');
  const extrato = gerador.extrato(conta, { movimentos: 24 });
  const paginas = gerador.paginas(extrato, { layout, movimentosPorPagina: 8 });
  const semCreditos = paginas.some((p) => montantesEm(p, 1350) < 2);
  if (semente === SEMENTE_COM_CREDITOS && layout === 'debito-credito' && semCreditos) {
    throw new Error('Com SEMENTE_COM_CREDITOS, cada página devia ter pelo menos 2 créditos.');
  }
  return paginas;
}

/** A página `indice` (a contar do zero) do extrato do gerador. */
function paginaDoGerador(layout: LayoutExtrato, indice: number, semente?: number): PaginaFicticia {
  const pagina = paginasDoGerador(layout, semente)[indice];
  if (!pagina) throw new Error(`O gerador devia dar a página ${indice + 1}.`);
  return pagina;
}

/**
 * As colunas do gerador acabam em x fixos (débito 1150, crédito 1350, montante 1250, saldo 1580). A
 * margem de um número com separador de milhares («1.234,56») fica um carácter (14 px) antes: o
 * `numerosDaLinha` (#75), como a app, lê o algarismo depois de «.23» como lixo do OCR (ver o teste
 * «⚠️ o fim de um número com separador de milhares» em `montantes.test.ts`).
 */
const naColuna = (geometria: GeometriaDaPagina | null, colunas: readonly number[]): boolean =>
  geometria?.colunas.length === colunas.length &&
  geometria.colunas.every(({ x }, i) => {
    const fim = colunas[i] ?? Number.NaN;
    return x <= fim && x >= fim - LETRA;
  });

const itemDe = (p: PalavraFicticia): ItemDeTexto => ({
  texto: p.texto,
  x: p.caixa.x0,
  y: p.caixa.y1,
  altura: p.caixa.y1 - p.caixa.y0,
  largura: p.caixa.x1 - p.caixa.x0,
  confianca: p.confianca * 100,
});

const lida = (palavras: readonly PalavraFicticia[], numero = 1): PaginaLida =>
  paginaCom(palavras.map(itemDe), numero);

/** O topo da linha dos títulos (Data Mov., Data Valor, Descritivo…) de uma página do gerador. */
function topoDosTitulos(pagina: PaginaFicticia): number {
  const descritivo = pagina.palavras.find((p) => p.texto === 'Descritivo');
  if (!descritivo) throw new Error('A página do gerador devia ter os títulos.');
  return descritivo.caixa.y0;
}

/** A página sem a linha dos títulos. */
function semTitulos(pagina: PaginaFicticia): PalavraFicticia[] {
  const topo = topoDosTitulos(pagina);
  return pagina.palavras.filter((p) => p.caixa.y0 !== topo);
}

/** Desce `dy` px as palavras escolhidas e todas as que estão abaixo da linha `topo`. */
function descer(
  palavras: readonly PalavraFicticia[],
  topo: number,
  dy: number,
  escolhida: (p: PalavraFicticia) => boolean = () => false,
): PalavraFicticia[] {
  return palavras.map((p) =>
    p.caixa.y0 > topo || escolhida(p)
      ? { ...p, caixa: { ...p.caixa, y0: p.caixa.y0 + dy, y1: p.caixa.y1 + dy } }
      : p,
  );
}

const centro = (p: PalavraFicticia | undefined): number =>
  p ? (p.caixa.x0 + p.caixa.x1) / 2 : Number.NaN;

describe('GEOMETRIA_EXTRATO', () => {
  it('é um só objeto congelado, com as tolerâncias e os limites da app', () => {
    expect(Object.isFrozen(GEOMETRIA_EXTRATO)).toBe(true);
    expect(Object.isFrozen(GEOMETRIA_EXTRATO.palavras)).toBe(true);
    expect(Object.isFrozen(GEOMETRIA_EXTRATO.numerosPorColuna)).toBe(true);
    expect(GEOMETRIA_EXTRATO).toMatchObject({
      linhasDoCabecalho: 3,
      distanciaNoCabecalho: 2.6,
      palavrasDoCabecalho: 40,
      folgaDasDatas: 5,
      palavrasAteAData: 5,
      dataAEsquerda: 0.35,
      numerosDepoisDaData: 0.1,
      confiancaParaInferir: 0.6,
      linhasParaInferir: 2,
      quartilDoDescritivo: 0.25,
      margemDepoisDoDescritivo: 0.12,
      confiancaDasMargens: 1,
      toleranciaDasColunas: 0.02,
      muitosNumerosNaPagina: 12,
      numerosPorColuna: { poucos: 1, muitos: 2 },
      colunaMaiorGrande: 4,
      fracaoDaColunaMaior: 0.05,
      numerosPorColunaNoExtrato: 3,
      colunasMinimasNaPagina: 2,
      distanciaAoCabecalho: 0.08,
    });
  });
});

describe('encontrarCabecalhos', () => {
  it('encontra o cabeçalho, com o descritivo e as palavras de montante, sem acentos nem «:»', () => {
    const pagina = paginaCom([
      em('Extrato', 80, 100),
      em('Data:', 80, 200),
      em('Descrição:', 440, 200),
      ate('Débitos', 1150, 200),
      ate('Créditos', 1350, 200),
      ate('|Saldo|', 1580, 200),
      ...movimento(240, ['12,34', 1150], ['900,00', 1580]),
    ]);
    const [cabecalho, ...outros] = encontrarCabecalhos(pagina.linhas);
    expect(outros).toEqual([]);
    expect(cabecalho).toMatchObject({ primeira: 1, ultima: 1 });
    expect(cabecalho?.descritivo.nome).toBe('DESCRICAO');
    expect(cabecalho?.montantes.map((p) => p.nome)).toEqual(['DEBITOS', 'CREDITOS', 'SALDO']);
    expect(cabecalho?.palavras.map((p) => p.nome)).toEqual([
      'DATA',
      'DESCRICAO',
      'DEBITOS',
      'CREDITOS',
      'SALDO',
    ]);
  });

  it('a primeira linha do grupo tem de ter uma palavra do cabeçalho', () => {
    // «Extrato» fica a 40 px dos títulos, mas não abre um cabeçalho: o cabeçalho começa na linha 1.
    const pagina = paginaCom([em('Extrato', 80, 160), ...cabecalhoSimples(200)]);
    expect(encontrarCabecalhos(pagina.linhas).map((c) => [c.primeira, c.ultima])).toEqual([[1, 1]]);
  });

  it('tolerância distanciaNoCabecalho: junta as linhas a menos de 2,6 × altura da primeira', () => {
    const emDuasLinhas = (dy: number): string[] =>
      encontrarCabecalhos(
        paginaCom([
          em('Data', 80, 100),
          em('Descritivo', 440, 100),
          ate('Débito', 1150, 100),
          ate('Crédito', 1350, 100 + dy),
          ate('Saldo', 1580, 100 + dy),
        ]).linhas,
      ).flatMap((c) => c.montantes.map((p) => p.nome));
    expect(emDuasLinhas(77)).toEqual(['DEBITO', 'CREDITO', 'SALDO']);
    expect(emDuasLinhas(78)).toEqual(['DEBITO']);
  });

  it('limite linhasDoCabecalho: um cabeçalho tem no máximo 3 linhas', () => {
    const pagina = paginaCom([
      em('Data', 80, 100),
      em('Descritivo', 440, 120),
      ate('Débito', 1150, 140),
      ate('Saldo', 1580, 160),
    ]);
    const cabecalhos = encontrarCabecalhos(pagina.linhas);
    expect(cabecalhos.map((c) => [c.primeira, c.ultima])).toEqual([[0, 2]]);
    expect(cabecalhos[0]?.montantes.map((p) => p.nome)).toEqual(['DEBITO']);
  });

  it('uma linha com «algarismo, separador, algarismo» é de dados e acaba o cabeçalho', () => {
    const montantes = (segunda: ItemDeTexto[]): string[] =>
      encontrarCabecalhos(
        paginaCom([
          em('Data', 80, 100),
          em('Descritivo', 440, 100),
          ate('Débito', 1150, 100),
          ...segunda,
        ]).linhas,
      ).flatMap((c) => c.montantes.map((p) => p.nome));
    const segunda = [ate('Crédito', 1350, 140), ate('Saldo', 1580, 140)];
    expect(montantes(segunda)).toEqual(['DEBITO', 'CREDITO', 'SALDO']);
    expect(montantes([em('01.03', 80, 140), ...segunda])).toEqual(['DEBITO']);
  });

  it('limite palavrasDoCabecalho: até 40 palavras', () => {
    const comPalavras = (total: number): number => {
      const extra = Array.from({ length: total - 5 }, (_, k) => em('a', 100 + k * 20, 140));
      return encontrarCabecalhos(paginaCom([...cabecalhoSimples(100), ...extra]).linhas).length;
    };
    expect(comPalavras(40)).toBe(1);
    expect(comPalavras(41)).toBe(0);
  });

  it('é cabeçalho com descritivo, um montante e (DATA ou dois montantes)', () => {
    const e = (...titulos: ItemDeTexto[]): boolean =>
      encontrarCabecalhos(paginaCom(titulos).linhas).length > 0;
    const descritivo = em('Histórico', 440, 100);
    expect(e(em('Data', 80, 100), descritivo, ate('Saldo', 1580, 100))).toBe(true);
    expect(e(em('Dt.Mov', 80, 100), descritivo, ate('Saldo', 1580, 100))).toBe(true);
    expect(e(descritivo, ate('Débito', 1150, 100), ate('Saldo', 1580, 100))).toBe(true);
    // Sem DATA, um montante não chega; sem descritivo ou sem montante, não é cabeçalho.
    expect(e(descritivo, ate('Saldo', 1580, 100))).toBe(false);
    expect(e(em('Data', 80, 100), ate('Débito', 1150, 100), ate('Saldo', 1580, 100))).toBe(false);
    expect(e(em('Data', 80, 100), descritivo)).toBe(false);
  });

  it('«Valor», «Montante», «Importância» e «Quantia» só são montantes à direita do descritivo', () => {
    const montantes = (...titulos: ItemDeTexto[]): string[] =>
      encontrarCabecalhos(paginaCom(titulos).linhas).flatMap((c) => c.montantes.map((p) => p.nome));
    expect(
      montantes(
        em('Data', 80, 100),
        em('Valor', 260, 100),
        em('Movimento', 440, 100),
        ate('Saldo', 1580, 100),
      ),
    ).toEqual(['SALDO']);
    for (const palavra of ['Valor', 'Montante', 'Importância', 'Quantia']) {
      expect(
        montantes(
          em('Data', 80, 100),
          em('Descritivo', 440, 100),
          ate(palavra, 1250, 100),
          ate('Saldo', 1580, 100),
        ),
      ).toEqual([palavra === 'Importância' ? 'IMPORTANCIA' : palavra.toUpperCase(), 'SALDO']);
    }
  });

  it('encontra os cabeçalhos repetidos mais abaixo na página', () => {
    const pagina = paginaCom([
      ...cabecalhoSimples(100),
      ...movimentos(140, 3, ['12,34', 1150], ['900,00', 1580]),
      ...cabecalhoSimples(400),
      ...movimento(440, ['12,34', 1150], ['900,00', 1580]),
    ]);
    expect(encontrarCabecalhos(pagina.linhas).map((c) => [c.primeira, c.ultima])).toEqual([
      [0, 0],
      [4, 4],
    ]);
  });
});

describe('geometriaDaPagina, com as páginas do gerador', () => {
  it('cabeçalho «Data Mov. | Data Valor | Descritivo | Débito | Crédito | Saldo» → D, C, S e as datas', () => {
    const primeira = paginaDoGerador('debito-credito', 0);
    const geometria = geometriaDaPagina(lida(primeira.palavras));
    const palavra = (texto: string): PalavraFicticia | undefined =>
      primeira.palavras.find((p) => p.texto === texto);
    expect(tipos(geometria)).toEqual(['D', 'C', 'S']);
    expect(naColuna(geometria, [1150, 1350, 1580])).toBe(true);
    expect(geometria).toMatchObject({
      descritivoX: 440,
      colunasDasDatas: { lancamento: centro(palavra('Mov.')), valor: centro(palavra('Valor')) },
      inferida: false,
      // Como na app, a linha do «SALDO ANTERIOR», 40 px acima dos títulos, junta-se ao cabeçalho.
      primeiraLinha: 5,
      linhasASaltar: [3, 4],
    });
    expect(geometria?.montantesDoCabecalho.map((p) => p.nome)).toEqual([
      'SALDO',
      'DEBITO',
      'CREDITO',
      'SALDO',
    ]);
  });

  it('cabeçalho com «Montante» → uma coluna V e o saldo', () => {
    const segunda = paginaDoGerador('coluna-com-sinal', 1);
    const geometria = geometriaDaPagina(lida(segunda.palavras, 2));
    expect(tipos(geometria)).toEqual(['V', 'S']);
    expect(naColuna(geometria, [1250, 1580])).toBe(true);
    expect(geometria?.montantesDoCabecalho.map((p) => p.nome)).toEqual(['MONTANTE', 'SALDO']);
  });

  it('cabeçalho em 2 linhas: «Mov.» e «Valor» por baixo de «Data»', () => {
    const segunda = paginaDoGerador('debito-credito', 1);
    const topo = topoDosTitulos(segunda);
    const emBaixo = (p: PalavraFicticia): boolean =>
      p.caixa.y0 === topo && (p.texto === 'Mov.' || p.texto === 'Valor');
    const palavras = descer(segunda.palavras, topo, 40, emBaixo);
    const pagina = lida(palavras, 2);
    expect(pagina.linhas[2]?.texto).toBe('Data Data Descritivo Débito Crédito Saldo');
    expect(pagina.linhas[3]?.texto).toBe('Mov. Valor');
    const geometria = geometriaDaPagina(pagina);
    expect(geometria).toMatchObject({
      primeiraLinha: 4,
      linhasASaltar: [2, 3],
      colunasDasDatas: {
        lancamento: centro(palavras.find((p) => p.texto === 'Mov.')),
        valor: centro(palavras.find((p) => p.texto === 'Valor')),
      },
    });
    expect(tipos(geometria)).toEqual(['D', 'C', 'S']);
  });

  it('cabeçalho repetido a meio da página: salta-se, e a geometria vem do primeiro', () => {
    const segunda = paginaDoGerador('debito-credito', 1);
    const terceira = paginaDoGerador('debito-credito', 2);
    const fundo = Math.max(...segunda.palavras.map((p) => p.caixa.y1));
    const abaixo = descer(terceira.palavras, -1, fundo);
    const pagina = lida([...segunda.palavras, ...abaixo], 2);
    const titulos = pagina.linhas.flatMap((l, i) => (l.texto.startsWith('Data Mov.') ? [i] : []));
    expect(titulos).toHaveLength(2);
    const geometria = geometriaDaPagina(pagina);
    expect(geometria).toMatchObject({ primeiraLinha: 3, linhasASaltar: titulos });
    expect(tipos(geometria)).toEqual(['D', 'C', 'S']);
  });

  it('página sem cabeçalho: usa a geometria da anterior, a começar na primeira linha', () => {
    const primeira = paginaDoGerador('debito-credito', 0);
    const segunda = paginaDoGerador('debito-credito', 1);
    const anterior = geometriaDaPagina(lida(primeira.palavras));
    const geometria = geometriaDaPagina(lida(semTitulos(segunda), 2), anterior);
    expect(geometria).toMatchObject({
      descritivoX: anterior?.descritivoX,
      montantesDoCabecalho: anterior?.montantesDoCabecalho,
      colunasDasDatas: anterior?.colunasDasDatas,
      inferida: false,
      primeiraLinha: 0,
      linhasASaltar: [],
    });
    expect(tipos(geometria)).toEqual(['D', 'C', 'S']);
  });

  it('1.ª página sem cabeçalho: infere a tabela pelas linhas «data … valor»', () => {
    const primeira = paginaDoGerador('debito-credito', 0);
    const pagina = lida(semTitulos(primeira));
    // As linhas: banco, IBAN, período, saldo anterior e, a partir da 4, os movimentos.
    expect(pagina.linhas[4]?.texto).toMatch(/^\d{2}-\d{2}-\d{4} \d{2}-\d{2}-\d{4} /);
    const geometria = geometriaDaPagina(pagina);
    expect(geometria).toMatchObject({
      descritivoX: 440,
      montantesDoCabecalho: [],
      inferida: true,
      primeiraLinha: 3,
      linhasASaltar: [],
    });
    expect(geometria?.colunasDasDatas).toBeUndefined();
    // Sem as palavras do cabeçalho, as colunas são V, menos a mais à direita, que é o saldo.
    expect(tipos(geometria)).toEqual(['V', 'V', 'S']);
    expect(naColuna(geometria, [1150, 1350, 1580])).toBe(true);
  });

  it('⚠️ numa página com 12 números ou mais, um só crédito não chega a ser coluna (como na app)', () => {
    // Com a semente dos testes, a 1.ª página tem 7 débitos e 1 crédito: com 17 números, cada margem
    // precisa de 2. A coluna do crédito perde-se e fica débito e saldo.
    const primeira = paginaDoGerador('debito-credito', 0, SEMENTE_DOS_TESTES);
    expect(montantesEm(primeira, 1350)).toBe(1);
    expect(tipos(geometriaDaPagina(lida(primeira.palavras)))).toEqual(['D', 'S']);
  });

  it('não altera a página recebida nem a geometria anterior', () => {
    const primeira = paginaDoGerador('debito-credito', 0);
    const segunda = paginaDoGerador('debito-credito', 1);
    const pagina = lida(semTitulos(segunda), 2);
    const anterior = geometriaDaPagina(lida(primeira.palavras));
    const copias = structuredClone({ pagina, anterior });
    geometriaDaPagina(pagina, anterior);
    expect({ pagina, anterior }).toEqual(copias);
  });
});

describe('geometriaDaPagina: o cabeçalho', () => {
  it('as colunas das datas são as palavras «Mov.»/«Lanç.» e «Valor» à esquerda do descritivo', () => {
    const geometria = geometriaDaPagina(
      paginaCom([
        em('Data', 80, 100),
        em('Lanç.', 150, 100),
        em('Data', 260, 100),
        em('Val.', 330, 100),
        ...cabecalhoSimples(100).slice(1),
        ...movimento(140, ['12,34', 1150], ['900,00', 1580]),
      ]),
    );
    expect(geometria?.colunasDasDatas).toEqual({ lancamento: 185, valor: 358 });
  });

  it('as colunas das datas só existem as duas: sem «Valor», não há nenhuma', () => {
    const geometria = geometriaDaPagina(
      paginaCom([
        em('Data', 80, 100),
        em('Movimento', 150, 100),
        ...cabecalhoSimples(100).slice(1),
        ...movimento(140, ['12,34', 1150], ['900,00', 1580]),
      ]),
    );
    expect(geometria).not.toBeNull();
    expect(geometria?.colunasDasDatas).toBeUndefined();
  });

  it('tolerância folgaDasDatas: a palavra da data acaba até 5 px depois do início do descritivo', () => {
    // «Mov.» e «Valor» numa 2.ª linha do cabeçalho, para «Valor» poder passar o início do descritivo.
    const comValorAte = (x1: number): GeometriaDaPagina | null =>
      geometriaDaPagina(
        paginaCom([
          ...cabecalhoSimples(100),
          em('Mov.', 80, 140),
          ate('Valor', x1, 140),
          ...movimento(200, ['12,34', 1150], ['900,00', 1580]),
        ]),
      );
    expect(comValorAte(445)?.colunasDasDatas).toEqual({ lancamento: 108, valor: 410 });
    expect(comValorAte(446)?.colunasDasDatas).toBeUndefined();
  });
});

describe('geometriaDaPagina: as colunas', () => {
  it('a coluna mais à direita é sempre o saldo; outra marcada S passa a V', () => {
    const geometria = geometriaDaPagina(
      paginaCom([
        em('Data', 80, 100),
        em('Descritivo', 440, 100),
        ate('Débito', 1150, 100),
        ate('Saldo', 1350, 100),
        ate('Crédito', 1580, 100),
        ...movimentos(140, 3, ['12,34', 1150], ['900,00', 1350], ['5,00', 1580]),
      ]),
    );
    expect(tipos(geometria)).toEqual(['D', 'V', 'S']);
  });

  it('com uma só coluna, é o saldo', () => {
    const geometria = geometriaDaPagina(
      paginaCom([
        em('Data', 80, 100),
        em('Descritivo', 440, 100),
        ate('Débito', 1150, 100),
        ...movimentos(140, 3, ['12,34', 1150]),
      ]),
    );
    expect(geometria?.colunas).toEqual([{ x: 1150, numeros: 3, tipo: 'S' }]);
  });

  it('⚠️ com uma só coluna, debaixo de «Saldo», as dos montantes vêm dos títulos do cabeçalho (#180)', () => {
    // Os montantes lidos com dúvidas («12/34», confiança 0,6) não fazem margem: as colunas do débito
    // e do crédito ficam no fim dos títulos, sem números contados.
    const geometria = geometriaDaPagina(
      paginaCom([
        ...cabecalhoSimples(100),
        ...movimentos(140, 3, ['12/34', 1150], ['900,00', 1580]),
      ]),
    );
    expect(geometria?.margens).toEqual([{ x: 1580, numeros: 3 }]);
    expect(geometria?.colunas).toEqual([
      { x: 1150, numeros: 0, tipo: 'D' },
      { x: 1350, numeros: 0, tipo: 'C' },
      { x: 1580, numeros: 3, tipo: 'S' },
    ]);
    // Com «Montante», uma coluna V.
    const comMontante = geometriaDaPagina(
      paginaCom([
        em('Data', 80, 100),
        em('Descritivo', 440, 100),
        ate('Montante', 1150, 100),
        ate('Saldo', 1580, 100),
        ...movimentos(140, 3, ['-12/34', 1150], ['900,00', 1580]),
      ]),
    );
    expect(tipos(comMontante)).toEqual(['V', 'S']);
  });

  it('⚠️ a coluna de um título que não acaba onde acabam os montantes fica na margem deles (#180)', () => {
    // «Débito» acaba em 1100 (por exemplo, centrado na coluna), e os montantes duvidosos acabam em
    // 1150, a mais do que a tolerância das colunas (2,5 % de W) do fim do título.
    const geometria = geometriaDaPagina(
      paginaCom([
        em('Data', 80, 100),
        em('Descritivo', 440, 100),
        ate('Débito', 1100, 100),
        ate('Saldo', 1580, 100),
        ...movimentos(140, 3, ['12/34', 1150], ['900,00', 1580]),
      ]),
    );
    expect(geometria?.colunas).toEqual([
      { x: 1150, numeros: 0, tipo: 'D' },
      { x: 1580, numeros: 3, tipo: 'S' },
    ]);
  });

  it('⚠️ os traços das células vazias não contam para a coluna de um título (#180)', () => {
    // Os traços acabam no fim do título (1100), e o único montante duvidoso em 1150: com os traços,
    // a mediana ficava em 1100, a mais da tolerância da leitura do montante.
    const geometria = geometriaDaPagina(
      paginaCom([
        em('Data', 80, 100),
        em('Descritivo', 440, 100),
        ate('Débito', 1100, 100),
        ate('Saldo', 1580, 100),
        ...movimento(140, ['10/00', 1150], ['900,00', 1580]),
        ...movimentos(180, 2, ['-', 1100], ['910,00', 1580]),
      ]),
    );
    expect(geometria?.colunas).toEqual([
      { x: 1150, numeros: 0, tipo: 'D' },
      { x: 1580, numeros: 3, tipo: 'S' },
    ]);
  });

  it('⚠️ com um número par de montantes duvidosos debaixo de um título, a coluna fica na mediana superior (#180)', () => {
    // Fins em 1100 e 1108: o do meio de cima, 1108 (nem a média, 1104, nem o de baixo, 1100).
    const geometria = geometriaDaPagina(
      paginaCom([
        em('Data', 80, 100),
        em('Descritivo', 440, 100),
        ate('Débito', 1100, 100),
        ate('Saldo', 1580, 100),
        ...movimento(140, ['10/00', 1108], ['900,00', 1580]),
        ...movimento(180, ['20/00', 1100], ['880,00', 1580]),
        ...movimento(220, ['870,00', 1580]),
      ]),
    );
    expect(geometria?.colunas).toEqual([
      { x: 1108, numeros: 0, tipo: 'D' },
      { x: 1580, numeros: 3, tipo: 'S' },
    ]);
  });

  it('⚠️ numa página sem margens, com as da anterior, as colunas dos títulos ficam nos números duvidosos dela (#180)', () => {
    const cabecalho = [
      em('Data', 80, 100),
      em('Descritivo', 440, 100),
      ate('Débito', 1100, 100),
      ate('Saldo', 1580, 100),
    ];
    const anterior = geometriaDaPagina(
      paginaCom([...cabecalho, ...movimentos(140, 3, ['12/34', 1150], ['900,00', 1580])]),
    );
    // A página seguinte, sem cabeçalho, só com números duvidosos (também os saldos).
    const geometria = geometriaDaPagina(
      paginaCom(movimentos(100, 3, ['12/34', 1150], ['900/00', 1580])),
      anterior,
    );
    expect(geometria?.colunas).toEqual([
      { x: 1150, numeros: 0, tipo: 'D' },
      { x: 1580, numeros: 3, tipo: 'S' },
    ]);
  });

  it('sem títulos de montante à esquerda do saldo, a coluna do saldo fica sozinha, como hoje (#180)', () => {
    const geometria = geometriaDaPagina(
      paginaCom([
        em('Data', 80, 100),
        em('Descritivo', 440, 100),
        ate('Saldo', 1580, 100),
        ...movimentos(140, 3, ['12/34', 1150], ['900,00', 1580]),
      ]),
    );
    expect(geometria?.colunas).toEqual([{ x: 1580, numeros: 3, tipo: 'S' }]);
  });

  it('tolerância margemDepoisDoDescritivo: só contam os números que acabam depois de descritivo + 12 % de W', () => {
    // 440 + 198,72 = 638,72.
    const margens = (x1: number): number[] =>
      geometriaDaPagina(
        paginaCom([
          ...cabecalhoSimples(100),
          ...movimentos(140, 3, ['12,34', x1], ['900,00', 1580]),
        ]),
      )?.margens.map((m) => m.x) ?? [];
    expect(margens(639)).toEqual([639, 1580]);
    expect(margens(638)).toEqual([1580]);
  });

  it('tolerância toleranciaDasColunas: margens a até 2 % de W são a mesma coluna, na mediana', () => {
    // 2 % de 1656 = 33,12 px. A mediana de um grupo par é a de cima, como na app.
    const margens = (x1: number): { x: number; numeros: number }[] =>
      geometriaDaPagina(
        paginaCom([
          ...cabecalhoSimples(100),
          ...movimento(140, ['12,34', 1100], ['900,00', 1580]),
          ...movimento(180, ['12,34', x1], ['900,00', 1580]),
        ]),
      )?.margens.map(({ x, numeros }) => ({ x, numeros })) ?? [];
    expect(margens(1133)).toEqual([
      { x: 1133, numeros: 2 },
      { x: 1580, numeros: 2 },
    ]);
    expect(margens(1134)).toEqual([
      { x: 1100, numeros: 1 },
      { x: 1134, numeros: 1 },
      { x: 1580, numeros: 2 },
    ]);
  });

  it('limite muitosNumerosNaPagina: com menos de 12 números, basta 1 por margem; com 12, são precisos 2', () => {
    const margens = (saldos: number): number[] =>
      geometriaDaPagina(
        paginaCom([
          ...cabecalhoSimples(100),
          ...movimento(140, ['12,34', 1150], ['900,00', 1580]),
          ...movimentos(180, saldos - 1, ['900,00', 1580]),
        ]),
      )?.margens.map((m) => m.x) ?? [];
    expect(margens(10)).toEqual([1150, 1580]);
    expect(margens(11)).toEqual([1580]);
  });

  it('confiancaDasMargens: só contam os números lidos com confiança 1', () => {
    // «12345» lê-se sem separador decimal (confiança 0,4) e «12/34» com separador duvidoso (0,6).
    const geometria = geometriaDaPagina(
      paginaCom([
        ...cabecalhoSimples(100),
        ...movimento(140, ['12345', 1150], ['12/34', 1350], ['900,00', 1580]),
      ]),
    );
    expect(geometria?.margens.map((m) => m.x)).toEqual([1580]);
  });

  it('limites colunaMaiorGrande e numerosPorColuna: com a maior a partir de 4, uma coluna precisa de 2 números', () => {
    const colunas = (saldos: number): number[] =>
      geometriaDaPagina(
        paginaCom([
          ...cabecalhoSimples(100),
          ...movimento(140, ['12,34', 1150], ['900,00', 1580]),
          ...movimentos(180, saldos - 1, ['900,00', 1580]),
        ]),
      )?.colunas.map((c) => c.x) ?? [];
    expect(colunas(3)).toEqual([1150, 1580]);
    expect(colunas(4)).toEqual([1580]);
  });

  it('limite fracaoDaColunaMaior: uma coluna precisa de 5 % dos números da maior', () => {
    // A maior com 60 números: 5 % são 3.
    const colunas = (debitos: number): number[] =>
      geometriaDaPagina(
        paginaCom([
          ...cabecalhoSimples(100),
          ...movimentos(140, debitos, ['12,34', 1150], ['900,00', 1580]),
          ...movimentos(140 + debitos * 40, 60 - debitos, ['900,00', 1580]),
        ]),
      )?.colunas.map((c) => c.x) ?? [];
    expect(colunas(3)).toEqual([1150, 1580]);
    expect(colunas(2)).toEqual([1580]);
  });

  it('tolerância distanciaAoCabecalho: o tipo vem da palavra mais próxima até 8 % de W', () => {
    // 8 % de 1656 = 132,48 px; a distância é a menor entre o fim e o meio da palavra.
    const tiposCom = (x1: number): string[] =>
      tipos(
        geometriaDaPagina(
          paginaCom([
            em('Data', 80, 100),
            em('Descritivo', 440, 100),
            ate('Débito', 1000, 100),
            ate('Saldo', 1580, 100),
            ...movimentos(140, 3, ['12,34', x1], ['900,00', 1580]),
          ]),
        ),
      );
    expect(tiposCom(1132)).toEqual(['D', 'S']);
    expect(tiposCom(1133)).toEqual(['V', 'S']);
    // «Débito» acaba em 1000 e o meio é 958: a 860 está a 98 px do meio.
    expect(tiposCom(860)).toEqual(['D', 'S']);
  });

  it('sem números na página, não há colunas (com cabeçalho, não usa as margens de outra página)', () => {
    const anterior = geometriaDaPagina(
      paginaCom([...cabecalhoSimples(100), ...movimento(140, ['12,34', 1150], ['900,00', 1580])]),
    );
    const geometria = geometriaDaPagina(paginaCom(cabecalhoSimples(100)), anterior);
    expect(geometria).toMatchObject({ margens: [], colunas: [] });
  });

  it('página sem cabeçalho e sem números: usa as margens da anterior', () => {
    const anterior = geometriaDaPagina(
      paginaCom([...cabecalhoSimples(100), ...movimento(140, ['12,34', 1150], ['900,00', 1580])]),
    );
    const geometria = geometriaDaPagina(paginaCom([em('Continua', 80, 100)]), anterior);
    expect(geometria?.margens).toEqual(anterior?.margens);
    expect(tipos(geometria)).toEqual(['D', 'S']);
  });
});

describe('geometriaDaPagina: inferir sem cabeçalho', () => {
  /** Uma linha «data … valor» com a data a começar em `x` e o descritivo a seguir. */
  const linhaComData = (y: number, x = 80, descritivoX = 440, valor = '12,34'): ItemDeTexto[] => [
    em('05-03-2026', x, y),
    em('COMPRA', descritivoX, y),
    ate(valor, 1150, y),
    ate('900,00', 1580, y),
  ];

  it('limite linhasParaInferir: são precisas pelo menos 2 linhas «data … valor»', () => {
    expect(geometriaDaPagina(paginaCom(linhaComData(100)))).toBeNull();
    expect(
      geometriaDaPagina(paginaCom([...linhaComData(100), ...linhaComData(140)])),
    ).toMatchObject({
      inferida: true,
      primeiraLinha: 0,
    });
  });

  it('a tabela começa uma linha antes da primeira linha «data … valor»', () => {
    const geometria = geometriaDaPagina(
      paginaCom([
        em('Banco', 80, 60),
        em('Conta', 80, 100),
        ...linhaComData(140),
        ...linhaComData(180),
      ]),
    );
    expect(geometria?.primeiraLinha).toBe(1);
  });

  it('limite dataAEsquerda: a data começa nos 35 % à esquerda de W', () => {
    // 35 % de 1656 = 579,6.
    const comDataEm = (x: number): GeometriaDaPagina | null =>
      geometriaDaPagina(paginaCom([...linhaComData(100, x, 760), ...linhaComData(140, x, 760)]));
    expect(comDataEm(579)?.descritivoX).toBe(760);
    expect(comDataEm(580)).toBeNull();
  });

  it('limite palavrasAteAData: a data está nas 5 primeiras palavras; conta a última', () => {
    const comPalavrasAntes = (n: number): GeometriaDaPagina | null => {
      const linha = (y: number): ItemDeTexto[] => [
        ...Array.from({ length: n }, (_, k) => em('A', 20 + k * 20, y)),
        ...linhaComData(y, 120),
      ];
      return geometriaDaPagina(paginaCom([...linha(100), ...linha(140)]));
    };
    expect(comPalavrasAntes(4)?.descritivoX).toBe(440);
    expect(comPalavrasAntes(5)).toBeNull();
    // Duas datas: o descritivo começa depois da segunda.
    const duasDatas = (y: number): ItemDeTexto[] => [
      em('01-03-2026', 80, y),
      ...linhaComData(y, 260),
    ];
    expect(geometriaDaPagina(paginaCom([...duasDatas(100), ...duasDatas(140)]))?.descritivoX).toBe(
      440,
    );
  });

  it('a data não pode ser a última palavra da linha', () => {
    const soData = (y: number): ItemDeTexto[] => [em('05-03-2026', 80, y)];
    expect(geometriaDaPagina(paginaCom([...soData(100), ...soData(140)]))).toBeNull();
  });

  it('limites confiancaParaInferir e numerosDepoisDaData: um número com confiança ≥ 0,6, a 10 % de W da data', () => {
    const comValor = (valor: string, x1 = 1150): GeometriaDaPagina | null => {
      const linha = (y: number): ItemDeTexto[] => [
        em('05-03-2026', 80, y),
        em('X', 240, y),
        ate(valor, x1, y),
      ];
      return geometriaDaPagina(paginaCom([...linha(100), ...linha(140)]));
    };
    expect(comValor('123/45')).not.toBeNull();
    expect(comValor('12345')).toBeNull();
    // A data acaba em 220: o número tem de acabar depois de 220 + 165,6 = 385,6. (Não se usa «12,34»:
    // a menos de 35 % de W, lê-se como a data curta 12/34 e passava a ser a data da linha.)
    expect(comValor('112,34', 386)).not.toBeNull();
    expect(comValor('112,34', 385)).toBeNull();
  });

  it('limite quartilDoDescritivo: o descritivo começa no 1.º quartil dos inícios', () => {
    const comInicios = (...inicios: number[]): number | undefined =>
      geometriaDaPagina(paginaCom(inicios.flatMap((x, i) => linhaComData(100 + i * 40, 80, x))))
        ?.descritivoX;
    expect(comInicios(520, 400, 480, 440)).toBe(440);
    expect(comInicios(480, 400, 440)).toBe(400);
  });

  it('uma geometria inferida passa às páginas seguintes, ainda marcada inferida', () => {
    const anterior = geometriaDaPagina(paginaCom([...linhaComData(100), ...linhaComData(140)]));
    const geometria = geometriaDaPagina(paginaCom(linhaComData(100)), anterior);
    expect(geometria).toMatchObject({ inferida: true, primeiraLinha: 0 });
  });
});

describe('geometriasDoExtrato', () => {
  it('cada página usa a última geometria encontrada; uma página sem tabela dá null', () => {
    const comCabecalho = paginaCom([
      ...cabecalhoSimples(100),
      ...movimentos(140, 3, ['12,34', 1150], ['900,00', 1580]),
    ]);
    const semTabela = paginaCom([em('Informações', 80, 100)], 1);
    const seguinte = paginaCom(movimentos(100, 3, ['12,34', 1150], ['900,00', 1580]), 3);
    const geometrias = geometriasDoExtrato([semTabela, comCabecalho, seguinte]);
    expect(geometrias[0]).toBeNull();
    expect(geometrias[1]).toMatchObject({ primeiraLinha: 1, inferida: false });
    expect(geometrias[2]).toMatchObject({ primeiraLinha: 0, inferida: false, descritivoX: 440 });
  });

  it('dá o mesmo que a geometriaDaPagina, página a página, nas páginas do gerador', () => {
    const paginas = paginasDoGerador('debito-credito').map((p) => lida(p.palavras, p.numero));
    const geometrias = geometriasDoExtrato(paginas);
    let anterior: GeometriaDaPagina | null = null;
    for (const [i, pagina] of paginas.entries()) {
      anterior = geometriaDaPagina(pagina, anterior);
      expect(geometrias[i]).toEqual(anterior);
    }
  });

  /** Uma página com 3 débitos duvidosos («10/00», sem margem) e os saldos. */
  const debitosDuvidosos = (numero: number, titulos = cabecalhoSimples): PaginaLida =>
    paginaCom([...titulos(100), ...movimentos(140, 3, ['10/00', 1150], ['900,00', 1580])], numero);

  /** Uma página com 3 créditos legíveis, que acabam em `x`, e os saldos. */
  const creditosEm = (x: number, titulos = cabecalhoSimples): PaginaLida =>
    paginaCom([...titulos(100), ...movimentos(140, 3, ['12,34', x], ['910,00', 1580])], 2);

  it('uma página com menos de 2 colunas usa as margens do extrato (com 3 números ou mais)', () => {
    const cheia = paginaCom([
      ...cabecalhoSimples(100),
      ...movimentos(140, 3, ['12,34', 1150], ['900,00', 1580]),
    ]);
    const soSaldos = paginaCom(
      [...cabecalhoSimples(100), ...movimentos(140, 2, ['900,00', 1580])],
      2,
    );
    const [, geometria] = geometriasDoExtrato([cheia, soSaldos]);
    // O extrato: 3 números em 1150 e 5 em 1580.
    expect(geometria?.margens).toEqual([
      { x: 1150, numeros: 3 },
      { x: 1580, numeros: 5 },
    ]);
    // ⚠️ O título «Crédito» não tem margem perto, mas também não tem números duvidosos debaixo dele:
    // não há nada a recuperar, e fica como hoje (#196).
    expect(geometria?.colunas).toEqual([
      { x: 1150, numeros: 3, tipo: 'D' },
      { x: 1580, numeros: 5, tipo: 'S' },
    ]);
  });

  it('⚠️ com as margens do extrato todo, juntam-se as colunas dos títulos sem margem perto (#196)', () => {
    // A 1.ª página só tem a margem do saldo (os débitos duvidosos, «10/00», não fazem margem); a 2.ª
    // tem as do crédito e do saldo. A 1.ª passa às margens do extrato todo, sem a do débito: a coluna
    // dele vem do título «Débito», na margem dos números duvidosos debaixo dele.
    const [geometria, seguinte] = geometriasDoExtrato([debitosDuvidosos(1), creditosEm(1350)]);
    expect(geometria?.margens).toEqual([
      { x: 1350, numeros: 3 },
      { x: 1580, numeros: 6 },
    ]);
    expect(geometria?.colunas).toEqual([
      { x: 1150, numeros: 0, tipo: 'D', soDuvidosos: true },
      { x: 1350, numeros: 3, tipo: 'C' },
      { x: 1580, numeros: 6, tipo: 'S' },
    ]);
    // A 2.ª página tem as suas 2 margens: fica como está.
    expect(seguinte?.colunas).toEqual([
      { x: 1350, numeros: 3, tipo: 'C' },
      { x: 1580, numeros: 3, tipo: 'S' },
    ]);
  });

  it('⚠️ com as colunas dos títulos já perto das margens do extrato todo, fica como hoje (#196)', () => {
    // A margem do débito vem da 2.ª página; o título «Débito» da 1.ª já a tem perto (até 8 % de W,
    // como o tipo das colunas), por isso não há uma segunda coluna D nos números duvidosos.
    const debitos = paginaCom([
      ...cabecalhoSimples(100),
      ...movimentos(140, 3, ['10/00', 1140], ['900,00', 1580]),
    ]);
    const cheia = paginaCom(
      [
        ...cabecalhoSimples(100),
        ...movimentos(140, 3, ['12,34', 1150], ['56,78', 1350], ['910,00', 1580]),
      ],
      2,
    );
    const [geometria] = geometriasDoExtrato([debitos, cheia]);
    expect(geometria?.colunas).toEqual([
      { x: 1150, numeros: 3, tipo: 'D' },
      { x: 1350, numeros: 3, tipo: 'C' },
      { x: 1580, numeros: 6, tipo: 'S' },
    ]);
  });

  it('⚠️ dois títulos perto um do outro: a margem de um não serve ao outro (#196)', () => {
    // «Débito» acaba em 1150 e «Crédito» em 1280: a margem do crédito fica a 130 px do fim de
    // «Débito» (menos de 8 % de W), mas o título mais próximo dela é «Crédito». O débito não tem
    // margem, e a coluna dele vem do título.
    const titulos = (y: number): ItemDeTexto[] => [
      em('Data', 80, y),
      em('Descritivo', 440, y),
      ate('Débito', 1150, y),
      ate('Crédito', 1280, y),
      ate('Saldo', 1580, y),
    ];
    const [geometria] = geometriasDoExtrato([
      debitosDuvidosos(1, titulos),
      creditosEm(1280, titulos),
    ]);
    expect(geometria?.colunas).toEqual([
      { x: 1150, numeros: 0, tipo: 'D', soDuvidosos: true },
      { x: 1280, numeros: 3, tipo: 'C' },
      { x: 1580, numeros: 6, tipo: 'S' },
    ]);
  });

  it('⚠️ a coluna de um título a até 2 % de W de outra coluna é a mesma: não se junta (#196)', () => {
    // Os débitos duvidosos acabam em 1200 (o título mais próximo é «Débito»), e a margem do crédito,
    // da 2.ª página, em 1230 (o mais próximo é «Crédito»): a 30 px, menos da tolerância das colunas
    // (2 % de W, 33,12 px). Uma coluna D em 1200 partia os créditos ao meio.
    const debitos = paginaCom([
      ...cabecalhoSimples(100),
      ...movimentos(140, 3, ['10/00', 1200], ['900,00', 1580]),
    ]);
    const [geometria] = geometriasDoExtrato([debitos, creditosEm(1230)]);
    expect(geometria?.colunas).toEqual([
      { x: 1230, numeros: 3, tipo: 'C' },
      { x: 1580, numeros: 6, tipo: 'S' },
    ]);
  });

  it('⚠️ duas colunas de títulos a até 2 % de W uma da outra: só se junta a primeira (#196)', () => {
    // Os débitos duvidosos acabam em 1200 (mais perto de «Débito») e os créditos duvidosos em 1230
    // (mais perto de «Crédito»): 30 px, menos da tolerância das colunas. A 2.ª página dá ao extrato
    // a margem em 900 (sem título perto, V) e a do saldo.
    const duvidosos = paginaCom([
      ...cabecalhoSimples(100),
      ...movimentos(140, 2, ['10/00', 1200], ['900,00', 1580]),
      ...movimentos(220, 2, ['20/00', 1230], ['920,00', 1580]),
    ]);
    const [geometria] = geometriasDoExtrato([duvidosos, creditosEm(900)]);
    expect(geometria?.colunas).toEqual([
      { x: 900, numeros: 3, tipo: 'V' },
      { x: 1200, numeros: 0, tipo: 'D', soDuvidosos: true },
      { x: 1580, numeros: 7, tipo: 'S' },
    ]);
  });

  it('com todas as páginas só com a margem do saldo, ficam as colunas dos títulos de cada página (#180)', () => {
    // O extrato todo também só tem uma margem: nenhuma página passa às margens dele.
    const geometrias = geometriasDoExtrato([debitosDuvidosos(1), debitosDuvidosos(2)]);
    for (const geometria of geometrias) {
      expect(geometria?.margens).toEqual([{ x: 1580, numeros: 3 }]);
      expect(tipos(geometria)).toEqual(['D', 'C', 'S']);
    }
  });

  it('limite numerosPorColunaNoExtrato: sem 2 colunas com 3 números no extrato, fica tudo igual', () => {
    const duas = paginaCom([
      ...cabecalhoSimples(100),
      ...movimentos(140, 2, ['12,34', 1150], ['900,00', 1580]),
    ]);
    const soSaldos = paginaCom(
      [...cabecalhoSimples(100), ...movimentos(140, 2, ['900,00', 1580])],
      2,
    );
    const [, geometria] = geometriasDoExtrato([duas, soSaldos]);
    expect(geometria?.margens).toEqual([{ x: 1580, numeros: 2 }]);
  });

  it('sem páginas, não há geometrias', () => {
    expect(geometriasDoExtrato([])).toEqual([]);
  });
});
