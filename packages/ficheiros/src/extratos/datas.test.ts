import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { criarDataCivil, type DataCivil } from '@bate-certo/dominio';
import { describe, expect, it } from 'vitest';

import {
  DATAS_EXTRATO,
  ErroDatasExtrato,
  lerDataExtrato,
  resolverDatas,
  type LinhaComDatas,
  type PeriodoDoCabecalho,
} from './datas.ts';
import { agruparEmLinhas } from './linhas.ts';

// Datas inventadas.

const d = (ano: number, mes: number, dia: number): DataCivil => criarDataCivil(ano, mes, dia);

describe('lerDataExtrato', () => {
  it.each([
    ['AAAA-MM-DD', '2026-03-05', { tipo: 'completa', ano: 2026, mes: 3, dia: 5 }],
    ['AAAA/M/D', '2026/3/5', { tipo: 'completa', ano: 2026, mes: 3, dia: 5 }],
    ['DD-MM-AAAA', '05-03-2026', { tipo: 'completa', ano: 2026, mes: 3, dia: 5 }],
    ['D.M.AAAA', '5.3.2026', { tipo: 'completa', ano: 2026, mes: 3, dia: 5 }],
    ['DD-MM-AA', '05-03-26', { tipo: 'anoCurto', a: 5, b: 3, c: 26 }],
    ['AA.MM.DD', '26.03.05', { tipo: 'anoCurto', a: 26, b: 3, c: 5 }],
    ['DDMM-AAAA', '0503-2026', { tipo: 'completa', ano: 2026, mes: 3, dia: 5 }],
    ['AAAAMMDD', '20260305', { tipo: 'completa', ano: 2026, mes: 3, dia: 5 }],
    ['D-MM', '5-03', { tipo: 'curta', a: 5, b: 3, fraca: false }],
    ['DD.MM', '05.03', { tipo: 'curta', a: 5, b: 3, fraca: false }],
    ['DD,MM', '05,03', { tipo: 'curta', a: 5, b: 3, fraca: false }],
    ['D DE MÊS DE AAAA', '5 DE MARCO DE 2026', { tipo: 'completa', ano: 2026, mes: 3, dia: 5 }],
    ['com acentos', '5 de março de 2026', { tipo: 'completa', ano: 2026, mes: 3, dia: 5 }],
    ['com pontuação à volta', '(05-03-2026),', { tipo: 'completa', ano: 2026, mes: 3, dia: 5 }],
  ] as const)('%s: «%s»', (_, texto, esperado) => {
    expect(lerDataExtrato(texto)).toEqual(esperado);
  });

  it('AAAA-MMDD lê-se: com um dia e um mês possíveis, ganha ao DDMM-AAAA (erro da app; #128)', () => {
    // Na app, o DDMM-AAAA vinha primeiro e lia «2026-0305» como dia 20, mês 26, ano 305.
    expect(lerDataExtrato('2026-0305')).toEqual({ tipo: 'completa', ano: 2026, mes: 3, dia: 5 });
    expect(lerDataExtrato('0503-2026')).toEqual({ tipo: 'completa', ano: 2026, mes: 3, dia: 5 });
    expect(lerDataExtrato('3112-2026')).toEqual({ tipo: 'completa', ano: 2026, mes: 12, dia: 31 });
    // Sem AAAA-MMDD possível (ano 3113), fica o DDMM-AAAA, mesmo com o mês impossível (13), como na
    // app: é uma data lida, que se descarta depois e ocupa o seu lugar entre as datas da linha.
    expect(lerDataExtrato('3113-2026')).toEqual({ tipo: 'completa', ano: 2026, mes: 13, dia: 31 });
    // Possível nos dois, o AAAA-MMDD ganha: «2012-1203» é 3/12/2012, e não 20/12/1203.
    expect(lerDataExtrato('2012-1203')).toEqual({ tipo: 'completa', ano: 2012, mes: 12, dia: 3 });
    expect(lerDataExtrato('2001-0101')).toEqual({ tipo: 'completa', ano: 2001, mes: 1, dia: 1 });
    // Com o mês do AAAA-MMDD impossível (20), fica o DDMM-AAAA.
    expect(lerDataExtrato('2012-2012')).toEqual({ tipo: 'completa', ano: 2012, mes: 12, dia: 20 });
  });

  it('DDMM «fraca» só na zona das datas', () => {
    expect(lerDataExtrato('0503')).toBeNull();
    expect(lerDataExtrato('0503', { naZonaDasDatas: true })).toEqual({
      tipo: 'curta',
      a: 5,
      b: 3,
      fraca: true,
    });
    expect(lerDataExtrato('05031', { naZonaDasDatas: true })).toBeNull();
  });

  it('tolerância anoSemSeparadores: AAAAMMDD só com o ano entre 1990 e 2100 (exclusive)', () => {
    expect(lerDataExtrato('19910305')).toMatchObject({ ano: 1991 });
    expect(lerDataExtrato('19900305')).toBeNull();
    expect(lerDataExtrato('20990305')).toMatchObject({ ano: 2099 });
    expect(lerDataExtrato('21000305')).toBeNull();
  });

  it.each(['', 'Data', '12,345', '45-13-26', '5 DE MARCOS DE 2026', '123'])(
    '«%s» não é uma data',
    (texto) => {
      expect(lerDataExtrato(texto)).toBeNull();
    },
  );
});

/** Uma linha com as datas lidas destes textos, a 100 px umas das outras. */
const linha = (...textos: string[]): LinhaComDatas => ({
  datas: textos.flatMap((texto, i) => {
    const data = lerDataExtrato(texto, { naZonaDasDatas: true });
    return data ? [{ data, x: 100 + i * 100 }] : [];
  }),
});

const marco2026: PeriodoDoCabecalho = { inicio: d(2026, 3, 1), fim: d(2026, 3, 31) };
const abril2026: PeriodoDoCabecalho = { inicio: d(2026, 4, 1), fim: d(2026, 4, 30) };

const lancamentos = (
  linhas: LinhaComDatas[],
  periodo: PeriodoDoCabecalho = marco2026,
): DataCivil[] => resolverDatas(linhas, periodo).linhas.map((l) => l.dataLancamento);

describe('resolverDatas', () => {
  it('⚠️ a ordem dia/mês das datas curtas decide-se pelo período', () => {
    expect(lancamentos([linha('03/04')], abril2026)).toEqual([d(2026, 4, 3)]);
    expect(lancamentos([linha('03/04')], marco2026)).toEqual([d(2026, 3, 4)]);
  });

  it('⚠️ com um período de mais de 2 meses, qualquer mês conta para a ordem', () => {
    // De janeiro a março, «03/02» pode ser 3 de fevereiro ou 2 de março: empata, e fica dia/mês
    // (só com o 1.º e o último mês, fevereiro não contava e ficava 2 de março).
    const trimestre = { inicio: d(2026, 1, 1), fim: d(2026, 3, 31) };
    expect(lancamentos([linha('03/02')], trimestre)).toEqual([d(2026, 2, 3)]);
  });

  it('⚠️ ano de 2 dígitos: o ano é a parte que varia menos (DD/MM/AA e AA/MM/DD)', () => {
    expect(lancamentos([linha('05-03-26'), linha('06-03-26'), linha('09-03-26')])).toEqual([
      d(2026, 3, 5),
      d(2026, 3, 6),
      d(2026, 3, 9),
    ]);
    expect(lancamentos([linha('26.03.05'), linha('26.03.06'), linha('26.03.09')])).toEqual([
      d(2026, 3, 5),
      d(2026, 3, 6),
      d(2026, 3, 9),
    ]);
  });

  it('as datas de ano curto que não existem não contam para a posição do ano (erro da app; #128)', () => {
    // «30-02-31», «30-02-30» e «30-02-29» não existem nem como DD-MM-AA nem como AA-MM-DD. Na app,
    // contavam: a 1.ª parte variava menos do que a 3.ª, e «05-03-26» passava a 26/03/2005.
    const [cinco, seis] = lancamentos(
      ['05-03-26', '06-03-26', '30-02-31', '30-02-30', '30-02-29'].map((t) => linha(t)),
      {},
    );
    expect([cinco, seis]).toEqual([d(2026, 3, 5), d(2026, 3, 6)]);
  });

  it('⚠️ período que atravessa o ano: as datas curtas recebem o ano certo', () => {
    const periodo = { inicio: d(2025, 12, 1), fim: d(2026, 1, 31) };
    expect(lancamentos([linha('15-12'), linha('05-01')], periodo)).toEqual([
      d(2025, 12, 15),
      d(2026, 1, 5),
    ]);
  });

  it('lançamento e data-valor pelas colunas do cabeçalho', () => {
    const datas = linha('05-03-2026', '07-03-2026').datas;
    const [pelasColunas] = resolverDatas(
      [{ datas, colunasDasDatas: { lancamento: 200, valor: 100 } }],
      marco2026,
    ).linhas;
    expect(pelasColunas).toEqual({
      dataLancamento: d(2026, 3, 7),
      dataValor: d(2026, 3, 5),
      dataPreenchida: false,
    });
    // As duas colunas mais perto da mesma data: a 1.ª é o lançamento e a 2.ª a data-valor.
    const [mesmaData] = resolverDatas(
      [{ datas, colunasDasDatas: { lancamento: 90, valor: 110 } }],
      marco2026,
    ).linhas;
    expect(mesmaData).toMatchObject({ dataLancamento: d(2026, 3, 5), dataValor: d(2026, 3, 7) });
  });

  it('sem colunas: a 1.ª data é o lançamento e a 2.ª a data-valor; uma só data serve as duas', () => {
    expect(
      resolverDatas([linha('05-03-2026', '07-03-2026'), linha('09-03')], marco2026).linhas,
    ).toEqual([
      { dataLancamento: d(2026, 3, 5), dataValor: d(2026, 3, 7), dataPreenchida: false },
      { dataLancamento: d(2026, 3, 9), dataValor: d(2026, 3, 9), dataPreenchida: false },
    ]);
  });

  it('⚠️ uma data isolada fora de ordem passa à do movimento anterior e fica dataPreenchida', () => {
    const { linhas } = resolverDatas([linha('10-03'), linha('02-03'), linha('12-03')], marco2026);
    expect(linhas).toEqual([
      { dataLancamento: d(2026, 3, 10), dataValor: d(2026, 3, 10), dataPreenchida: false },
      { dataLancamento: d(2026, 3, 10), dataValor: d(2026, 3, 10), dataPreenchida: true },
      { dataLancamento: d(2026, 3, 12), dataValor: d(2026, 3, 12), dataPreenchida: false },
    ]);
  });

  it('a data-valor diferente fica quando o lançamento fora de ordem passa ao anterior', () => {
    const [, segunda] = resolverDatas([linha('10-03'), linha('02-03', '11-03')], marco2026).linhas;
    expect(segunda).toEqual({
      dataLancamento: d(2026, 3, 10),
      dataValor: d(2026, 3, 11),
      dataPreenchida: true,
    });
  });

  it('⚠️ data em falta: a do movimento anterior, ou o início do período na 1.ª linha', () => {
    expect(resolverDatas([linha(), linha('05-03'), linha()], marco2026).linhas).toEqual([
      { dataLancamento: d(2026, 3, 1), dataValor: d(2026, 3, 1), dataPreenchida: true },
      { dataLancamento: d(2026, 3, 5), dataValor: d(2026, 3, 5), dataPreenchida: false },
      { dataLancamento: d(2026, 3, 5), dataValor: d(2026, 3, 5), dataPreenchida: true },
    ]);
  });

  it('⚠️ janela do lançamento: até 1 mês antes do início e 1 mês depois do fim', () => {
    expect(lancamentos([linha('05-03'), linha('30-04-2026')])).toEqual([
      d(2026, 3, 5),
      d(2026, 4, 30),
    ]);
    expect(lancamentos([linha('01-02-2026')])).toEqual([d(2026, 2, 1)]);
    // Fora da janela do lançamento mas dentro da da data-valor: fica, marcada como preenchida.
    expect(resolverDatas([linha('05-03'), linha('01-05-2026')], marco2026).linhas[1]).toEqual({
      dataLancamento: d(2026, 5, 1),
      dataValor: d(2026, 5, 1),
      dataPreenchida: true,
    });
    // Fora das duas janelas: descarta-se e fica a do movimento anterior (ou o início do período).
    expect(lancamentos([linha('05-03'), linha('01-07-2026')])).toEqual([
      d(2026, 3, 5),
      d(2026, 3, 5),
    ]);
    expect(lancamentos([linha('31-10-2025')])).toEqual([d(2026, 3, 1)]);
  });

  it('⚠️ janela da data-valor: mais 2 meses de folga para cada lado da do lançamento', () => {
    const junho2026 = { inicio: d(2026, 6, 1), fim: d(2026, 6, 30) };
    const valor = (texto: string): DataCivil | undefined =>
      resolverDatas([linha('05-06', texto)], junho2026).linhas[0]?.dataValor;
    expect(valor('30-09-2026')).toEqual(d(2026, 9, 30));
    expect(valor('01-10-2026')).toEqual(d(2026, 6, 5));
    expect(valor('01-03-2026')).toEqual(d(2026, 3, 1));
    expect(valor('28-02-2026')).toEqual(d(2026, 6, 5));
  });

  it('na passagem do ano, as janelas não ficam mais curtas (erro da app; #128)', () => {
    // A app contava os meses no número AAAAMMDD: com o início a 1/1/2026, «1 mês antes» era
    // 2026-00-01, e 15/12/2025 ficava de fora das duas janelas.
    const janeiro2026 = { inicio: d(2026, 1, 1), fim: d(2026, 1, 31) };
    expect(lancamentos([linha('15-12-2025')], janeiro2026)).toEqual([d(2025, 12, 15)]);
    expect(lancamentos([linha('01-12-2025')], janeiro2026)).toEqual([d(2025, 12, 1)]);
    // Fora das duas janelas (a da data-valor começa a 1/10/2025): fica o início do período.
    expect(lancamentos([linha('30-09-2025')], janeiro2026)).toEqual([d(2026, 1, 1)]);
    // No fim: dezembro + 1 mês vai até janeiro do ano seguinte.
    const dezembro2025 = { inicio: d(2025, 12, 1), fim: d(2025, 12, 31) };
    expect(resolverDatas([linha('31-01-2026')], dezembro2025).linhas[0]).toMatchObject({
      dataLancamento: d(2026, 1, 31),
      dataPreenchida: false,
    });
    expect(lancamentos([linha('01-04-2026')], dezembro2025)).toEqual([d(2025, 12, 1)]);
    // Nos extremos do calendário (anos 1 e 9999), as janelas passam para o ano 0 e o 10000 sem erro.
    expect(lancamentos([linha('15-01-0001')], { inicio: d(1, 1, 1), fim: d(1, 1, 31) })).toEqual([
      d(1, 1, 15),
    ]);
    expect(
      lancamentos([linha('15-12-9999')], { inicio: d(9999, 12, 1), fim: d(9999, 12, 31) }),
    ).toEqual([d(9999, 12, 15)]);
    // A data-valor tem mais 2 meses: com o início em março, desde 1/12/2025 (na app, 2026-00-01).
    const [, comValor] = resolverDatas(
      [linha('02-03-2026'), linha('05-03-2026', '01-12-2025')],
      marco2026,
    ).linhas;
    expect(comValor?.dataValor).toEqual(d(2025, 12, 1));
  });

  it('⚠️ uma data completa de outro ano passa ao ano de referência, menos dezembro antes e janeiro depois', () => {
    const periodo = { inicio: d(2025, 12, 1), fim: d(2026, 1, 31) };
    expect(
      lancamentos(
        [linha('20-12-2025'), linha('05-01-2026'), linha('06-01-2026'), linha('07-01-2019')],
        periodo,
      ),
    ).toEqual([d(2025, 12, 20), d(2026, 1, 5), d(2026, 1, 6), d(2026, 1, 7)]);
    const semPeriodo = resolverDatas(
      [linha('05-01-2026'), linha('06-01-2026'), linha('07-01-2027')],
      {},
    );
    expect(semPeriodo.linhas.map((l) => l.dataLancamento)).toEqual([
      d(2026, 1, 5),
      d(2026, 1, 6),
      d(2027, 1, 7),
    ]);
  });

  it('⚠️ ano de referência: o mais frequente nas datas completas (no empate, o menor)', () => {
    const { linhas } = resolverDatas(
      [linha('05-03-2025'), linha('06-03-2026'), linha('07-03')],
      {},
    );
    expect(linhas.map((l) => l.dataLancamento)).toEqual([
      d(2025, 3, 5),
      d(2025, 3, 6),
      d(2025, 3, 7),
    ]);
  });

  it('⚠️ sem datas completas, o ano vem do fim do período, do início, ou do ano por omissão', () => {
    expect(lancamentos([linha('07-03')], { fim: d(2025, 3, 31) })).toEqual([d(2025, 3, 7)]);
    expect(lancamentos([linha('07-03')], { inicio: d(2024, 3, 1) })).toEqual([d(2024, 3, 7)]);
    expect(
      resolverDatas([linha('07-03')], {}, { anoPorOmissao: 2023 }).linhas[0]?.dataLancamento,
    ).toEqual(d(2023, 3, 7));
  });

  it('sem ano possível nem ano por omissão: erro claro, sem ano inventado', () => {
    expect(() => resolverDatas([linha('07-03')], {})).toThrow(ErroDatasExtrato);
    expect(() => resolverDatas([linha('07-03')], {})).toThrow(/falta o ano do extrato/i);
    expect(() => resolverDatas([linha()], {})).toThrow(/falta o ano do extrato/i);
  });

  it('sem linhas, não precisa do ano', () => {
    expect(resolverDatas([], {})).toEqual({
      linhas: [],
      periodo: { inicioDeduzido: false, fimDeduzido: false },
    });
  });

  it('⚠️ sem período no cabeçalho, vai da data mais antiga à mais recente', () => {
    const { periodo } = resolverDatas(
      [linha('02-03-2026'), linha('10-03-2026'), linha('20-03-2026')],
      {},
    );
    expect(periodo).toEqual({
      inicio: d(2026, 3, 2),
      fim: d(2026, 3, 20),
      inicioDeduzido: true,
      fimDeduzido: true,
    });
    expect(resolverDatas([linha('10-03')], marco2026).periodo).toEqual({
      ...marco2026,
      inicioDeduzido: false,
      fimDeduzido: false,
    });
  });

  it('uma data que não existe no calendário (30/02) descarta-se', () => {
    // Sozinha na 1.ª linha: descartada, fica o início do período (e não uma correção de ordem).
    const fevereiroEMarco = { inicio: d(2026, 2, 1), fim: d(2026, 3, 31) };
    expect(resolverDatas([linha('30-02-2026')], fevereiroEMarco).linhas).toEqual([
      { dataLancamento: d(2026, 2, 1), dataValor: d(2026, 2, 1), dataPreenchida: true },
    ]);
    expect(lancamentos([linha('29-02-2028')], {})).toEqual([d(2028, 2, 29)]);
  });

  it('as datas que não existem não contam para o ano de referência (erro da app; #128)', () => {
    // Na app, as duas datas impossíveis de 2027 davam o ano de referência, e 05/03/2026 passava a 2027.
    const { linhas } = resolverDatas(
      [linha('30-02-2027'), linha('31-04-2027'), linha('05-03-2026')],
      {},
    );
    expect(linhas.map((l) => l.dataLancamento).at(-1)).toEqual(d(2026, 3, 5));
  });

  it('as datas curtas que não existem não contam para a ordem dia/mês (erro da app; #128)', () => {
    // De janeiro a março, «03/02» empata (3 de fevereiro ou 2 de março) e fica dia/mês. Na app,
    // «02/30» contava para mês/dia (30 de fevereiro), e «03/02» passava a 2 de março.
    const trimestre = { inicio: d(2026, 1, 1), fim: d(2026, 3, 31) };
    expect(lancamentos([linha('03/02'), linha('02/30')], trimestre)[0]).toEqual(d(2026, 2, 3));
    // O 29 de fevereiro conta (existe nos anos bissextos).
    expect(lancamentos([linha('03/02'), linha('02/29')], trimestre)[0]).toEqual(d(2026, 3, 2));
  });

  it('só com a data-valor lida, o lançamento fica preenchido com ela e marcado (erro da app; #128)', () => {
    // A data de lançamento não existe (30/02): a data-valor passa a lançamento, com dataPreenchida.
    const preenchida = {
      dataLancamento: d(2026, 3, 7),
      dataValor: d(2026, 3, 7),
      dataPreenchida: true,
    };
    expect(resolverDatas([linha('30-02-2026', '07-03-2026')], marco2026).linhas).toEqual([
      preenchida,
    ]);
    // O mesmo com um DDMM-AAAA de mês impossível (13) antes: lê-se, descarta-se e fica na 1.ª posição.
    expect(resolverDatas([linha('3113-2026', '07-03-2026')], marco2026).linhas).toEqual([
      preenchida,
    ]);
    // Pelas colunas: a única data lida está na coluna da data-valor.
    const [unica] = linha('07-03-2026').datas;
    if (!unica) throw new Error('A data devia ler-se.');
    const naColunaDoValor = { datas: [{ ...unica, x: 200 }] };
    expect(
      resolverDatas(
        [{ ...naColunaDoValor, colunasDasDatas: { lancamento: 100, valor: 200 } }],
        marco2026,
      ).linhas,
    ).toEqual([preenchida]);
    // Na coluna do lançamento, ou sem colunas na 1.ª posição, é o lançamento (como antes).
    expect(
      resolverDatas(
        [{ ...naColunaDoValor, colunasDasDatas: { lancamento: 190, valor: 300 } }],
        marco2026,
      ).linhas[0]?.dataPreenchida,
    ).toBe(false);
  });

  it('o período deduzido não acaba antes do início do cabeçalho, nem começa depois do fim (erro da app; #128)', () => {
    // Só o início no cabeçalho, e o único movimento no mês anterior (dentro da janela): o fim
    // deduzido é o início, e não 28/02.
    expect(resolverDatas([linha('28-02-2026')], { inicio: d(2026, 3, 1) }).periodo).toEqual({
      inicio: d(2026, 3, 1),
      fim: d(2026, 3, 1),
      inicioDeduzido: false,
      fimDeduzido: true,
    });
    expect(resolverDatas([linha('05-04-2026')], { fim: d(2026, 3, 31) }).periodo).toEqual({
      inicio: d(2026, 3, 31),
      fim: d(2026, 3, 31),
      inicioDeduzido: true,
      fimDeduzido: false,
    });
  });

  it('não altera as linhas recebidas', () => {
    const linhas = [linha('10-03'), linha('02-03')];
    const copia = structuredClone(linhas);
    resolverDatas(linhas, marco2026);
    expect(linhas).toEqual(copia);
  });

  it('resolve as datas curtas de uma página fictícia do gerador', () => {
    const gerador = criarGerador(SEMENTE_DOS_TESTES);
    const [conta] = gerador.gabinetes()[0]?.empresas[0]?.contas ?? [];
    if (!conta) throw new Error('O gerador devia dar uma conta.');
    const extrato = gerador.extrato(conta);
    const paginas = gerador.paginas(extrato, { layout: 'datas-curtas' });
    const linhasLidas = paginas.flatMap((pagina) =>
      agruparEmLinhas(
        pagina.palavras.map((p) => ({
          texto: p.texto,
          x: p.caixa.x0,
          y: p.caixa.y1,
          altura: p.caixa.y1 - p.caixa.y0,
          largura: p.caixa.x1 - p.caixa.x0,
        })),
      ),
    );
    // Só as linhas dos movimentos: começam por duas datas curtas.
    const linhas: LinhaComDatas[] = linhasLidas.flatMap((l) => {
      const datas = l.palavras.slice(0, 2).flatMap((p) => {
        const data = lerDataExtrato(p.texto, { naZonaDasDatas: true });
        return data?.tipo === 'curta' ? [{ data, x: (p.caixa.x0 + p.caixa.x1) / 2 }] : [];
      });
      return datas.length === 2 ? [{ datas }] : [];
    });
    const periodo = {
      inicio: d(extrato.inicio.ano, extrato.inicio.mes, extrato.inicio.dia),
      fim: d(extrato.fim.ano, extrato.fim.mes, extrato.fim.dia),
    };
    const resolvidas = resolverDatas(linhas, periodo).linhas;
    expect(resolvidas).toEqual(
      extrato.movimentos.map((m) => ({
        dataLancamento: d(m.dataLancamento.ano, m.dataLancamento.mes, m.dataLancamento.dia),
        dataValor: d(m.dataValor.ano, m.dataValor.mes, m.dataValor.dia),
        dataPreenchida: false,
      })),
    );
  });
});

describe('DATAS_EXTRATO', () => {
  it('⚠️ guarda as janelas e os limites de ano da app Gabinete, num objeto congelado', () => {
    expect(Object.isFrozen(DATAS_EXTRATO)).toBe(true);
    expect(DATAS_EXTRATO).toEqual({
      anoSemSeparadores: { acimaDe: 1990, abaixoDe: 2100 },
      seculoDoAnoCurto: 2000,
      folgaDoLancamentoMeses: 1,
      folgaDaDataValorMeses: 2,
      meses: {
        JANEIRO: 1,
        FEVEREIRO: 2,
        MARCO: 3,
        ABRIL: 4,
        MAIO: 5,
        JUNHO: 6,
        JULHO: 7,
        AGOSTO: 8,
        SETEMBRO: 9,
        OUTUBRO: 10,
        NOVEMBRO: 11,
        DEZEMBRO: 12,
      },
    });
    expect(Object.isFrozen(DATAS_EXTRATO.meses)).toBe(true);
  });
});
