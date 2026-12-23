import {
  criarGerador,
  LARGURA_PAGINA,
  type ExtratoFicticio,
  type LayoutExtrato,
  type PaginaFicticia,
  type PalavraFicticia,
} from '@bate-certo/dados-ficticios';
import { describe, expect, it } from 'vitest';

import { geometriasDoExtrato, type Coluna, type GeometriaDaPagina } from './geometria.ts';
import { agruparEmLinhas, limparLinhas, type ItemDeTexto, type PaginaLida } from './linhas.ts';
import type { ModoMontante } from './montantes.ts';
import {
  LEITURA_MOVIMENTOS,
  lerLinhasDoExtrato,
  limparDescritivo,
  type LinhasDoExtrato,
  type MovimentoBruto,
} from './movimentos.ts';

// Páginas inventadas: as do gerador (#63) e outras feitas à mão, com palavras de 14 px por carácter e
// 30 px de altura. Na largura de 1656 px: 2,5 % = 41,4 px; 4 % (2,5 % × 1,6) = 66,24 px. Com a
// altura 30: 1,3 × 30 = 39; 2,8 × 30 = 84; 3,5 × 30 = 105 px.

const W = LARGURA_PAGINA;
const LETRA = 14;
const ALTURA = 30;

/** Uma palavra que começa em `x`, na linha com o topo em `y`. */
const em = (texto: string, x: number, y: number, confianca?: number): ItemDeTexto => ({
  texto,
  x,
  y: y + ALTURA,
  altura: ALTURA,
  largura: texto.length * LETRA,
  ...(confianca !== undefined && { confianca }),
});

/** Uma palavra que acaba em `x1` (os montantes, alinhados à direita). */
const ate = (texto: string, x1: number, y: number): ItemDeTexto =>
  em(texto, x1 - texto.length * LETRA, y);

const paginaCom = (itens: readonly ItemDeTexto[], numero = 1): PaginaLida =>
  limparLinhas({ largura: W, numero, linhas: agruparEmLinhas(itens) });

const D = 1150;
const C = 1350;
const S = 1580;

const coluna = (x: number, tipo: Coluna['tipo']): Coluna => ({ x, numeros: 5, tipo });

/** A geometria das páginas feitas à mão: descritivo em 440 e as colunas D, C e S. */
const geometria = (mudancas: Partial<GeometriaDaPagina> = {}): GeometriaDaPagina => ({
  descritivoX: 440,
  montantesDoCabecalho: [],
  primeiraLinha: 0,
  linhasASaltar: [],
  inferida: false,
  margens: [],
  colunas: [coluna(D, 'D'), coluna(C, 'C'), coluna(S, 'S')],
  ...mudancas,
});

/** Uma linha de movimento: a data, o descritivo e os montantes, cada um a acabar no seu x. */
const movimento = (
  y: number,
  descritivo: string,
  ...montantes: [texto: string, x1: number][]
): ItemDeTexto[] => [
  em('05-03-2026', 80, y),
  em(descritivo, 440, y),
  ...montantes.map(([texto, x1]) => ate(texto, x1, y)),
];

/** Lê páginas feitas à mão, todas com a mesma geometria (ou a dada). */
function ler(
  paginas: readonly (readonly ItemDeTexto[])[],
  opcoes: { modo?: ModoMontante; geometrias?: (GeometriaDaPagina | null)[] } = {},
): LinhasDoExtrato {
  const lidas = paginas.map((itens, i) => paginaCom(itens, i + 1));
  const geometrias = opcoes.geometrias ?? lidas.map(() => geometria());
  return lerLinhasDoExtrato(lidas, geometrias, { modo: opcoes.modo ?? 'banco' });
}

const descritivos = (linhas: LinhasDoExtrato): string[] =>
  linhas.movimentos.map((m) => m.descritivo);

describe('LEITURA_MOVIMENTOS', () => {
  it('é um só objeto congelado, com as tolerâncias e as expressões da app', () => {
    expect(Object.isFrozen(LEITURA_MOVIMENTOS)).toBe(true);
    expect(Object.isFrozen(LEITURA_MOVIMENTOS.rotulos)).toBe(true);
    expect(LEITURA_MOVIMENTOS).toMatchObject({
      rotuloImplicito: 'SALDO INICIAL (IMPLICITO)',
      numerosDosRotulos: 0.35,
      confiancaDosRotulos: 0.6,
      toleranciaDaColuna: 0.025,
      fatorComConfiancaTotal: 1.6,
      antesDaPrimeiraColuna: 0.16,
      depoisDoDescritivo: 0.05,
      folgaDaZonaDasDatas: 2,
      alemDaZonaDasDatas: 0.02,
      fimDoDescritivoSemNumeros: 0.1,
      antesDoDescritivo: 0.01,
      folgaDoFimDoDescritivo: 2,
      continuacaoAntesDoDescritivo: 0.02,
      linhaPartida: 2.8,
      movimentoSemData: 3.5,
      linhasNoTopoDaPagina: 2,
      continuacao: 1.3,
      continuacaoAcima: 0.5,
    });
  });
});

describe('limparDescritivo', () => {
  it.each([
    ['', ''],
    ['   ', ''],
    ['COMPRA   LOJA\tNORTE', 'COMPRA LOJA NORTE'],
    ['-- * COMPRA LOJA :;', 'COMPRA LOJA'],
    ['«COMPRA»', 'COMPRA'],
    ['COMPRA LOJA.', 'COMPRA LOJA.'],
    ['COMPRA LOJA 12,34 EUR', 'COMPRA LOJA 12,34'],
    ['COMPRA LOJA eur', 'COMPRA LOJA'],
    ['EUROPA', 'EUROPA'],
    ['COMPRA | LOJA ! NORTE', 'COMPRA LOJA NORTE'],
    ['TRE ABC', 'TRF ABC'],
    ['TRE.ABC', 'TRF.ABC'],
    ['TREVO ABC', 'TREVO ABC'],
    ['TRF P/0 ABC', 'TRF. P/O ABC'],
    ['TRF. P/00 ABC', 'TRF. P/O ABC'],
    ['TRF P/O ABC', 'TRF. P/O ABC'],
    ['TRECR ABC', 'TRFCR ABC'],
    ['ABC TRE', 'ABC TRE'],
  ])('«%s» → «%s»', (texto, limpo) => {
    expect(limparDescritivo(texto)).toBe(limpo);
  });
});

describe('lerLinhasDoExtrato: movimentos', () => {
  it('sem páginas, não há nada', () => {
    expect(lerLinhasDoExtrato([], [])).toEqual({
      movimentos: [],
      rotulos: [],
      totais: null,
      estatisticas: { linhasComNumeros: 0, linhasComLixoNasDatas: 0 },
    });
  });

  it('uma página sem linhas, ou só com espaços, não tem nada', () => {
    const lido = ler([[], [em('   ', 440, 100)]]);
    expect(lido).toMatchObject({ movimentos: [], rotulos: [], totais: null });
  });

  it('movimento numa linha: datas, descritivo, montante, lado, saldo, posição e texto bruto', () => {
    const lido = ler([
      [
        em('05-03-2026', 80, 100),
        em('06-03-2026', 260, 100),
        em('COMPRA LOJA', 440, 100),
        ate('12,34', D, 100),
        ate('987,66', S, 100),
      ],
    ]);
    expect(lido.movimentos).toEqual([
      {
        datas: [
          { data: { tipo: 'completa', ano: 2026, mes: 3, dia: 5 }, x: 150 },
          { data: { tipo: 'completa', ano: 2026, mes: 3, dia: 6 }, x: 330 },
        ],
        descritivo: 'COMPRA LOJA',
        montante: { valor: 1234, confianca: 1, qualidade: 1 },
        lado: 'D',
        saldo: { valor: 98766, confianca: 1, qualidade: 1 },
        posicao: { pagina: 1, topo: 100, fundo: 130 },
        textoBruto: '05-03-2026 06-03-2026 COMPRA LOJA 12,34 987,66',
        semData: false,
      },
    ]);
    expect(lido.estatisticas).toEqual({ linhasComNumeros: 1, linhasComLixoNasDatas: 0 });
  });

  it('as datas nos extremos (29 de fevereiro, fim do ano, ano 0001) leem-se como estão, sem as resolver', () => {
    const lido = ler([
      [
        em('29-02-2028', 80, 100),
        em('31-12-2027', 260, 100),
        em('X', 440, 100),
        ate('1,00', S, 100),
        em('01-01-0001', 80, 140),
        em('Y', 440, 140),
        ate('2,00', S, 140),
      ],
    ]);
    expect(lido.movimentos.map((m) => m.datas.map((d) => d.data))).toEqual([
      [
        { tipo: 'completa', ano: 2028, mes: 2, dia: 29 },
        { tipo: 'completa', ano: 2027, mes: 12, dia: 31 },
      ],
      [{ tipo: 'completa', ano: 1, mes: 1, dia: 1 }],
    ]);
  });

  it('as colunas das datas da geometria da página passam para o movimento', () => {
    const colunasDasDatas = { lancamento: 150, valor: 330 };
    const lido = ler([movimento(100, 'COMPRA', ['1,00', S])], {
      geometrias: [geometria({ colunasDasDatas })],
    });
    expect(lido.movimentos[0]?.colunasDasDatas).toEqual(colunasDasDatas);
  });

  it('dois movimentos iguais ficam os dois', () => {
    const lido = ler([
      [
        ...movimento(100, 'COMPRA', ['1,00', D], ['9,00', S]),
        ...movimento(140, 'COMPRA', ['1,00', D], ['9,00', S]),
      ],
    ]);
    expect(descritivos(lido)).toEqual(['COMPRA', 'COMPRA']);
  });

  it('uma data dentro do descritivo não é data: a zona das datas acaba antes do descritivo', () => {
    const lido = ler([
      [em('05-03-2026', 80, 100), em('PAG 10-03-2026', 440, 100), ate('1,00', S, 100)],
    ]);
    expect(lido.movimentos[0]?.datas).toHaveLength(1);
    expect(lido.movimentos[0]?.descritivo).toBe('PAG 10-03-2026');
  });

  it('linha partida: data e descritivo numa linha, valores na seguinte (a menos de 2,8 × altura)', () => {
    const partida = (y: number): LinhasDoExtrato =>
      ler([
        [
          em('05-03-2026', 80, 100),
          em('TRANSF', 440, 100),
          em('PARA ANA', 440, y),
          ate('50,00', C, y),
          ate('1.050,00', S, y),
        ],
      ]);
    // O fundo da 1.ª linha é 130: 130 + 84 = 214.
    expect(partida(140).movimentos).toEqual([
      expect.objectContaining({
        descritivo: 'TRANSF PARA ANA',
        montante: { valor: 5000, confianca: 1, qualidade: 1 },
        lado: 'C',
        saldo: { valor: 105000, confianca: 1, qualidade: 1 },
        posicao: { pagina: 1, topo: 100, fundo: 170 },
        textoBruto: '05-03-2026 TRANSF / PARA ANA 50,00 1.050,00',
        semData: false,
      }),
    ]);
    expect(descritivos(partida(213))).toEqual(['TRANSF PARA ANA']);
    expect(partida(214).movimentos).toEqual([]);
  });

  it('linha partida em 3 linhas: o descritivo continua no meio, os valores vêm no fim e o texto bruto tem as 3', () => {
    const lido = ler([
      [
        em('05-03-2026', 80, 100),
        em('TRANSF', 440, 100),
        em('PARA ANA', 440, 140),
        em('REF 001', 440, 180),
        ate('50,00', C, 180),
        ate('1.050,00', S, 180),
      ],
    ]);
    expect(lido.movimentos).toEqual([
      expect.objectContaining({
        descritivo: 'TRANSF PARA ANA REF 001',
        textoBruto: '05-03-2026 TRANSF / PARA ANA / REF 001 50,00 1.050,00',
        posicao: { pagina: 1, topo: 100, fundo: 210 },
      }),
    ]);
  });

  it('linha partida: uma linha do meio sem letras (só pontuação) não entra no descritivo nem no texto bruto', () => {
    const lido = ler([
      [
        em('05-03-2026', 80, 100),
        em('TRANSF', 440, 100),
        em('-- .', 440, 140),
        em('REF 001', 440, 180),
        ate('50,00', C, 180),
        ate('1.050,00', S, 180),
      ],
    ]);
    expect(lido.movimentos).toEqual([
      expect.objectContaining({
        descritivo: 'TRANSF REF 001',
        textoBruto: '05-03-2026 TRANSF / REF 001 50,00 1.050,00',
      }),
    ]);
  });

  it('uma data só, DDMM sem separador e sem números na linha, não começa um movimento', () => {
    const comData = (data: string): LinhasDoExtrato =>
      ler([[em(data, 80, 100), em('TRANSF', 440, 100), ate('50,00', C, 140), ate('9,00', S, 140)]]);
    expect(comData('0503').movimentos).toEqual([]);
    expect(descritivos(comData('05-03'))).toEqual(['TRANSF']);
    const comNumeros = ler([[em('0503', 80, 100), em('TRANSF', 440, 100), ate('9,00', S, 100)]]);
    expect(descritivos(comNumeros)).toEqual(['TRANSF']);
  });

  it('um movimento sem montante nem saldo descarta-se (também no fim da página)', () => {
    const lido = ler([
      [em('05-03-2026', 80, 100), em('TRANSF', 440, 100)],
      movimento(100, 'X', ['1,00', S]),
    ]);
    expect(descritivos(lido)).toEqual(['X']);
    expect(lido.movimentos[0]?.posicao.pagina).toBe(2);
  });

  it('um movimento só com o saldo fica sem montante nem lado', () => {
    const [lido] = ler([movimento(100, 'JUROS', ['9,00', S])]).movimentos;
    expect(lido).toMatchObject({ montante: null, lado: null, saldo: { valor: 900 } });
  });

  it('um movimento só com o montante fica sem saldo', () => {
    const [lido] = ler([movimento(100, 'JUROS', ['9,00', C])]).movimentos;
    expect(lido).toMatchObject({ montante: { valor: 900 }, lado: 'C', saldo: null });
  });

  it('descritivo em 2 e 3 linhas: as linhas com letras a menos de 1,3 × altura juntam-se', () => {
    const comContinuacao = (y: number, y2: number): string[] =>
      descritivos(
        ler([
          [
            ...movimento(100, 'COMPRA', ['1,00', D], ['9,00', S]),
            em('LOJA 01', 440, y),
            em('NORTE', 440, y2),
          ],
        ]),
      );
    expect(comContinuacao(140, 180)).toEqual(['COMPRA LOJA 01 NORTE']);
    // O fundo do movimento é 130: 130 + 39 = 169; depois, o fundo da 2.ª linha.
    expect(comContinuacao(168, 207)).toEqual(['COMPRA LOJA 01 NORTE']);
    expect(comContinuacao(169, 300)).toEqual(['COMPRA']);
  });

  it('a continuação tem o topo a mais de 0,5 × a sua altura acima do fundo do movimento', () => {
    // Letra pequena (altura 10): com o fundo do movimento em 130, o topo tem de passar de 125.
    const comLetraPequena = (topo: number): string[] =>
      descritivos(
        ler([
          [
            ...movimento(100, 'COMPRA', ['1,00', D], ['9,00', S]),
            { texto: 'LOJA', x: 440, y: topo + 10, altura: 10, largura: 40 },
          ],
        ]),
      );
    expect(comLetraPequena(126)).toEqual(['COMPRA LOJA']);
    expect(comLetraPequena(125)).toEqual(['COMPRA']);
  });

  it('⚠️ como na app, a continuação de um movimento fechado limpa-se sozinha (e não entra no texto bruto)', () => {
    const [lido] = ler([
      [...movimento(100, 'COMPRA', ['1,00', D], ['9,00', S]), em('TRE ABC', 440, 140)],
    ]).movimentos;
    expect(lido).toMatchObject({
      descritivo: 'COMPRA TRF ABC',
      textoBruto: '05-03-2026 COMPRA 1,00 9,00',
    });
  });

  it('a continuação não passa para a página seguinte, nem junta linhas sem letras', () => {
    const lido = ler([
      [...movimento(100, 'COMPRA', ['1,00', D], ['9,00', S]), em('12', 440, 140), em('-', 80, 140)],
      [em('LOJA', 440, 0)],
    ]);
    expect(descritivos(lido)).toEqual(['COMPRA']);
  });

  it('movimento sem data, perto do anterior (a menos de 3,5 × altura): montante, saldo e letras', () => {
    const semData = (y: number, ...itens: ItemDeTexto[]): readonly MovimentoBruto[] =>
      ler([
        [
          ...movimento(100, 'COMPRA', ['1,00', D], ['9,00', S]),
          ...itens.map((i) => ({ ...i, y: y + ALTURA })),
        ],
      ]).movimentos;
    const linha = [em('COMISSAO', 440, 0), ate('0,50', D, 0), ate('8,50', S, 0)];
    // O fundo do anterior é 130: 130 + 105 = 235.
    expect(semData(140, ...linha)[1]).toMatchObject({
      datas: [],
      descritivo: 'COMISSAO',
      montante: { valor: 50 },
      lado: 'D',
      saldo: { valor: 850 },
      semData: true,
      textoBruto: 'COMISSAO 0,50 8,50',
    });
    expect(semData(234, ...linha)).toHaveLength(2);
    expect(semData(235, ...linha)).toHaveLength(1);
    expect(semData(140, em('COMISSAO', 440, 0), ate('8,50', S, 0))).toHaveLength(1);
    expect(semData(140, em('12', 440, 0), ate('0,50', D, 0), ate('8,50', S, 0))).toHaveLength(1);
  });

  it('sem movimento anterior, uma linha sem data não é movimento', () => {
    const lido = ler([[em('COMISSAO', 440, 100), ate('0,50', D, 100), ate('8,50', S, 100)]]);
    expect(lido.movimentos).toEqual([]);
  });

  it('movimento que continua no topo da página seguinte: sem data, até à 3.ª linha da tabela', () => {
    const naLinha = (antes: number): readonly MovimentoBruto[] =>
      ler([
        movimento(100, 'COMPRA', ['1,00', D], ['9,00', S]),
        [
          ...Array.from({ length: antes }, (_, i) => em('Banco', 80, 100 + i * 40)),
          em('COMISSAO', 440, 100 + antes * 40),
          ate('0,50', D, 100 + antes * 40),
          ate('8,50', S, 100 + antes * 40),
        ],
      ]).movimentos;
    expect(naLinha(0)[1]).toMatchObject({ semData: true, posicao: { pagina: 2 } });
    expect(naLinha(2)).toHaveLength(2);
    expect(naLinha(3)).toHaveLength(1);
  });

  it('só a página logo a seguir: com a página 2 vazia, o movimento sem data da 3 não se junta ao da 1 (desvio à app, decisão do dono no #140)', () => {
    const compra = movimento(100, 'COMPRA', ['1,00', D], ['9,00', S]);
    const semData = [em('COMISSAO', 440, 100), ate('0,50', D, 100), ate('8,50', S, 100)];
    const lido = ler([compra, [], semData]);
    expect(descritivos(lido)).toEqual(['COMPRA']);
    // Pelo número da página, e não pela posição na lista: a 3 também não segue a 1 sem a 2 no meio.
    const saltada = lerLinhasDoExtrato(
      [paginaCom(compra, 1), paginaCom(semData, 3)],
      [geometria(), geometria()],
    );
    expect(descritivos(saltada)).toEqual(['COMPRA']);
  });

  it('as linhas antes da tabela e as dos cabeçalhos não são movimentos', () => {
    const itens = [
      ...movimento(100, 'ANTES', ['1,00', S]),
      ...movimento(140, 'CABECALHO', ['2,00', S]),
      ...movimento(180, 'DENTRO', ['3,00', S]),
    ];
    const lido = ler([itens], {
      geometrias: [geometria({ primeiraLinha: 1, linhasASaltar: [1] })],
    });
    expect(descritivos(lido)).toEqual(['DENTRO']);
  });

  it('uma página sem geometria (ou sem colunas) não tem movimentos', () => {
    const pagina = movimento(100, 'COMPRA', ['1,00', S]);
    expect(ler([pagina], { geometrias: [null] }).movimentos).toEqual([]);
    expect(ler([pagina], { geometrias: [] }).movimentos).toEqual([]);
    expect(ler([pagina], { geometrias: [geometria({ colunas: [] })] }).movimentos).toEqual([]);
  });
});

describe('lerLinhasDoExtrato: números nas colunas', () => {
  const montanteEm = (texto: string, x1: number): MovimentoBruto['montante'] | undefined =>
    ler([[...movimento(100, 'X'), ate(texto, x1, 100), ate('9,00', S, 100)]]).movimentos[0]
      ?.montante;

  it('tolerância: até 2,5 % de W da coluna; com confiança 1, até 4 %', () => {
    // «12/34» lê-se com confiança 0,6; «12,34» com 1.
    expect(montanteEm('12/34', D + 41)).toMatchObject({ valor: 1234, confianca: 0.6 });
    expect(montanteEm('12/34', D + 42)).toBeNull();
    expect(montanteEm('12,34', D + 66)).toMatchObject({ valor: 1234, confianca: 1 });
    expect(montanteEm('12,34', D + 67)).toBeNull();
  });

  it('⚠️ uma coluna `soDuvidosos` só recebe os números lidos com dúvidas (#196)', () => {
    // A D em C − 50: um legível em C − 30 vai para a C, e um duvidoso para a D; em C − 70, perde-se.
    const lido = (texto: string, x1: number): MovimentoBruto | undefined =>
      ler([[...movimento(100, 'X'), ate(texto, x1, 100), ate('9,00', S, 100)]], {
        geometrias: [
          geometria({
            colunas: [
              { ...coluna(C - 50, 'D'), soDuvidosos: true },
              coluna(C, 'C'),
              coluna(S, 'S'),
            ],
          }),
        ],
      }).movimentos[0];
    expect(lido('10,00', C - 30)).toMatchObject({ montante: { valor: 1000 }, lado: 'C' });
    expect(lido('10/00', C - 30)).toMatchObject({ montante: { valor: 1000 }, lado: 'D' });
    expect(lido('10,00', C - 70)?.montante).toBeNull();
  });

  it('em cada coluna fica o número de maior confiança (no empate, o primeiro)', () => {
    const saldoDe = (...itens: ItemDeTexto[]): MovimentoBruto['saldo'] | undefined =>
      ler([[...movimento(100, 'X'), ...itens]]).movimentos[0]?.saldo;
    expect(saldoDe(ate('9/00', S - 40, 100), ate('5,00', S + 66, 100))).toMatchObject({
      valor: 500,
      confianca: 1,
    });
    expect(saldoDe(ate('5,00', S - 66, 100), ate('9/00', S + 20, 100))).toMatchObject({
      valor: 500,
    });
    expect(saldoDe(ate('5/00', S - 40, 100), ate('9/00', S + 20, 100))).toMatchObject({
      valor: 500,
    });
  });

  it('só se leem os números à direita do início do descritivo + 5 % de W', () => {
    // Com a coluna D em 540, a coluna mais à esquerda − 16 % de W dá 275,04; o limite é o do
    // descritivo: 440 + 82,8 = 522,8 (o número, que acaba em 520, fica de fora); com o descritivo em
    // 300, 382,8.
    const comDescritivoEm = (descritivoX: number): MovimentoBruto['montante'] | undefined =>
      ler([[em('05-03-2026', 80, 100), ate('1,00', 520, 100), ate('9,00', S, 100)]], {
        geometrias: [geometria({ descritivoX, colunas: [coluna(540, 'D'), coluna(S, 'S')] })],
      }).movimentos[0]?.montante;
    expect(comDescritivoEm(440)).toBeNull();
    expect(comDescritivoEm(300)).toMatchObject({ valor: 100 });
  });

  it('montante: o positivo de maior confiança', () => {
    const lido = (...itens: ItemDeTexto[]): MovimentoBruto | undefined =>
      ler([[...movimento(100, 'X'), ...itens, ate('9,00', S, 100)]]).movimentos[0];
    expect(lido(ate('0,00', D, 100), ate('5/00', C, 100))).toMatchObject({
      montante: { valor: 500, confianca: 0.6 },
      lado: 'C',
    });
    expect(lido(ate('1/00', D, 100), ate('2,00', C, 100))).toMatchObject({
      montante: { valor: 200 },
      lado: 'C',
    });
    expect(lido(ate('-', D, 100), ate('3,00', C, 100))).toMatchObject({
      montante: { valor: 300 },
      lado: 'C',
    });
    expect(lido(ate('0,00', D, 100), ate('0,00', C, 100))).toMatchObject({
      montante: { valor: 0 },
      lado: 'D',
    });
  });

  it('⚠️ no empate, fica o da coluna mais à esquerda (desvio à app, decisão do dono no #140)', () => {
    // A app escolhia pela ordem das chaves de um objeto (primeiro as colunas com o x inteiro): era um
    // erro. Agora conta só a posição da coluna, qualquer que seja o x e a ordem das colunas recebidas.
    const lado = (
      colunas: readonly Coluna[],
      debito = '1,00',
      credito = '2,00',
    ): MovimentoBruto['lado'] | undefined =>
      ler(
        [[...movimento(100, 'X'), ate(debito, D, 100), ate(credito, C, 100), ate('9,00', S, 100)]],
        { geometrias: [geometria({ colunas: [...colunas, coluna(S, 'S')] })] },
      ).movimentos[0]?.lado;
    expect(lado([coluna(D, 'D'), coluna(C, 'C')])).toBe('D');
    expect(lado([coluna(D + 0.5, 'D'), coluna(C, 'C')])).toBe('D');
    expect(lado([coluna(D + 0.5, 'D'), coluna(C + 0.5, 'C')])).toBe('D');
    expect(lado([coluna(C, 'C'), coluna(D, 'D')])).toBe('D');
    expect(lado([coluna(D, 'C'), coluna(C, 'D')])).toBe('C');
    expect(lado([coluna(D + 0.5, 'D'), coluna(C, 'C')], '1,00', '1,00')).toBe('D');
  });

  it('⚠️ no empate entre zeros, fica a ordem da app (achado do CodeRabbit, #144)', () => {
    // O desvio do #140 é só para dois positivos. Entre zeros, a ordem é a das chaves do objeto da
    // app: primeiro as colunas com o x inteiro, por ordem, e depois as outras. O valor lê-se sem
    // sinal (o sinal fica à parte), por isso um «-1,00» é positivo e segue o desvio.
    const lado = (
      colunas: readonly Coluna[],
      debito: string,
      credito: string,
    ): MovimentoBruto['lado'] | undefined =>
      ler(
        [[...movimento(100, 'X'), ate(debito, D, 100), ate(credito, C, 100), ate('9,00', S, 100)]],
        { geometrias: [geometria({ colunas: [...colunas, coluna(S, 'S')] })] },
      ).movimentos[0]?.lado;
    expect(lado([coluna(D + 0.5, 'D'), coluna(C, 'C')], '0,00', '0,00')).toBe('C');
    expect(lado([coluna(D + 0.5, 'D'), coluna(C, 'C')], '-1,00', '-1,00')).toBe('D');
    expect(lado([coluna(D, 'D'), coluna(C, 'C')], '0,00', '0,00')).toBe('D');
    expect(lado([coluna(C, 'C'), coluna(D, 'D')], '0,00', '0,00')).toBe('D');
  });

  it('⚠️ com duas colunas de saldo, fica a primeira pela ordem da app (o x inteiro primeiro)', () => {
    const saldo = ler(
      [
        [
          ...movimento(100, 'X'),
          ate('1,00', D, 100),
          ate('7,00', S - 100, 100),
          ate('9,00', S, 100),
        ],
      ],
      {
        geometrias: [
          geometria({ colunas: [coluna(D, 'D'), coluna(S - 99.5, 'S'), coluna(S, 'S')] }),
        ],
      },
    ).movimentos[0]?.saldo;
    expect(saldo).toMatchObject({ valor: 900 });
  });

  it('lado pelo sinal numa coluna sem lado (V); sem sinal, fica sem lado', () => {
    const ladoDe = (texto: string): MovimentoBruto['lado'] | undefined =>
      ler([[...movimento(100, 'X'), ate(texto, 1250, 100), ate('9,00', S, 100)]], {
        geometrias: [geometria({ colunas: [coluna(1250, 'V'), coluna(S, 'S')] })],
      }).movimentos[0]?.lado;
    expect(ladoDe('-12,34')).toBe('D');
    expect(ladoDe('12,34C')).toBe('C');
    expect(ladoDe('12,34')).toBeNull();
  });

  it('o saldo leva o sinal; um zero negativo fica zero', () => {
    const [lido] = ler([movimento(100, 'X', ['100,00-', S])]).movimentos;
    expect(lido?.saldo?.valor).toBe(-10000);
    const [zero] = ler([movimento(100, 'X', ['0,00-', S])]).movimentos;
    expect(Object.is(zero?.saldo?.valor, 0)).toBe(true);
  });

  it('estatísticas: linhas com números e, entre elas, com lixo na zona das datas e menos de 2 datas', () => {
    const lido = ler([
      [
        ...movimento(100, 'A', ['1,00', S]),
        em('/', 80, 140),
        em('B', 440, 140),
        ate('2,00', S, 140),
        em('05-03-2026', 80, 180),
        em('-', 220, 180),
        em('06-03-2026', 260, 180),
        em('C', 440, 180),
        ate('3,00', S, 180),
        em('.', 80, 220),
        em('D', 440, 220),
      ],
    ]);
    expect(lido.estatisticas).toEqual({ linhasComNumeros: 3, linhasComLixoNasDatas: 1 });
  });
});

describe('lerLinhasDoExtrato: rótulos de saldo e totais', () => {
  const rotulo = (texto: string, valor: string, y = 100): ItemDeTexto[] => [
    em(texto, 80, y),
    ate(valor, S, y),
  ];

  it('saldo inicial por rótulo: o último número à direita de 35 % de W, com o sinal', () => {
    const lido = ler([
      [
        em('SALDO ANTERIOR', 80, 60),
        ate('7,00', 500, 60),
        ate('1.000,00-', S, 60),
        ...movimento(140, 'X', ['1,00', S]),
      ],
    ]);
    expect(lido.rotulos).toEqual([
      {
        texto: 'SALDO ANTERIOR 7,00 1.000,00-',
        valor: -100000,
        depoisDeMovimentos: false,
        movimentosAntes: 0,
        confianca: 1,
      },
    ]);
    expect(descritivos(lido)).toEqual(['X']);
  });

  it('as linhas dos cabeçalhos saltam-se também para os rótulos; as de antes da tabela, não', () => {
    const itens = [
      ...rotulo('SALDO ANTERIOR', '1,00', 60),
      ...rotulo('Saldo inicial', '2,00', 100),
    ];
    const lido = ler([itens], {
      geometrias: [geometria({ primeiraLinha: 2, linhasASaltar: [1] })],
    });
    expect(lido.rotulos.map((r) => r.valor)).toEqual([100]);
  });

  it('um rótulo sem número à direita de 35 % de W, ou com confiança abaixo de 0,6, não fica', () => {
    const lido = ler([
      [em('SALDO ANTERIOR', 80, 60), ate('1,00', 500, 60), ...rotulo('TRANSPORTE', '123456', 100)],
    ]);
    expect(lido.rotulos).toEqual([]);
  });

  it.each([
    ['SALDO INICIAL'],
    ['Saldo de abertura'],
    ['SALDO EM 31-12-2025'],
    ['SALDO A TRANSPORTAR'],
    ['ACUMULADOS ANTERIORES'],
    ['TRANSPORTE'],
    ['A TRANSPORTAR'],
    ['SALDO CONTABILÍSTICO'],
  ])('«%s» é um rótulo de saldo', (texto) => {
    expect(ler([rotulo(texto, '1,00')]).rotulos.map((r) => r.valor)).toEqual([100]);
  });

  it('uma linha que começa por uma data só é rótulo com «SALDO ANTERIOR/INICIAL/FINAL…»', () => {
    const lido = ler([
      [
        em('01-03-2026', 80, 100),
        em('SALDO ANTERIOR', 440, 100),
        ate('5,00', S, 100),
        em('05-03-2026', 80, 140),
        em('TRANSPORTE', 440, 140),
        ate('1,00', D, 140),
        ate('4,00', S, 140),
      ],
    ]);
    expect(lido.rotulos.map((r) => r.valor)).toEqual([500]);
    expect(descritivos(lido)).toEqual(['TRANSPORTE']);
  });

  it('saldo por transporte: na página seguinte, depois dos movimentos', () => {
    const lido = ler([
      [...movimento(100, 'X', ['1,00', D], ['9,00', S]), ...rotulo('A TRANSPORTAR', '9,00', 140)],
      [...rotulo('TRANSPORTE', '9,00', 60), ...movimento(100, 'Y', ['2,00', D], ['7,00', S])],
    ]);
    expect(lido.rotulos).toMatchObject([
      { texto: 'A TRANSPORTAR 9,00', valor: 900, depoisDeMovimentos: true, movimentosAntes: 1 },
      { texto: 'TRANSPORTE 9,00', valor: 900, depoisDeMovimentos: true, movimentosAntes: 1 },
    ]);
    expect(descritivos(lido)).toEqual(['X', 'Y']);
  });

  it('um rótulo fecha a linha partida em curso', () => {
    const lido = ler([
      [
        ...movimento(100, 'X'),
        ...rotulo('TRANSPORTE', '1,00', 140),
        em('Y', 440, 180),
        ate('2,00', D, 180),
        ate('3,00', S, 180),
      ],
    ]);
    expect(lido.movimentos).toEqual([]);
  });

  it('saldo inicial implícito: antes dos movimentos, uma linha só com o saldo, sem datas nem letras', () => {
    const implicito = (...itens: ItemDeTexto[]): LinhasDoExtrato['rotulos'] =>
      ler([[...itens, ...movimento(140, 'X', ['1,00', D], ['9,00', S])]]).rotulos;
    expect(implicito(ate('10,00-', S, 100))).toEqual([
      {
        texto: 'SALDO INICIAL (IMPLICITO)',
        valor: -1000,
        depoisDeMovimentos: false,
        movimentosAntes: 0,
        confianca: 1,
      },
    ]);
    expect(
      implicito(em('Inicio', 80, 100), ate('0,00', D, 100), ate('10,00', S, 100)),
    ).toHaveLength(1);
    expect(implicito(ate('5,00', D, 100), ate('10,00', S, 100))).toEqual([]);
    expect(implicito(em('SALDO', 440, 100), ate('10,00', S, 100))).toEqual([]);
    expect(implicito(em('05-03', 80, 100), ate('10,00', S, 100))).toEqual([]);
    expect(implicito(ate('10,00', D, 100))).toEqual([]);
  });

  it('⚠️ como na app, «SALDO DISPONÍVEL» na margem, antes dos movimentos, é saldo inicial implícito', () => {
    // A palavra fica fora da zona do descritivo (e a linha não é um rótulo de saldo).
    const lido = ler([[em('SALDO DISPONÍVEL', 80, 100), ate('10,00', S, 100)]]);
    expect(lido.rotulos).toMatchObject([{ texto: 'SALDO INICIAL (IMPLICITO)', valor: 1000 }]);
  });

  it('depois de um movimento, uma linha só com saldo não é saldo inicial', () => {
    const lido = ler([[...movimento(100, 'X', ['1,00', D], ['9,00', S]), ate('9,00', S, 140)]]);
    expect(lido.rotulos).toEqual([]);
    expect(lido.movimentos).toHaveLength(1);
  });

  it('«saldo disponível» ignorado: não para a leitura nem é movimento', () => {
    const lido = ler([
      [
        ...movimento(100, 'X', ['1,00', D], ['9,00', S]),
        ...rotulo('SALDO ACTUAL DISPONÍVEL', '9,00', 140),
        ...rotulo('SALDO DISPONÍVEL', '9,00', 180),
        ...rotulo('SALDO FINAL AUTORIZADO', '9,00', 220),
        ...movimento(260, 'Y', ['2,00', D], ['7,00', S]),
      ],
    ]);
    expect(descritivos(lido)).toEqual(['X', 'Y']);
    expect(lido.rotulos.map((r) => r.texto)).toEqual([
      'SALDO ACTUAL DISPONIVEL 9,00',
      'SALDO FINAL AUTORIZADO 9,00',
    ]);
  });

  it('«SALDO FINAL» depois de movimentos para a leitura (também das páginas seguintes)', () => {
    const lido = ler([
      [
        ...movimento(100, 'X', ['1,00', D], ['9,00', S]),
        ...rotulo('SALDO FINAL', '9,00', 140),
        ...movimento(180, 'Y', ['2,00', D], ['7,00', S]),
        ...rotulo('SALDO ATUAL', '7,00', 220),
      ],
      movimento(100, 'Z', ['1,00', S]),
    ]);
    expect(descritivos(lido)).toEqual(['X']);
    expect(lido.rotulos).toMatchObject([{ texto: 'SALDO FINAL 9,00', depoisDeMovimentos: true }]);
  });

  it.each([['SALDO ACTUAL'], ['SALDO CONTABILISTICO']])(
    '«%s» depois de movimentos também para a leitura',
    (texto) => {
      const lido = ler([
        [
          ...movimento(100, 'X', ['1,00', S]),
          em(texto, 80, 140),
          ...movimento(180, 'Y', ['2,00', S]),
        ],
      ]);
      expect(descritivos(lido)).toEqual(['X']);
    },
  );

  it('«SALDO FINAL» antes de movimentos e «SALDO CONTABILÍSTICO DE ABERTURA» não param', () => {
    const lido = ler([
      [
        ...rotulo('SALDO FINAL', '5,00', 60),
        ...movimento(100, 'X', ['1,00', S]),
        ...rotulo('SALDO CONTABILÍSTICO DE ABERTURA', '1,00', 140),
        ...movimento(180, 'Y', ['2,00', S]),
      ],
    ]);
    expect(descritivos(lido)).toEqual(['X', 'Y']);
  });

  it('totais: depois do 1.º movimento, os 2 primeiros números (sem traços), só da 1.ª vez', () => {
    const lido = ler([
      [
        ...movimento(100, 'X', ['12,34', D], ['9,00', S]),
        em('TOTAL', 80, 140),
        ate('-', 900, 140),
        ate('12,34', D, 140),
        ate('50,00', C, 140),
        em('TOTAIS', 80, 180),
        ate('1,00', D, 180),
        ate('2,00', C, 180),
      ],
    ]);
    expect(lido.totais).toEqual({ debito: 1234, credito: 5000 });
    expect(lido.movimentos).toHaveLength(1);
  });

  it('totais: «MOVIMENTOS DO PERÍODO»; com um só número, não há totais', () => {
    const totais = (...itens: ItemDeTexto[]): LinhasDoExtrato['totais'] =>
      ler([[...movimento(100, 'X', ['1,00', S]), ...itens]]).totais;
    expect(
      totais(em('MOVIMENTOS DO PERÍODO', 80, 140), ate('1,00', D, 140), ate('2,00', C, 140)),
    ).toEqual({
      debito: 100,
      credito: 200,
    });
    expect(totais(em('TOTAL', 80, 140), ate('1,00', D, 140))).toBeNull();
  });

  it('antes do 1.º movimento, uma linha «TOTAL» não dá totais', () => {
    const lido = ler([
      [
        em('TOTAL', 80, 60),
        ate('1,00', D, 60),
        ate('2,00', C, 60),
        ...movimento(100, 'X', ['1,00', S]),
      ],
    ]);
    expect(lido.totais).toBeNull();
  });

  it('a linha de totais fecha a linha partida em curso', () => {
    const lido = ler([
      [
        ...movimento(100, 'X', ['1,00', S]),
        em('05-03-2026', 80, 140),
        em('Y', 440, 140),
        em('TOTAL', 80, 180),
        em('TAXA', 440, 220),
        ate('2,00', D, 220),
        ate('3,00', S, 220),
      ],
    ]);
    expect(descritivos(lido)).toEqual(['X', 'TAXA']);
    expect(lido.movimentos[1]?.semData).toBe(true);
  });
});

describe('lerLinhasDoExtrato: modo conta corrente', () => {
  const pagina = [
    ...movimento(100, 'X', ['1,00', D], ['9,00D', S]),
    ...movimento(140, 'Y', ['2,00', C], ['7,00C', S]),
  ];
  const ladosESaldos = (modo: ModoMontante): unknown[] =>
    ler([pagina], { modo }).movimentos.map((m) => [m.lado, m.saldo?.valor]);

  it('as colunas D/C trocam de lado e o D/C do saldo troca de sinal', () => {
    expect(ladosESaldos('banco')).toEqual([
      ['D', -900],
      ['C', 700],
    ]);
    expect(ladosESaldos('contaCorrente')).toEqual([
      ['C', 900],
      ['D', -700],
    ]);
  });

  it('sem estado global: uma leitura em conta corrente não muda a seguinte', () => {
    const antes = ladosESaldos('banco');
    ladosESaldos('contaCorrente');
    expect(ladosESaldos('banco')).toEqual(antes);
    const paginas = [paginaCom(pagina)];
    expect(lerLinhasDoExtrato(paginas, [geometria()]).movimentos.map((m) => m.lado)).toEqual([
      'D',
      'C',
    ]);
  });

  it('não altera as páginas nem as geometrias recebidas', () => {
    const paginas = [paginaCom([...pagina, em('MAIS', 440, 180)])];
    const geometrias = [geometria()];
    const copias = structuredClone({ paginas, geometrias });
    lerLinhasDoExtrato(paginas, geometrias, { modo: 'contaCorrente' });
    expect({ paginas, geometrias }).toEqual(copias);
  });
});

describe('lerLinhasDoExtrato, com as páginas do gerador', () => {
  const itemDe = (p: PalavraFicticia): ItemDeTexto => ({
    texto: p.texto,
    x: p.caixa.x0,
    y: p.caixa.y1,
    altura: p.caixa.y1 - p.caixa.y0,
    largura: p.caixa.x1 - p.caixa.x0,
    confianca: p.confianca * 100,
  });

  /**
   * Com esta semente, cada página tem créditos bastantes para a coluna C existir (com a dos testes, há
   * páginas com um só crédito, que não chega a ser coluna: ver `geometria.test.ts`).
   */
  const SEMENTE_COM_CREDITOS = 16;

  function doGerador(layout: LayoutExtrato): {
    extrato: ExtratoFicticio;
    paginas: readonly PaginaFicticia[];
  } {
    const gerador = criarGerador(SEMENTE_COM_CREDITOS);
    const [conta] = gerador.gabinetes()[0]?.empresas[0]?.contas ?? [];
    if (!conta) throw new Error('O gerador devia dar uma conta.');
    const extrato = gerador.extrato(conta, { movimentos: 24 });
    return { extrato, paginas: gerador.paginas(extrato, { layout, movimentosPorPagina: 8 }) };
  }

  function lerPaginas(
    paginas: readonly PaginaFicticia[],
    modo: ModoMontante = 'banco',
  ): LinhasDoExtrato {
    const lidas = paginas.map((p) => paginaCom(p.palavras.map(itemDe), p.numero));
    return lerLinhasDoExtrato(lidas, geometriasDoExtrato(lidas), { modo });
  }

  // O lado: pela coluna (D ou C); numa coluna só, pelo sinal (sem sinal, um crédito fica sem lado:
  // o ticket seguinte deduz o lado pelos saldos). ⚠️ No `sufixo-dc`, o D ou o C vem numa palavra à
  // parte («12,34 D»), que não parece um número: como na app, não se lê e o lado fica por saber.
  const ladoNoLayout: Record<LayoutExtrato, (valor: number) => 'D' | 'C' | null> = {
    'debito-credito': (valor) => (valor < 0 ? 'D' : 'C'),
    'datas-curtas': (valor) => (valor < 0 ? 'D' : 'C'),
    'coluna-com-sinal': (valor) => (valor < 0 ? 'D' : null),
    'sufixo-dc': () => null,
    'moeda-valor-saldo': (valor) => (valor < 0 ? 'D' : null),
    'valor-saldo-contabilistico': (valor) => (valor < 0 ? 'D' : null),
    'montante-saldo-moeda': (valor) => (valor < 0 ? 'D' : null),
    'montante-saldo-texto': (valor) => (valor < 0 ? 'D' : null),
    'debito-credito-valor': (valor) => (valor < 0 ? 'D' : 'C'),
  };

  it.each(Object.keys(ladoNoLayout) as LayoutExtrato[])(
    '%s: todos os movimentos, com o montante, o lado, o saldo e o descritivo',
    (layout) => {
      const { extrato, paginas } = doGerador(layout);
      const lido = lerPaginas(paginas);
      expect(
        lido.movimentos.map((m) => [m.montante?.valor, m.lado, m.saldo?.valor, m.descritivo]),
      ).toEqual(
        extrato.movimentos.map((m) => [
          Math.abs(m.valor),
          ladoNoLayout[layout](m.valor),
          m.saldo,
          limparDescritivo(m.descritivo.slice(0, 36)),
        ]),
      );
      expect(lido.movimentos.map((m) => m.posicao.pagina)).toEqual(
        extrato.movimentos.map((_, i) => Math.floor(i / 8) + 1),
      );
    },
  );

  it('os rótulos: transporte nas páginas e «SALDO FINAL»; ⚠️ o «SALDO ANTERIOR» perde-se', () => {
    const { extrato, paginas } = doGerador('debito-credito');
    const lido = lerPaginas(paginas);
    const saldoNaPagina = (n: number): number => extrato.movimentos[n * 8 - 1]?.saldo ?? Number.NaN;
    // Como na app, a linha do «SALDO ANTERIOR», 40 px acima dos títulos, junta-se ao cabeçalho
    // (#78) e salta-se: o saldo inicial fica para o ticket seguinte (deduzido do 1.º movimento).
    expect(
      lido.rotulos.map((r) => [
        r.texto.split(' ').slice(0, -1).join(' '),
        r.valor,
        r.movimentosAntes,
      ]),
    ).toEqual([
      ['A TRANSPORTAR', saldoNaPagina(1), 8],
      ['TRANSPORTE', saldoNaPagina(1), 8],
      ['A TRANSPORTAR', saldoNaPagina(2), 16],
      ['TRANSPORTE', saldoNaPagina(2), 16],
      ['SALDO FINAL', extrato.saldoFinal, 24],
    ]);
  });

  it('com os títulos a mais de 2,6 alturas do «SALDO ANTERIOR», este lê-se como rótulo', () => {
    const { extrato, paginas } = doGerador('debito-credito');
    const [primeira, ...outras] = paginas;
    if (!primeira) throw new Error('O gerador devia dar páginas.');
    const titulos = primeira.palavras.find((p) => p.texto === 'Descritivo')?.caixa.y0 ?? 0;
    const descida = (p: PalavraFicticia): PalavraFicticia =>
      p.caixa.y0 >= titulos
        ? { ...p, caixa: { ...p.caixa, y0: p.caixa.y0 + 40, y1: p.caixa.y1 + 40 } }
        : p;
    const lido = lerPaginas([{ ...primeira, palavras: primeira.palavras.map(descida) }, ...outras]);
    expect(lido.rotulos[0]).toMatchObject({
      valor: extrato.saldoInicial,
      depoisDeMovimentos: false,
      movimentosAntes: 0,
    });
    expect(lido.movimentos).toHaveLength(24);
  });

  it('em conta corrente, os lados trocam e os saldos ficam iguais (sem sufixo D/C)', () => {
    const { extrato, paginas } = doGerador('debito-credito');
    const lido = lerPaginas(paginas, 'contaCorrente');
    expect(lido.movimentos.map((m) => [m.lado, m.saldo?.valor])).toEqual(
      extrato.movimentos.map((m) => [m.valor < 0 ? 'C' : 'D', m.saldo]),
    );
  });
});
