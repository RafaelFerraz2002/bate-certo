import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  criarGerador,
  data,
  type AlteracaoRuido,
  type ExtratoFicticio,
  type LayoutExtrato,
  type OpcoesExtrato,
  type PaginaFicticia,
  type PalavraFicticia,
  type TipoRuido,
} from '@bate-certo/dados-ficticios';
import { cents, type Cents } from '@bate-certo/dinheiro';
import {
  criarDataCivil,
  paraMovimento,
  verificarExtrato,
  type ExtratoLido,
  type LadoMovimento,
} from '@bate-certo/dominio';
import { describe, expect, it } from 'vitest';

import { ErroDatasExtrato, type DatasDaLinha } from './datas.ts';
import { ErroExtratoSemMovimentos, lerExtratoDePaginas, movimentosLidos } from './ler-extrato.ts';
import { agruparEmLinhas, type ItemDeTexto, type PaginaLida } from './linhas.ts';
import type { MovimentoBruto, ValorLido } from './movimentos.ts';
import type { MovimentoReconciliado } from './reconciliacao.ts';

// Extratos inventados: os layouts saem do gerador (#63), com a semente fixa; as linhas feitas à mão
// são fictícias. Os montantes estão em cêntimos: 3000 é 30,00 €.

const REFERENCIA = join(import.meta.dirname, 'referencia');

const itemDe = (p: PalavraFicticia): ItemDeTexto => ({
  texto: p.texto,
  x: p.caixa.x0,
  y: p.caixa.y1,
  altura: p.caixa.y1 - p.caixa.y0,
  largura: p.caixa.x1 - p.caixa.x0,
  confianca: p.confianca * 100,
});

/** As páginas do gerador como o extrator as daria: as palavras agrupadas em linhas. */
const paginasLidas = (paginas: readonly PaginaFicticia[]): PaginaLida[] =>
  paginas.map((p) => ({
    largura: p.largura,
    numero: p.numero,
    linhas: agruparEmLinhas(p.palavras.map(itemDe)),
  }));

/** A semente do `movimentos.test.ts`: cada página tem créditos bastantes para a coluna C existir. */
const SEMENTE_COM_CREDITOS = 16;

interface CasoDeReferencia {
  readonly nome: string;
  readonly layout: LayoutExtrato;
  readonly extrato: OpcoesExtrato;
  readonly movimentosPorPagina?: number;
}

/** Os ficheiros de referência (#81): um por tipo de extrato. */
const CASOS: readonly CasoDeReferencia[] = [
  { nome: 'debito-credito', layout: 'debito-credito', extrato: { movimentos: 12 } },
  { nome: 'coluna-com-sinal', layout: 'coluna-com-sinal', extrato: { movimentos: 14 } },
  { nome: 'sufixo-dc', layout: 'sufixo-dc', extrato: { movimentos: 16 } },
  { nome: 'datas-curtas', layout: 'datas-curtas', extrato: { movimentos: 18 } },
  {
    nome: 'periodo-a-atravessar-o-ano',
    layout: 'datas-curtas',
    extrato: { movimentos: 14, inicio: data(2026, 12, 16), fim: data(2027, 1, 15) },
  },
  {
    nome: 'varias-paginas',
    layout: 'debito-credito',
    extrato: { movimentos: 24 },
    movimentosPorPagina: 8,
  },
];

/** O extrato fictício e as suas páginas, cada caso com o seu gerador (não dependem da ordem). */
function gerar(caso: Omit<CasoDeReferencia, 'nome'>): {
  extrato: ExtratoFicticio;
  paginas: readonly PaginaFicticia[];
} {
  const gerador = criarGerador(SEMENTE_COM_CREDITOS);
  const [conta] = gerador.gabinetes()[0]?.empresas[0]?.contas ?? [];
  if (!conta) throw new Error('O gerador devia dar uma conta.');
  const extrato = gerador.extrato(conta, caso.extrato);
  const paginas = gerador.paginas(extrato, {
    layout: caso.layout,
    ...(caso.movimentosPorPagina && { movimentosPorPagina: caso.movimentosPorPagina }),
  });
  return { extrato, paginas };
}

/** O extrato como fica num ficheiro JSON (as datas e os montantes em objetos e números simples). */
const emJson = (extrato: ExtratoLido): unknown => JSON.parse(JSON.stringify(extrato));

const referencia = (nome: string): ExtratoLido =>
  JSON.parse(readFileSync(join(REFERENCIA, `${nome}.json`), 'utf8')) as ExtratoLido;

const civil = (d: { ano: number; mes: number; dia: number }) => criarDataCivil(d.ano, d.mes, d.dia);

describe('lerExtratoDePaginas: ficheiros de referência fictícios', () => {
  it.each(CASOS)('$nome: dá o extrato do ficheiro de referência', (caso) => {
    const extrato = lerExtratoDePaginas(paginasLidas(gerar(caso).paginas));
    expect(emJson(extrato)).toEqual(referencia(caso.nome));
  });

  it.each(CASOS)('$nome: os movimentos são os do extrato fictício, todos ok', (caso) => {
    const { extrato: ficticio, paginas } = gerar(caso);
    const extrato = lerExtratoDePaginas(paginasLidas(paginas));
    expect(
      extrato.movimentos.map((m) => [
        m.dataLancamento,
        m.dataValor,
        paraMovimento(m).valor,
        m.saldoLido,
      ]),
    ).toEqual(
      ficticio.movimentos.map((m) => [
        civil(m.dataLancamento),
        civil(m.dataValor),
        m.valor,
        m.saldo,
      ]),
    );
    expect(extrato.movimentos.every((m) => m.estado === 'ok' && m.confianca === 1)).toBe(true);
    expect(extrato.periodo).toEqual({ inicio: civil(ficticio.inicio), fim: civil(ficticio.fim) });
    expect(extrato.saldoFinal).toEqual({ valor: ficticio.saldoFinal, origem: 'lido' });
    expect(extrato.metadados.iban).toBe(ficticio.conta.iban);
    expect(extrato.qualidade).toBe(1);
    expect(extrato.textoComPerdas).toBe(false);
  });

  it.each(CASOS)('R4 sobre a referência $nome: a cadeia de saldos confere', (caso) => {
    // Saldo inicial + Σ movimentos = saldo final, e cada linha com o saldo do extrato.
    expect(verificarExtrato(referencia(caso.nome))).toMatchObject({
      linhasComErro: [],
      saldoFinalBate: true,
      estado: 'confere',
    });
  });
});

describe('lerExtratoDePaginas: com ruído de OCR (semente fixa)', () => {
  /** O ruído nos montantes; as letras trocadas mudavam o descritivo. */
  const TIPOS: readonly TipoRuido[] = [
    'algarismo-trocado',
    'separador-perdido',
    'menos-como-aspas',
    'confianca-baixa',
  ];

  /** Os índices dos movimentos com uma palavra alterada pelo ruído (pela posição na página). */
  function movimentosTocados(
    extrato: ExtratoLido,
    paginas: readonly PaginaFicticia[],
    alteracoes: readonly AlteracaoRuido[],
  ): number[] {
    const tocados = alteracoes.flatMap(({ pagina, palavra }) => {
      const p = paginas[pagina];
      const caixa = p?.palavras[palavra]?.caixa;
      const i = extrato.movimentos.findIndex(
        ({ posicao }) =>
          posicao !== undefined &&
          posicao.pagina === p?.numero &&
          caixa !== undefined &&
          caixa.y0 >= posicao.topo &&
          caixa.y1 <= posicao.fundo,
      );
      return i === -1 ? [] : [i];
    });
    return [...new Set(tocados)].sort((a, b) => a - b);
  }

  it.each(CASOS)('$nome: o mesmo extrato, só com as linhas tocadas fora de ok', (caso) => {
    const { paginas } = gerar(caso);
    const limpo = lerExtratoDePaginas(paginasLidas(paginas));
    const comRuido = criarGerador(SEMENTE_COM_CREDITOS).comRuido(paginas, {
      tipos: TIPOS,
      probabilidade: 0.08,
    });
    const extrato = lerExtratoDePaginas(paginasLidas(comRuido.paginas));
    const essencial = (e: ExtratoLido) =>
      e.movimentos.map((m) => [m.dataLancamento, m.dataValor, m.valor, m.lado, m.saldoLido]);
    expect(essencial(extrato)).toEqual(essencial(limpo));
    expect(extrato.saldoFinal).toEqual(limpo.saldoFinal);
    const tocados = movimentosTocados(extrato, comRuido.paginas, comRuido.alteracoes);
    expect(tocados.length).toBeGreaterThan(0);
    const foraDeOk = extrato.movimentos.flatMap((m, i) => (m.estado === 'ok' ? [] : [i]));
    // Uma confiança baixa não muda o número: a linha pode ficar ok, com a confiança mais baixa.
    expect(tocados).toEqual(expect.arrayContaining(foraDeOk));
    expect(foraDeOk.every((i) => extrato.movimentos[i]?.estado === 'auto')).toBe(true);
    expect(foraDeOk.length).toBeGreaterThan(0);
  });
});

/** Uma palavra feita à mão, numa linha de 30 de altura. */
const palavra = (texto: string, x: number, y: number): ItemDeTexto => ({
  texto,
  x,
  y,
  altura: 30,
  largura: texto.length * 14,
});

describe('lerExtratoDePaginas: sem movimentos', () => {
  const linha = (texto: string, y: number): ItemDeTexto => palavra(texto, 80, y);

  it.each<[string, PaginaLida[]]>([
    ['sem páginas', []],
    [
      'uma página só com texto',
      [{ largura: 1656, numero: 1, linhas: agruparEmLinhas([linha('Banco Fictício', 130)]) }],
    ],
    [
      'uma tabela sem números (sem coluna de saldo)',
      [
        {
          largura: 1656,
          numero: 1,
          linhas: agruparEmLinhas([
            linha('Data Descritivo Débito Crédito', 130),
            linha('02-03-2026 Compra de material', 170),
            linha('05-03-2026 Renda do armazém', 210),
          ]),
        },
      ],
    ],
  ])('%s: dá erro em português', (_, paginas) => {
    expect(() => lerExtratoDePaginas(paginas)).toThrow(
      new ErroExtratoSemMovimentos(
        'Não encontrei movimentos neste PDF (é preciso um extrato com coluna de saldo).',
      ),
    );
  });

  it('uma tabela só com a coluna dos montantes (sem coluna de saldo): dá erro em português', () => {
    // O layout com o montante com sinal, sem a coluna mais à direita (o «Saldo» e os saldos).
    const { paginas } = gerar({ layout: 'coluna-com-sinal', extrato: { movimentos: 8 } });
    const semSaldo = paginas.map((p) => {
      const direita = Math.max(...p.palavras.map((w) => w.caixa.x1));
      return { ...p, palavras: p.palavras.filter((w) => w.caixa.x1 !== direita) };
    });
    expect(() => lerExtratoDePaginas(paginasLidas(semSaldo))).toThrow(
      new ErroExtratoSemMovimentos(
        'Não encontrei movimentos neste PDF (é preciso um extrato com coluna de saldo).',
      ),
    );
  });
});

describe('lerExtratoDePaginas: a coluna de saldo', () => {
  const ERRO = new ErroExtratoSemMovimentos(
    'Não encontrei movimentos neste PDF (é preciso um extrato com coluna de saldo).',
  );

  /** Os montantes da página fora da coluna mais à direita (a do saldo), lidos com «/» (0,6). */
  function comMontantesDuvidososNaPagina(pagina: PaginaFicticia): PaginaFicticia {
    const direita = Math.max(...pagina.palavras.map((w) => w.caixa.x1));
    return {
      ...pagina,
      palavras: pagina.palavras.map((w) =>
        w.caixa.x1 !== direita && /^-?[\d.]+,\d\d$/.test(w.texto)
          ? { ...w, texto: w.texto.replace(',', '/') }
          : w,
      ),
    };
  }

  /** O layout com o montante com sinal, com os montantes lidos com «/» em vez da vírgula (0,6). */
  function comMontantesDuvidosos(): { ficticio: ExtratoFicticio; paginas: PaginaFicticia[] } {
    const { extrato: ficticio, paginas } = gerar({
      layout: 'coluna-com-sinal',
      extrato: { movimentos: 8 },
    });
    return { ficticio, paginas: paginas.map(comMontantesDuvidososNaPagina) };
  }

  it('⚠️ com os saldos legíveis e os montantes duvidosos, lê todos os movimentos (#180)', () => {
    // Os montantes duvidosos não fazem margem: só a coluna do saldo fica, debaixo do título «Saldo».
    // A coluna dos montantes vem do título «Montante», e o 1.º movimento já não se perde.
    const { ficticio, paginas } = comMontantesDuvidosos();
    const extrato = lerExtratoDePaginas(paginasLidas(paginas));
    expect(extrato.movimentos.map((m) => [paraMovimento(m).valor, m.saldoLido])).toEqual(
      ficticio.movimentos.map((m) => [m.valor, m.saldo]),
    );
    expect(extrato.avisos.filter((a) => a.startsWith('Linha sem montante ignorada'))).toEqual([]);
  });

  it('sem o título da coluna dos montantes, fica como hoje: o 1.º movimento larga-se, com os avisos (#180)', () => {
    const { ficticio, paginas } = comMontantesDuvidosos();
    const semTitulo = paginas.map((p) => ({
      ...p,
      palavras: p.palavras.filter((w) => w.texto !== 'Montante'),
    }));
    const extrato = lerExtratoDePaginas(paginasLidas(semTitulo));
    // Pela ordem e com o valor e o saldo do extrato fictício, menos o 1.º, que fica a 0 e se larga.
    const lidos = extrato.movimentos.map((m) => [paraMovimento(m).valor, m.saldoLido]);
    expect(lidos).toEqual(ficticio.movimentos.slice(1).map((m) => [m.valor, m.saldo]));
    expect(extrato.avisos.filter((a) => a.startsWith('Linha sem montante ignorada'))).toHaveLength(
      1,
    );
    expect(extrato.avisos).toContain(
      'O extrato não indica o saldo inicial; foi deduzido do primeiro movimento. Confirme-o.',
    );
  });

  it('⚠️ o 1.º movimento com o montante duvidoso recupera-se pela coluna do título «Débito» (#180)', () => {
    // O exemplo do #180: débitos «-10/00» e «-20/00», saldos 90,00 e 70,00, sem saldo inicial
    // escrito. Antes, só saía o 2.º movimento e o saldo inicial 90,00.
    const linhas = agruparEmLinhas([
      palavra('Data', 80, 130),
      palavra('Descritivo', 300, 130),
      palavra('Débito', 1100, 130),
      palavra('Saldo', 1480, 130),
      palavra('02-03-2026', 80, 170),
      palavra('Compra', 300, 170),
      palavra('-10/00', 1100, 170),
      palavra('90,00', 1480, 170),
      palavra('05-03-2026', 80, 210),
      palavra('Renda', 300, 210),
      palavra('-20/00', 1100, 210),
      palavra('70,00', 1480, 210),
    ]);
    const extrato = lerExtratoDePaginas([{ largura: 1656, numero: 1, linhas }]);
    expect(extrato.movimentos.map((m) => [m.valor, m.lado, m.saldoLido])).toEqual([
      [1000, 'D', 9000],
      [2000, 'D', 7000],
    ]);
    expect(extrato.saldoInicial?.valor).toBe(10_000);
  });

  /**
   * O exemplo do #196, com o extrato do gerador: os débitos primeiro (a 1.ª página, só com eles e
   * com os montantes lidos com «/» em vez da vírgula) e os créditos depois (as páginas seguintes,
   * legíveis). Os movimentos ficam com as datas pela ordem de antes e os saldos voltam a fazer-se.
   * Com `debitosLegiveis`, a 2.ª página leva também 3 débitos legíveis (dos créditos, trocados).
   */
  function debitosDuvidososNaPrimeiraPagina(debitosLegiveis = false): {
    ficticio: ExtratoFicticio;
    paginas: PaginaFicticia[];
  } {
    const gerador = criarGerador(SEMENTE_COM_CREDITOS);
    const [conta] = gerador.gabinetes()[0]?.empresas[0]?.contas ?? [];
    if (!conta) throw new Error('O gerador devia dar uma conta.');
    const original = gerador.extrato(conta, { movimentos: 12 });
    const debitos = original.movimentos.filter((m) => m.valor < 0);
    const creditos = original.movimentos
      .filter((m) => m.valor > 0)
      .map((m, i) => (debitosLegiveis && i < 3 ? { ...m, valor: cents(-Math.abs(m.valor)) } : m));
    if (debitos.length < 2 || creditos.length < 3) {
      throw new Error('O extrato do gerador devia ter 2 débitos e 3 créditos ou mais.');
    }
    let saldo: number = original.saldoInicial;
    const movimentos = [...debitos, ...creditos].map((m, i) => {
      const { dataLancamento, dataValor } = original.movimentos[i] ?? m;
      saldo += m.valor;
      return { ...m, dataLancamento, dataValor, saldo: cents(saldo) };
    });
    const ficticio = { ...original, movimentos, saldoFinal: cents(saldo) };
    const paginas = gerador.paginas(ficticio, {
      layout: 'debito-credito',
      movimentosPorPagina: debitos.length,
    });
    const [primeira, ...outras] = paginas;
    if (!primeira) throw new Error('O gerador devia dar a 1.ª página.');
    // Na 1.ª página, os montantes fora da coluna do saldo são os débitos.
    return { ficticio, paginas: [comMontantesDuvidososNaPagina(primeira), ...outras] };
  }

  it.each([
    // A 1.ª página só tem a margem do saldo; as seguintes, as do crédito e do saldo. A 1.ª passa às
    // margens do extrato todo (como na app), e a coluna do débito vem do título dela. Antes, o 1.º
    // movimento largava-se, com o aviso «Linha sem montante ignorada».
    {
      debitosLegiveis: false,
      caso: '⚠️ o débito duvidoso da 1.ª página lê-se pelo título «Débito»',
    },
    // A 2.ª página tem débitos legíveis: a margem do débito está no extrato todo, perto do título.
    { debitosLegiveis: true, caso: 'com a margem do débito noutra página, fica como hoje' },
  ])('com as margens do extrato todo: $caso (#196)', ({ debitosLegiveis }) => {
    const { ficticio, paginas } = debitosDuvidososNaPrimeiraPagina(debitosLegiveis);
    const extrato = lerExtratoDePaginas(paginasLidas(paginas));
    expect(extrato.movimentos.map((m) => [paraMovimento(m).valor, m.saldoLido])).toEqual(
      ficticio.movimentos.map((m) => [m.valor, m.saldo]),
    );
    expect(extrato.saldoInicial?.valor).toBe(ficticio.saldoInicial);
    // O saldo anterior do gerador não se lê como saldo inicial: é o aviso de hoje.
    expect(extrato.avisos).toEqual([
      'O extrato não indica o saldo inicial; foi deduzido do primeiro movimento. Confirme-o.',
    ]);
  });

  it('⚠️ a coluna do título só recebe os números duvidosos: um crédito legível fica crédito (#196)', () => {
    // O caso do review do CodeRabbit ao PR #199. A 1.ª página: um crédito legível que acaba em 1220
    // (sozinho, não faz margem) e 11 débitos duvidosos em 1200; a 2.ª dá a margem dos créditos em
    // 1250. A coluna D do título fica em 1200, mais perto do crédito do que a C: sem a regra, o
    // crédito passava a débito, e o saldo inicial deduzido a 120,00.
    const montante = (texto: string, x1: number, y: number): ItemDeTexto =>
      palavra(texto, x1 - texto.length * 14, y);
    const titulos = (y: number): ItemDeTexto[] => [
      palavra('Data', 80, y),
      palavra('Descritivo', 440, y),
      montante('Débito', 1150, y),
      montante('Crédito', 1350, y),
      montante('Saldo', 1580, y),
    ];
    const linhaDe = (dia: number, y: number, valor: [string, number], saldo: string) => [
      palavra(`${String(dia).padStart(2, '0')}-03-2026`, 80, y),
      palavra('Movimento', 440, y),
      montante(...valor, y),
      montante(saldo, 1580, y),
    ];
    const euros = (centimos: number): string => (centimos / 100).toFixed(2).replace('.', ',');
    const primeira = [
      ...titulos(130),
      ...linhaDe(1, 170, ['10,00', 1220], '110,00'),
      ...Array.from({ length: 11 }, (_, i) =>
        linhaDe(i + 2, 210 + i * 40, ['1/00', 1200], euros(10_900 - i * 100)),
      ).flat(),
    ];
    const segunda = [
      ...titulos(130),
      ...Array.from({ length: 3 }, (_, i) =>
        linhaDe(i + 13, 170 + i * 40, ['5,00', 1250], euros(10_400 + i * 500)),
      ).flat(),
    ];
    const extrato = lerExtratoDePaginas([
      { largura: 1656, numero: 1, linhas: agruparEmLinhas(primeira) },
      { largura: 1656, numero: 2, linhas: agruparEmLinhas(segunda) },
    ]);
    expect(extrato.saldoInicial?.valor).toBe(10_000);
    const valores = [1000, ...Array<number>(11).fill(-100), 500, 500, 500];
    expect(extrato.movimentos.map((m) => paraMovimento(m).valor)).toEqual(valores);
  });

  it('com Débito e Crédito, mas sem Saldo, dá erro (decisão do dono, #173)', () => {
    // O layout com Débito e Crédito, sem a coluna mais à direita (o «Saldo» e os saldos): a coluna
    // mais à direita fica debaixo de «Crédito». A app lia-a como a do saldo, e os movimentos saíam
    // errados sem erro nenhum.
    const { paginas } = gerar({ layout: 'debito-credito', extrato: { movimentos: 12 } });
    const semSaldo = paginas.map((p) => {
      const direita = Math.max(...p.palavras.map((w) => w.caixa.x1));
      return { ...p, palavras: p.palavras.filter((w) => w.caixa.x1 !== direita) };
    });
    expect(() => lerExtratoDePaginas(paginasLidas(semSaldo))).toThrow(ERRO);
    // Com «Débito» à direita (as colunas trocadas, sem acentos e em maiúsculas), também.
    const TROCADOS: Readonly<Record<string, string>> = { Crédito: 'DEBITO', Débito: 'CREDITO' };
    const trocadas = semSaldo.map((p) => ({
      ...p,
      palavras: p.palavras.map((w) => ({ ...w, texto: TROCADOS[w.texto] ?? w.texto })),
    }));
    expect(() => lerExtratoDePaginas(paginasLidas(trocadas))).toThrow(ERRO);
  });

  it('com a 1.ª página sem cabeçalho e «Crédito» à direita numa página seguinte, dá erro (#173)', () => {
    // A 1.ª página, sem cabeçalho, tem a tabela deduzida, sem títulos: a coluna mais à direita não
    // diz o que é. O cabeçalho da 2.ª diz que é a do crédito, e isso prevalece.
    const linhasSemTitulos = (y: number): ItemDeTexto[] => [
      palavra('02-03-2026', 80, y),
      palavra('Compra', 300, y),
      palavra('10,00', 1100, y),
      palavra('03-03-2026', 80, y + 40),
      palavra('Venda', 300, y + 40),
      palavra('20,00', 1300, y + 40),
      palavra('04-03-2026', 80, y + 80),
      palavra('Renda', 300, y + 80),
      palavra('30,00', 1100, y + 80),
    ];
    const primeira = { largura: 1656, numero: 1, linhas: agruparEmLinhas(linhasSemTitulos(130)) };
    const cabecalho = [
      palavra('Data', 80, 130),
      palavra('Descritivo', 300, 130),
      palavra('Débito', 1086, 130),
      palavra('Crédito', 1272, 130),
    ];
    const segunda = {
      largura: 1656,
      numero: 2,
      linhas: agruparEmLinhas([...cabecalho, ...linhasSemTitulos(170)]),
    };
    expect(() => lerExtratoDePaginas([primeira, segunda])).toThrow(ERRO);
    // Sem nenhuma página a dizer que é Débito ou Crédito, a tabela deduzida lê-se, como antes.
    expect(lerExtratoDePaginas([primeira]).movimentos.length).toBeGreaterThan(0);
  });

  it.each(['Saldo', 'Valor', 'SALDOS'])(
    'com Débito e Crédito e uma coluna mais à direita debaixo de «%s» (como os do Millennium e da CCA), lê-se (#173)',
    (titulo) => {
      const { extrato: ficticio, paginas } = gerar({
        layout: 'debito-credito',
        extrato: { movimentos: 12 },
      });
      const comTitulo = paginas.map((p) => ({
        ...p,
        palavras: p.palavras.map((w) => (w.texto === 'Saldo' ? { ...w, texto: titulo } : w)),
      }));
      const extrato = lerExtratoDePaginas(paginasLidas(comTitulo));
      expect(extrato.movimentos.map((m) => [paraMovimento(m).valor, m.saldoLido])).toEqual(
        ficticio.movimentos.map((m) => [m.valor, m.saldo]),
      );
    },
  );

  it('todas as linhas largadas por não terem montante (o saldo não muda): dá erro', () => {
    const linhas = agruparEmLinhas([
      palavra('Data', 80, 130),
      palavra('Descritivo', 300, 130),
      palavra('Saldo', 1480, 130),
      palavra('02-03-2026', 80, 170),
      palavra('Compra', 300, 170),
      palavra('100,00', 1500, 170),
      palavra('05-03-2026', 80, 210),
      palavra('Renda', 300, 210),
      palavra('100,00', 1500, 210),
    ]);
    expect(() => lerExtratoDePaginas([{ largura: 1656, numero: 1, linhas }])).toThrow(ERRO);
  });
});

describe('lerExtratoDePaginas: opções', () => {
  /** Uma página com datas sem ano, sem período nem datas com ano. */
  function semAno(): PaginaLida[] {
    const { paginas } = gerar({ layout: 'datas-curtas', extrato: {} });
    return paginasLidas(paginas).map((p) => ({
      ...p,
      linhas: p.linhas.filter((l) => !/Período/.test(l.texto)),
    }));
  }

  it('sem o ano no extrato, usa o `anoPorOmissao`; sem ele, dá o erro das datas', () => {
    expect(() => lerExtratoDePaginas(semAno())).toThrow(ErroDatasExtrato);
    const extrato = lerExtratoDePaginas(semAno(), { anoPorOmissao: 2031 });
    expect(extrato.movimentos.every((m) => m.dataLancamento.ano === 2031)).toBe(true);
  });

  it('não altera a entrada', () => {
    const paginas = paginasLidas(gerar(CASOS[0] as CasoDeReferencia).paginas);
    const copia = structuredClone(paginas);
    lerExtratoDePaginas(paginas);
    expect(paginas).toEqual(copia);
  });
});

describe('movimentosLidos: de cada linha reconciliada ao movimento lido', () => {
  const c = (valor: number): Cents => cents(valor);
  const dia = criarDataCivil(2026, 3, 5);
  const datas: DatasDaLinha = { dataLancamento: dia, dataValor: dia, dataPreenchida: false };
  const valorLido = (valor: number, confianca: number): ValorLido => ({
    valor: c(valor),
    confianca,
    qualidade: 1,
  });

  function reconciliado(
    lido: { montante: ValorLido | null; lado: LadoMovimento | null; saldo: ValorLido | null },
    valor: number,
    estado: MovimentoReconciliado['estado'] = 'ok',
  ): MovimentoReconciliado {
    const bruto: MovimentoBruto = {
      datas: [],
      descritivo: 'TRF RECEBIDA',
      ...lido,
      posicao: { pagina: 1, topo: 100, fundo: 130 },
      textoBruto: '',
      semData: false,
    };
    return { lido: bruto, valor: c(valor), lado: 'C', saldo: c(10_000), estado };
  }

  it('passa o valor, o lado e o saldo reconciliados, com as datas, o estado e a posição', () => {
    const r = reconciliado(
      { montante: valorLido(3000, 1), lado: 'C', saldo: valorLido(10_000, 1) },
      3000,
    );
    const { movimentos, avisos } = movimentosLidos([r], [datas]);
    expect(movimentos).toEqual([
      {
        dataLancamento: dia,
        dataValor: dia,
        valor: 3000,
        lado: 'C',
        descritivo: 'TRF RECEBIDA',
        saldoLido: 10_000,
        confianca: 1,
        estado: 'ok',
        posicao: { pagina: 1, topo: 100, fundo: 130 },
        dataPreenchida: false,
      },
    ]);
    expect(avisos).toEqual([]);
  });

  it('2A: a confiança é a mais baixa das duas lidas, a do montante e a do saldo', () => {
    const r = (montante: number, saldo: number) =>
      reconciliado(
        { montante: valorLido(3000, montante), lado: 'C', saldo: valorLido(10_000, saldo) },
        3000,
        'auto',
      );
    const { movimentos } = movimentosLidos(
      [r(0.6, 1), r(1, 0.4), r(0.9, 0.9)],
      [datas, datas, datas],
    );
    expect(movimentos.map((m) => m.confianca)).toEqual([0.6, 0.4, 0.9]);
  });

  it('2A: sem o montante ou sem o saldo lidos, a confiança é 0', () => {
    const semMontante = reconciliado(
      { montante: null, lado: null, saldo: valorLido(10_000, 1) },
      3000,
      'auto',
    );
    const semSaldo = reconciliado(
      { montante: valorLido(3000, 1), lado: 'C', saldo: null },
      3000,
      'auto',
    );
    const { movimentos } = movimentosLidos([semMontante, semSaldo], [datas, datas]);
    expect(movimentos.map((m) => m.confianca)).toEqual([0, 0]);
  });

  it('1A: com o valor 0, fica com o montante lido e o lado lido, em rever', () => {
    const r = reconciliado(
      { montante: valorLido(2500, 1), lado: 'D', saldo: valorLido(10_000, 1) },
      0,
      'rever',
    );
    const { movimentos, avisos } = movimentosLidos([r], [datas]);
    expect(movimentos.map((m) => [m.valor, m.lado, m.estado, m.saldoLido])).toEqual([
      [2500, 'D', 'rever', 10_000],
    ]);
    expect(avisos).toEqual([]);
  });

  it('1A: a linha que fica parte a cadeia de saldos, e a verificação mostra-a como erro', () => {
    const r = reconciliado(
      { montante: valorLido(2500, 1), lado: 'D', saldo: valorLido(10_000, 1) },
      0,
      'rever',
    );
    const { movimentos } = movimentosLidos([r], [datas]);
    const verificacao = verificarExtrato({
      metadados: {},
      saldoInicial: { valor: c(10_000), origem: 'lido' },
      saldoFinal: { valor: c(10_000), origem: 'lido' },
      movimentos,
      avisos: [],
    });
    expect(verificacao.linhasComErro.map((l) => l.movimento)).toEqual([0]);
    expect(verificacao.estado).toBe('nao_confere');
  });

  it('1A: com o valor 0 e sem lado lido, fica o lado da reconciliação', () => {
    const r = reconciliado(
      { montante: valorLido(2500, 1), lado: null, saldo: valorLido(10_000, 1) },
      0,
      'rever',
    );
    expect(movimentosLidos([r], [datas]).movimentos.map((m) => [m.valor, m.lado])).toEqual([
      [2500, 'C'],
    ]);
  });

  it.each<[string, ValorLido | null]>([
    ['montante lido 0', valorLido(0, 1)],
    ['sem montante lido', null],
  ])('1A: com o valor 0 e %s, a linha larga-se com um aviso', (_, montante) => {
    const r = reconciliado({ montante, lado: null, saldo: valorLido(10_000, 1) }, 0, 'rever');
    const ok = reconciliado(
      { montante: valorLido(3000, 1), lado: 'C', saldo: valorLido(13_000, 1) },
      3000,
    );
    const { movimentos, avisos } = movimentosLidos([r, ok], [datas, datas]);
    expect(movimentos.map((m) => m.valor)).toEqual([3000]);
    expect(avisos).toEqual(['Linha sem montante ignorada: 05/03/2026 TRF RECEBIDA']);
  });

  it('1A: o aviso de uma linha sem descritivo acaba na data, sem espaço a mais', () => {
    const r = reconciliado({ montante: null, lado: null, saldo: valorLido(10_000, 1) }, 0, 'rever');
    const semDescritivo = { ...r, lido: { ...r.lido, descritivo: '' } };
    expect(movimentosLidos([semDescritivo], [datas]).avisos).toEqual([
      'Linha sem montante ignorada: 05/03/2026',
    ]);
  });

  it('uma linha sem datas resolvidas é um erro de programação', () => {
    const r = reconciliado(
      { montante: valorLido(3000, 1), lado: 'C', saldo: valorLido(10_000, 1) },
      3000,
    );
    expect(() => movimentosLidos([r], [])).toThrow(RangeError);
  });
});
