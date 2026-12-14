import {
  criarGerador,
  data,
  SEMENTE_DOS_TESTES,
  type LancamentoFicticio,
} from '@bate-certo/dados-ficticios';
import { cents, formatar, type Cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  criarDataCivil,
  NIF_CONSUMIDOR_FINAL,
  verificarSaft,
  VERIFICACOES_SAFT,
  type CodigoVerificacaoSaft,
  type ContaDoPlano,
  type LancamentoParaVerificar,
  type RegistosSaft,
  type ResultadoVerificacao,
  type VerificacaoSaft,
} from './index.ts';

// Verificações de integridade do SAF-T de contabilidade (#72). Os lançamentos vêm do gerador de
// dados fictícios (#63), e o resto do SAF-T (plano de contas, saldos, totais, fichas) constrói-se
// aqui a partir deles, coerente por construção. Cada teste estraga uma só coisa. Os NIFs do gerador
// têm sempre o dígito de controlo errado; os válidos fazem-se durante o teste, com o dígito certo
// calculado por um oráculo, e nunca ficam escritos (o `pnpm verificar:dados-reais` apanhava-os).

// --- Helpers de teste: os objetos do gerador passam para os tipos do domínio (o gerador não importa
// o domínio, #63).

const ANO = 2026;

function doGerador(lancamento: LancamentoFicticio, i: number): LancamentoParaVerificar {
  const { ano, mes, dia } = lancamento.data;
  return {
    id: `L${i + 1}`,
    periodo: mes,
    dataEscrita: criarDataCivil(ano, mes, dia),
    descricao: lancamento.descricao,
    linhas: lancamento.linhas.map(({ conta, lado, valor }) => ({ conta, lado, valor })),
  };
}

function lancamentosDoGerador(semente = SEMENTE_DOS_TESTES): LancamentoParaVerificar[] {
  return criarGerador(semente)
    .lancamentos({ inicio: data(ANO, 1, 1), fim: data(ANO, 12, 31), quantidade: 30 })
    .map(doGerador);
}

/** O oráculo do teste: 11 − (Σ dᵢ·(9−i) mod 11), e 0 quando dá 10 ou 11. */
function digitoCerto(oito: string): string {
  const soma = [...oito].reduce((s, d, i) => s + Number.parseInt(d, 10) * (9 - i), 0);
  const controlo = 11 - (soma % 11);
  return controlo >= 10 ? '0' : controlo.toString();
}

/** NIFs válidos e todos diferentes: os do gerador, com o dígito de controlo certo. */
function nifsValidos(semente = SEMENTE_DOS_TESTES): string[] {
  return criarGerador(semente)
    .gabinetes()
    .flatMap((g) => [g.nif, ...g.empresas.map((e) => e.nif)])
    .map((nif) => `${nif.slice(0, 8)}${digitoCerto(nif.slice(0, 8))}`);
}

/** O mesmo NIF com o dígito de controlo trocado: inválido. */
const comDigitoErrado = (nif: string): string =>
  `${nif.slice(0, 8)}${(Number.parseInt(nif.charAt(8), 10) + 1) % 10}`;

/** Um lançamento inventado, equilibrado se os valores o forem. */
function lancamento(
  id: string,
  linhas: readonly (readonly [conta: string, lado: 'D' | 'C', valor: number])[],
  { periodo = 3, dia = criarDataCivil(ANO, 3, 10), descricao = `Lançamento ${id}` } = {},
): LancamentoParaVerificar {
  return {
    id,
    periodo,
    dataEscrita: dia,
    descricao,
    linhas: linhas.map(([conta, lado, valor]) => ({ conta, lado, valor: cents(valor) })),
  };
}

/** Um gasto pago em caixa: duas linhas equilibradas. */
const par = (valor = 500) =>
  [
    ['6241', 'D', valor],
    ['111', 'C', valor],
  ] as const;

/** Um lançamento equilibrado, com a data no ano seguinte ao do exercício. */
const FORA_DO_EXERCICIO = lancamento('F1', par(), {
  periodo: 1,
  dia: criarDataCivil(ANO + 1, 1, 5),
});

/** Saldos de abertura das contas de movimento: somam zero. A 1201 e a 1202 são irmãs (agregadora 120). */
const ABERTURAS: Readonly<Record<string, number>> = {
  '1201': 500000,
  '1202': 250000,
  '51': -750000,
};

type Construcao = {
  readonly lancamentos?: readonly LancamentoParaVerificar[];
  readonly aberturas?: Readonly<Record<string, number>>;
  /** Contas usadas nos lançamentos que não entram no plano. */
  readonly foraDoPlano?: readonly string[];
};

/**
 * Um SAF-T coerente: as contas de movimento (GM) são as dos lançamentos e das aberturas, com o fecho
 * = abertura + movimentos; cada uma tem uma agregadora (GA, o número sem o último algarismo) com a
 * soma das filhas; os totais do cabeçalho são os calculados; cada conta 21 ou 22 tem uma ficha com um
 * NIF válido e diferente.
 */
function construir({
  lancamentos = lancamentosDoGerador(),
  aberturas = ABERTURAS,
  foraDoPlano = [],
}: Construcao = {}): RegistosSaft {
  const movimentos = new Map<string, number>();
  let debito = 0;
  let credito = 0;
  for (const { linhas } of lancamentos) {
    for (const { conta, lado, valor } of linhas) {
      movimentos.set(conta, (movimentos.get(conta) ?? 0) + (lado === 'D' ? valor : 0 - valor));
      if (lado === 'D') debito += valor;
      else credito += valor;
    }
  }
  const ids = [...new Set([...Object.keys(aberturas), ...movimentos.keys()])]
    .filter((id) => !foraDoPlano.includes(id))
    .sort();
  const deMovimento = ids.map((id) => {
    const abertura = aberturas[id] ?? 0;
    return conta(id, 'GM', id.slice(0, -1), abertura, abertura + (movimentos.get(id) ?? 0));
  });
  const agregadoras = [...new Set(deMovimento.map((c) => c.codigoAgrupamento ?? ''))].map((id) => {
    const filhas = deMovimento.filter((c) => c.codigoAgrupamento === id);
    const soma = (f: (c: ContaDoPlano) => number) => filhas.reduce((s, c) => s + f(c), 0);
    return conta(
      id,
      'GA',
      null,
      soma((c) => c.saldoAbertura),
      soma((c) => c.saldoFecho),
    );
  });
  const nifs = nifsValidos();
  const fichas = ids
    .filter((id) => /^2[12]/.test(id))
    .map((id, i) => ({ conta: id, nif: nifs[i] ?? '', nome: `Entidade ${id}` }));
  return {
    cabecalho: { inicio: `${ANO}-01-01`, fim: `${ANO}-12-31` },
    totais: { lancamentos: lancamentos.length, debito: cents(debito), credito: cents(credito) },
    planoDeContas: [...agregadoras, ...deMovimento],
    fichas,
    lancamentos,
  };
}

function conta(
  id: string,
  categoria: string,
  codigoAgrupamento: string | null,
  abertura: number,
  fecho: number,
): ContaDoPlano {
  return {
    id,
    descricao: `Conta ${id}`,
    saldoAbertura: cents(abertura),
    saldoFecho: cents(fecho),
    categoria,
    codigoAgrupamento,
  };
}

/** Muda os saldos de uma conta do plano. */
function comSaldos(
  registos: RegistosSaft,
  id: string,
  mudar: (c: ContaDoPlano) => Partial<ContaDoPlano>,
): RegistosSaft {
  return {
    ...registos,
    planoDeContas: registos.planoDeContas.map((c) => (c.id === id ? { ...c, ...mudar(c) } : c)),
  };
}

const mais = (valor: Cents, n: number): Cents => cents(valor + n);

type Resultados = Partial<Record<CodigoVerificacaoSaft, ResultadoVerificacao>>;

async function resultados(registos: RegistosSaft): Promise<Resultados> {
  const verificacoes = await verificarSaft(registos);
  return Object.fromEntries(verificacoes.map((v) => [v.codigo, v.resultado]));
}

async function verificacao(
  registos: RegistosSaft,
  codigo: CodigoVerificacaoSaft,
): Promise<VerificacaoSaft> {
  const encontrada = (await verificarSaft(registos)).find((v) => v.codigo === codigo);
  if (encontrada === undefined) throw new Error(`Sem a verificação ${codigo}.`);
  return encontrada;
}

/** O que um SAF-T coerente dá: tudo passa; a 10 é só informação (a confirmar, como na app). */
const COERENTE: Resultados = {
  'lancamentos-equilibrados': 'passou',
  'totais-do-cabecalho': 'passou',
  'balancete-equilibrado': 'passou',
  'abertura-movimentos-fecho': 'passou',
  'contas-agregadoras': 'passou',
  'datas-e-periodos': 'passou',
  'lancamentos-repetidos': 'passou',
  'nifs-validos': 'passou',
  'nif-em-varias-contas': 'a_confirmar',
};

/** Espera que só a verificação `codigo` mude em relação ao SAF-T coerente. */
async function soMuda(
  registos: RegistosSaft,
  codigo: CodigoVerificacaoSaft,
  resultado: ResultadoVerificacao,
): Promise<void> {
  expect(await resultados(registos)).toStrictEqual({ ...COERENTE, [codigo]: resultado });
}

describe('verificarSaft: SAF-T coerente', () => {
  it('R4: num SAF-T coerente, nada falha, pela ordem da app; a 7 e a 11 só aparecem com casos', async () => {
    const verificacoes = await verificarSaft(construir());
    expect(verificacoes.map((v) => [v.codigo, v.resultado])).toStrictEqual(
      Object.entries(COERENTE),
    );
  });

  it('o SAF-T de base tem contas de clientes e fornecedores com movimento e lançamentos', () => {
    const registos = construir();
    expect(registos.fichas.length).toBeGreaterThanOrEqual(2);
    expect(registos.totais.lancamentos).toBe(30);
  });

  it('R4: com qualquer semente do gerador, um SAF-T coerente nunca falha', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 1_000_000 }), async (semente) => {
        const registos = construir({ lancamentos: lancamentosDoGerador(semente) });
        const lista = await verificarSaft(registos);
        expect(lista.filter((v) => v.resultado === 'falhou')).toStrictEqual([]);
      }),
      { numRuns: 30 },
    );
  });

  it('aceita os lançamentos como um iterador assíncrono (o leitor do SAF-T, #71), com o mesmo resultado', async () => {
    const registos = construir();
    const lista = registos.lancamentos as readonly LancamentoParaVerificar[];
    async function* aosPoucos() {
      for (const l of lista) {
        await Promise.resolve();
        yield l;
      }
    }
    expect(await verificarSaft({ ...registos, lancamentos: aosPoucos() })).toStrictEqual(
      await verificarSaft(registos),
    );
  });

  it('cada verificação tem a etiqueta, o detalhe, os itens e os valores', async () => {
    const [primeira] = await verificarSaft(construir());
    expect(primeira).toStrictEqual({
      codigo: 'lancamentos-equilibrados',
      resultado: 'passou',
      etiqueta: 'Cada lançamento está equilibrado (débito = crédito)',
      detalhe: '30 lançamentos',
      itens: [],
      valores: { lancamentos: 30, desequilibrados: 0 },
    });
  });
});

describe('verificarSaft: 1, lançamentos equilibrados', () => {
  // Dois lançamentos desequilibrados que se compensam: os totais e os saldos continuam certos.
  const desequilibrados = [
    lancamento('X1', [
      ['6241', 'D', 1000],
      ['111', 'C', 999],
    ]),
    lancamento('X2', [
      ['111', 'D', 999],
      ['6241', 'C', 1000],
    ]),
  ];

  it('R9: um lançamento com débito ≠ crédito falha só na verificação 1', async () => {
    const registos = construir({ lancamentos: [...lancamentosDoGerador(), ...desequilibrados] });
    await soMuda(registos, 'lancamentos-equilibrados', 'falhou');
  });

  it('R9: diz quantos e quais, com os totais de cada um', async () => {
    const registos = construir({ lancamentos: [...lancamentosDoGerador(), ...desequilibrados] });
    const v = await verificacao(registos, 'lancamentos-equilibrados');
    expect(v.detalhe).toBe('2 lançamento(s) desequilibrado(s)');
    expect(v.valores).toStrictEqual({ lancamentos: 32, desequilibrados: 2 });
    expect(v.itens).toStrictEqual([
      `X1: débito ${formatar(cents(1000))} ≠ crédito ${formatar(cents(999))}`,
      `X2: débito ${formatar(cents(999))} ≠ crédito ${formatar(cents(1000))}`,
    ]);
  });
});

describe('verificarSaft: 2, totais do cabeçalho', () => {
  it.each([
    ['lancamentos', 1],
    ['debito', 1],
    ['credito', -1],
  ] as const)(
    'R4: um %s no cabeçalho diferente do calculado falha só na verificação 2',
    async (campo, desvio) => {
      const registos = construir();
      const totais = { ...registos.totais, [campo]: registos.totais[campo] + desvio };
      await soMuda({ ...registos, totais }, 'totais-do-cabecalho', 'falhou');
    },
  );

  it('R4: os valores levam os totais do cabeçalho e os calculados', async () => {
    const registos = construir();
    const totais = { ...registos.totais, lancamentos: 31 };
    const v = await verificacao({ ...registos, totais }, 'totais-do-cabecalho');
    expect(v.valores).toStrictEqual({
      lancamentosNoCabecalho: 31,
      debitoNoCabecalho: registos.totais.debito,
      creditoNoCabecalho: registos.totais.credito,
      lancamentosCalculados: 30,
      debitoCalculado: registos.totais.debito,
      creditoCalculado: registos.totais.credito,
    });
    const d = formatar(registos.totais.debito);
    const c = formatar(registos.totais.credito);
    expect(v.detalhe).toBe(
      `cabeçalho: 31 lanç., D ${d}, C ${c} · calculado: 30 lanç., D ${d}, C ${c}`,
    );
  });

  it('⚠️ um total a zero (o leitor dá zero quando falta) não se confere, como na app', async () => {
    const registos = construir();
    const totais = { lancamentos: 0, debito: cents(0), credito: cents(0) };
    expect(await resultados({ ...registos, totais })).toStrictEqual(COERENTE);
  });
});

describe('verificarSaft: 3, balancete equilibrado', () => {
  it('R4: aberturas das contas GM que não somam zero falham só na verificação 3', async () => {
    const registos = construir({ aberturas: { ...ABERTURAS, '51': -749900 } });
    await soMuda(registos, 'balancete-equilibrado', 'falhou');
    const v = await verificacao(registos, 'balancete-equilibrado');
    expect(v.valores).toStrictEqual({ somaDasAberturas: 100, somaDosFechos: 100 });
    expect(v.detalhe).toBe(
      `soma dos saldos de abertura ${formatar(cents(100))} · de fecho ${formatar(cents(100))}`,
    );
  });

  it('R4: só contam as contas GM: as agregadoras não entram na soma', async () => {
    const registos = construir();
    expect(registos.planoDeContas.some((c) => c.categoria === 'GA' && c.saldoAbertura !== 0)).toBe(
      true,
    );
    expect((await resultados(registos))['balancete-equilibrado']).toBe('passou');
  });
});

describe('verificarSaft: 4, abertura + movimentos = fecho', () => {
  it('R4: um fecho diferente de abertura + movimentos falha só na verificação 4', async () => {
    // As duas contas são irmãs: a agregadora e a soma dos fechos não mudam.
    let registos = comSaldos(construir(), '1201', (c) => ({ saldoFecho: mais(c.saldoFecho, 100) }));
    registos = comSaldos(registos, '1202', (c) => ({ saldoFecho: mais(c.saldoFecho, -100) }));
    await soMuda(registos, 'abertura-movimentos-fecho', 'falhou');
    const v = await verificacao(registos, 'abertura-movimentos-fecho');
    expect(v.valores.contasComDiferenca).toBe(2);
    expect(v.itens).toHaveLength(2);
    expect(v.itens[0]).toMatch(/^1201 Conta 1201: abertura .+ \+ movimentos .+ ≠ fecho .+$/);
  });

  it('R4: os movimentos contam todas as linhas, a débito (+) e a crédito (−)', async () => {
    const registos = construir({
      lancamentos: [
        lancamento('A', [
          ['1202', 'D', 300],
          ['1201', 'C', 300],
        ]),
      ],
    });
    const v = await verificacao(registos, 'abertura-movimentos-fecho');
    expect(v.resultado).toBe('passou');
    expect(v.detalhe).toBe('3 contas de movimento');
    expect(v.valores).toStrictEqual({ contasDeMovimento: 3, contasComDiferenca: 0 });
  });
});

describe('verificarSaft: 5, contas agregadoras', () => {
  it('R4: uma agregadora diferente da soma das filhas falha só na verificação 5', async () => {
    const registos = comSaldos(construir(), '120', (c) => ({
      saldoFecho: mais(c.saldoFecho, 100),
    }));
    await soMuda(registos, 'contas-agregadoras', 'falhou');
    const v = await verificacao(registos, 'contas-agregadoras');
    expect(v.valores.agregadorasComDiferenca).toBe(1);
    expect(v.itens).toHaveLength(1);
    expect(v.itens[0]).toMatch(/^120 Conta 120: abertura .+ vs filhas .+ · fecho .+ vs filhas .+$/);
  });

  it('R4: as filhas são as contas com o GroupingCode da agregadora, de qualquer categoria', async () => {
    const registos = construir();
    const v = await verificacao(registos, 'contas-agregadoras');
    const agregadoras = registos.planoDeContas.filter((c) => c.categoria === 'GA').length;
    expect(v.valores).toStrictEqual({
      contasAgregadoras: agregadoras,
      agregadorasComDiferenca: 0,
    });
    expect(v.detalhe).toBe(`${agregadoras} contas agregadoras`);
  });

  it('um GroupingCode que não está no plano não conta como agregadora', async () => {
    const registos = construir();
    const semMae = registos.planoDeContas.filter((c) => c.id !== '120');
    const v = await verificacao({ ...registos, planoDeContas: semMae }, 'contas-agregadoras');
    expect(v.resultado).toBe('passou');
  });
});

describe('verificarSaft: 6, datas e períodos', () => {
  it('R4: uma data fora do exercício falha só na verificação 6', async () => {
    const registos = construir({ lancamentos: [...lancamentosDoGerador(), FORA_DO_EXERCICIO] });
    await soMuda(registos, 'datas-e-periodos', 'falhou');
    const v = await verificacao(registos, 'datas-e-periodos');
    expect(v.itens).toStrictEqual([`F1: data 05/01/${ANO + 1} fora do exercício`]);
    expect(v.valores).toStrictEqual({ foraDoExercicio: 1, foraDoPeriodo: 0, lancamentosAVer: 1 });
    expect(v.detalhe).toBe('1 lançamento(s) a ver');
  });

  it('R4: um mês da data diferente do período falha só na verificação 6', async () => {
    const trocado = lancamento('P1', par(), { periodo: 4, dia: criarDataCivil(ANO, 3, 31) });
    const registos = construir({ lancamentos: [...lancamentosDoGerador(), trocado] });
    await soMuda(registos, 'datas-e-periodos', 'falhou');
    const v = await verificacao(registos, 'datas-e-periodos');
    expect(v.itens).toStrictEqual([`P1: período 4 com data 31/03/${ANO}`]);
    expect(v.valores).toStrictEqual({ foraDoExercicio: 0, foraDoPeriodo: 1, lancamentosAVer: 1 });
  });

  it('R4: um lançamento fora do exercício e com o mês errado dá os dois itens, mas conta 1 lançamento', async () => {
    const duplo = lancamento('X1', par(), { periodo: 4, dia: criarDataCivil(ANO + 1, 3, 10) });
    const registos = construir({ lancamentos: [...lancamentosDoGerador(), duplo] });
    await soMuda(registos, 'datas-e-periodos', 'falhou');
    const v = await verificacao(registos, 'datas-e-periodos');
    expect(v.itens).toStrictEqual([
      `X1: data 10/03/${ANO + 1} fora do exercício`,
      `X1: período 4 com data 10/03/${ANO + 1}`,
    ]);
    expect(v.valores).toStrictEqual({ foraDoExercicio: 1, foraDoPeriodo: 1, lancamentosAVer: 1 });
    expect(v.detalhe).toBe('1 lançamento(s) a ver');
  });

  it('⚠️ o mês só se confere nos períodos 1 a 12 (a abertura e o apuramento ficam de fora)', async () => {
    const linhas = par();
    const especiais = [
      lancamento('A0', linhas, { periodo: 0, dia: criarDataCivil(ANO, 1, 1) }),
      lancamento('A13', linhas, { periodo: 13, dia: criarDataCivil(ANO, 12, 31) }),
      lancamento('A16', linhas, { periodo: 16, dia: criarDataCivil(ANO, 12, 31), descricao: 'x' }),
    ];
    const registos = construir({ lancamentos: [...lancamentosDoGerador(), ...especiais] });
    expect(await resultados(registos)).toStrictEqual(COERENTE);
  });

  it('as datas do exercício leem-se como as do Primavera (DD-MM-AAAA também)', async () => {
    const registos = construir();
    const cabecalho = { inicio: `01-01-${ANO}`, fim: `31/12/${ANO}` };
    expect(await resultados({ ...registos, cabecalho })).toStrictEqual(COERENTE);
    const curto = { inicio: `${ANO}-01-01`, fim: `${ANO}-01-31` };
    expect((await resultados({ ...registos, cabecalho: curto }))['datas-e-periodos']).toBe(
      'falhou',
    );
  });

  it.each([
    ['vazias', '', ''],
    ['sem formato de data', 'ontem', 'hoje'],
    ['impossíveis', `${ANO}-02-30`, `${ANO}-13-45`],
  ])(
    'com as datas do exercício %s, não se confere se a data está dentro (como a app)',
    async (_, inicio, fim) => {
      const registos = construir({ lancamentos: [...lancamentosDoGerador(), FORA_DO_EXERCICIO] });
      expect(
        (await resultados({ ...registos, cabecalho: { inicio, fim } }))['datas-e-periodos'],
      ).toBe('passou');
    },
  );
});

describe('verificarSaft: 7, contas no plano', () => {
  it('R4: uma conta das linhas que não está no plano falha só na verificação 7, que só aparece aí', async () => {
    const desconhecida = lancamento('D1', [
      ['9999', 'D', 700],
      ['9999', 'C', 700],
    ]);
    const registos = construir({
      lancamentos: [...lancamentosDoGerador(), desconhecida],
      foraDoPlano: ['9999'],
    });
    await soMuda(registos, 'contas-no-plano', 'falhou');
    const v = await verificacao(registos, 'contas-no-plano');
    expect(v).toStrictEqual({
      codigo: 'contas-no-plano',
      resultado: 'falhou',
      etiqueta: 'Contas usadas nos lançamentos existem no plano de contas',
      detalhe: '1 conta(s) inexistente(s)',
      itens: ['9999'],
      valores: { contasInexistentes: 1 },
    });
  });

  it('vem a seguir à 6 e antes da 8, como na app', async () => {
    const registos = construir({
      lancamentos: [
        ...lancamentosDoGerador(),
        lancamento('D1', [
          ['9999', 'D', 1],
          ['9999', 'C', 1],
        ]),
      ],
      foraDoPlano: ['9999'],
    });
    const codigos = (await verificarSaft(registos)).map((v) => v.codigo);
    expect(codigos.slice(5, 8)).toStrictEqual([
      'datas-e-periodos',
      'contas-no-plano',
      'lancamentos-repetidos',
    ]);
  });
});

describe('verificarSaft: 8, lançamentos repetidos', () => {
  it('⚠️ um lançamento repetido fica só "a confirmar", e não falha', async () => {
    const base = lancamentosDoGerador();
    const primeiro = base[0];
    if (primeiro === undefined) throw new Error('O gerador não deu lançamentos.');
    const repetido = { ...primeiro, id: 'R1' };
    const registos = construir({ lancamentos: [...base, repetido] });
    await soMuda(registos, 'lancamentos-repetidos', 'a_confirmar');
    const v = await verificacao(registos, 'lancamentos-repetidos');
    expect(v.valores).toStrictEqual({ gruposRepetidos: 1 });
    expect(v.itens).toHaveLength(1);
    expect(v.itens[0]).toMatch(/ — L1, R1$/);
    expect(v.detalhe).toBe(
      '1 grupo(s) a confirmar — muitas vezes são despesas iguais e legítimas (portagens, pequenas compras)',
    );
  });

  it('⚠️ conta o mesmo conjunto de linhas por qualquer ordem e a descrição sem acentos nem maiúsculas', async () => {
    const um = lancamento('U1', par(), { descricao: 'Portagem' });
    const outro = lancamento('U2', [...par()].reverse(), { descricao: 'PORTAGEM' });
    const v = await verificacao(construir({ lancamentos: [um, outro] }), 'lancamentos-repetidos');
    expect(v.resultado).toBe('a_confirmar');
    expect(v.itens).toStrictEqual([`${formatar(cents(500))} — Portagem — U1, U2`]);
  });

  it.each([
    ['nada', {}, [['6241', 'D', 500] as const], 'a_confirmar'],
    ['outra data', { dia: criarDataCivil(ANO, 3, 11) }, [['6241', 'D', 500] as const], 'passou'],
    ['outra descrição', { descricao: 'Outra' }, [['6241', 'D', 500] as const], 'passou'],
    ['outra conta', {}, [['6242', 'D', 500] as const], 'passou'],
    ['outro lado', {}, [['6241', 'C', 500] as const], 'passou'],
    ['outro valor', {}, [['6241', 'D', 501] as const], 'passou'],
    ['mais uma linha', {}, [['6241', 'D', 500] as const, ['6241', 'D', 500] as const], 'passou'],
  ])('mudando %s, o resultado é %s', async (_, opcoes, linhas, esperado) => {
    const um = lancamento('U1', [['6241', 'D', 500]], { descricao: 'Portagem' });
    const outro = lancamento('U2', linhas, { descricao: 'Portagem', ...opcoes });
    const v = await verificacao(construir({ lancamentos: [um, outro] }), 'lancamentos-repetidos');
    expect(v.resultado).toBe(esperado);
  });

  it('os grupos vão do maior valor para o menor', async () => {
    const lancamentos = ['P1', 'G1', 'P2', 'G2'].map((id) =>
      lancamento(id, par(id.startsWith('G') ? 900 : 100), { descricao: 'Portagem' }),
    );
    const v = await verificacao(construir({ lancamentos }), 'lancamentos-repetidos');
    expect(v.itens.map((i) => i.split(' — ')[2])).toStrictEqual(['G1, G2', 'P1, P2']);
  });
});

describe('verificarSaft: 9, NIFs válidos', () => {
  it('um NIF com o dígito de controlo errado falha só na verificação 9', async () => {
    const registos = construir();
    const [primeira, ...resto] = registos.fichas;
    if (primeira === undefined) throw new Error('Sem fichas.');
    const errada = { ...primeira, nif: comDigitoErrado(primeira.nif) };
    const comErro = { ...registos, fichas: [errada, ...resto] };
    await soMuda(comErro, 'nifs-validos', 'falhou');
    const v = await verificacao(comErro, 'nifs-validos');
    expect(v.itens).toStrictEqual([
      `${errada.conta} ${errada.nome}: NIF ${errada.nif} com dígito de controlo inválido`,
    ]);
    expect(v.detalhe).toBe('1 NIF inválido(s)');
    expect(v.valores).toStrictEqual({
      nifsVerificados: registos.fichas.length,
      nifsInvalidos: 1,
    });
  });

  it('o mesmo NIF inválido em duas contas conta como 1 NIF inválido, com um item por ficha (decisão do dono, 2026-12-11, #72; a app contava 2)', async () => {
    const registos = construir();
    const errado = comDigitoErrado(nifsValidos()[0] ?? '');
    const fichas = [
      ...registos.fichas,
      { conta: '2111', nif: errado, nome: 'Cliente Inventado' },
      { conta: '2211', nif: errado, nome: '' },
    ];
    const v = await verificacao({ ...registos, fichas }, 'nifs-validos');
    expect(v.resultado).toBe('falhou');
    expect(v.detalhe).toBe('1 NIF inválido(s)');
    expect(v.itens).toStrictEqual([
      `2111 Cliente Inventado: NIF ${errado} com dígito de controlo inválido`,
      `2211: NIF ${errado} com dígito de controlo inválido`,
    ]);
    expect(v.valores).toStrictEqual({
      nifsVerificados: registos.fichas.length + 1,
      nifsInvalidos: 1,
    });
  });

  it('o item leva o nome da ficha só quando tem; sem nome, ou só com espaços, leva a conta e o NIF (#139)', async () => {
    const registos = construir();
    const errado = comDigitoErrado(nifsValidos()[0] ?? '');
    const fichas = [
      ...registos.fichas,
      { conta: '2111', nif: errado, nome: '  Cliente Inventado  ' },
      { conta: '2112', nif: errado, nome: '' },
      { conta: '2113', nif: errado, nome: ' \t ' },
    ];
    const v = await verificacao({ ...registos, fichas }, 'nifs-validos');
    expect(v.itens).toStrictEqual([
      `2111 Cliente Inventado: NIF ${errado} com dígito de controlo inválido`,
      `2112: NIF ${errado} com dígito de controlo inválido`,
      `2113: NIF ${errado} com dígito de controlo inválido`,
    ]);
  });

  it('diz quantos NIFs se verificaram', async () => {
    const registos = construir();
    const v = await verificacao(registos, 'nifs-validos');
    expect(v.detalhe).toBe(`${registos.fichas.length} NIF verificados`);
  });

  it('⚠️ ficam de fora a conta "Desconhecido", as fichas sem conta e o consumidor final', async () => {
    const registos = construir();
    const errado = comDigitoErrado(nifsValidos()[0] ?? '');
    const fichas = [
      ...registos.fichas,
      { conta: VERIFICACOES_SAFT.contaDesconhecida, nif: errado, nome: '' },
      { conta: '', nif: errado, nome: '' },
      { conta: '2119', nif: NIF_CONSUMIDOR_FINAL, nome: '' },
    ];
    const v = await verificacao({ ...registos, fichas }, 'nifs-validos');
    expect(v.resultado).toBe('passou');
    expect(v.valores.nifsVerificados).toBe(registos.fichas.length);
  });

  it('⚠️ só se confere um NIF com 9 algarismos (um NIF estrangeiro ou com PT não)', async () => {
    const registos = construir();
    const errado = comDigitoErrado(nifsValidos()[0] ?? '');
    const fichas = [
      ...registos.fichas,
      { conta: '2219', nif: `PT${errado}`, nome: '' },
      { conta: '2218', nif: 'ESB1234567', nome: '' },
      { conta: '2217', nif: '', nome: '' },
    ];
    const v = await verificacao({ ...registos, fichas }, 'nifs-validos');
    expect(v.resultado).toBe('passou');
    // Os NIFs não vazios contam como verificados, como na app.
    expect(v.valores.nifsVerificados).toBe(registos.fichas.length + 2);
  });
});

describe('verificarSaft: 10, o mesmo NIF em várias contas', () => {
  it('⚠️ é só informação: fica "a confirmar", com ou sem casos, e nunca falha', async () => {
    const registos = construir();
    const v = await verificacao(registos, 'nif-em-varias-contas');
    expect(v).toStrictEqual({
      codigo: 'nif-em-varias-contas',
      resultado: 'a_confirmar',
      etiqueta: 'Mesmo NIF em várias contas',
      detalhe: 'nenhum caso',
      itens: [],
      valores: { casos: 0 },
    });
  });

  it('⚠️ o mesmo NIF em duas contas muda só a verificação 10, com o caso', async () => {
    const registos = construir();
    const [a, b, ...resto] = registos.fichas;
    if (a === undefined || b === undefined) throw new Error('Sem fichas.');
    const fichas = [a, { ...b, nif: a.nif }, ...resto];
    await soMuda({ ...registos, fichas }, 'nif-em-varias-contas', 'a_confirmar');
    const v = await verificacao({ ...registos, fichas }, 'nif-em-varias-contas');
    expect(v.valores).toStrictEqual({ casos: 1 });
    expect(v.itens).toStrictEqual([`NIF ${a.nif}: ${a.conta} ${a.nome} · ${b.conta} ${b.nome}`]);
    expect(v.detalhe).toBe(
      '1 caso(s) — normal se a entidade é cliente e fornecedor; caso contrário, contas duplicadas',
    );
  });

  it('cada conta leva o nome da sua ficha, se tiver; sem nome, ou só com espaços, só a conta (#139)', async () => {
    const registos = construir();
    const [a] = registos.fichas;
    if (a === undefined) throw new Error('Sem fichas.');
    const fichas = [
      ...registos.fichas,
      { conta: '2291', nif: a.nif, nome: '' },
      { conta: '2292', nif: a.nif, nome: '   ' },
    ];
    const v = await verificacao({ ...registos, fichas }, 'nif-em-varias-contas');
    expect(v.itens).toStrictEqual([`NIF ${a.nif}: ${a.conta} ${a.nome} · 2291 · 2292`]);
  });

  it('⚠️ com várias fichas da mesma conta e do mesmo NIF, a conta fica no lugar da primeira e com o nome da última, mesmo sem nome (como a app)', async () => {
    const registos = construir();
    const [a, b, ...resto] = registos.fichas;
    if (a === undefined || b === undefined) throw new Error('Sem fichas.');
    const fichas = [
      a,
      { ...b, nif: a.nif },
      { ...a, nome: 'Nome Mais Recente' },
      { ...b, nif: a.nif, nome: '' },
      ...resto,
    ];
    const v = await verificacao({ ...registos, fichas }, 'nif-em-varias-contas');
    expect(v.itens).toStrictEqual([`NIF ${a.nif}: ${a.conta} Nome Mais Recente · ${b.conta}`]);
  });

  it('duas fichas com o mesmo NIF na mesma conta não são um caso', async () => {
    const registos = construir();
    const [a] = registos.fichas;
    if (a === undefined) throw new Error('Sem fichas.');
    const v = await verificacao(
      { ...registos, fichas: [...registos.fichas, a] },
      'nif-em-varias-contas',
    );
    expect(v.valores).toStrictEqual({ casos: 0 });
  });
});

describe('verificarSaft: 11, contas de clientes e fornecedores sem ficha', () => {
  it('⚠️ uma conta 21 ou 22 com movimento e sem ficha fica só "a confirmar", e só aparece aí', async () => {
    const registos = construir();
    const [semFicha, ...resto] = registos.fichas;
    if (semFicha === undefined) throw new Error('Sem fichas.');
    await soMuda({ ...registos, fichas: resto }, 'contas-sem-ficha', 'a_confirmar');
    const v = await verificacao({ ...registos, fichas: resto }, 'contas-sem-ficha');
    expect(v).toStrictEqual({
      codigo: 'contas-sem-ficha',
      resultado: 'a_confirmar',
      etiqueta: 'Contas de clientes/fornecedores sem ficha (sem NIF) no SAF-T',
      detalhe: '1 conta(s)',
      itens: [`${semFicha.conta} Conta ${semFicha.conta}`],
      valores: { contasSemFicha: 1 },
    });
  });

  it('⚠️ uma ficha sem NIF, ou com o do consumidor final, conta como sem ficha (como a app)', async () => {
    const registos = construir();
    const [a, b, ...resto] = registos.fichas;
    if (a === undefined || b === undefined) throw new Error('Sem fichas.');
    const fichas = [{ ...a, nif: '' }, { ...b, nif: NIF_CONSUMIDOR_FINAL }, ...resto];
    const v = await verificacao({ ...registos, fichas }, 'contas-sem-ficha');
    expect(v.itens).toStrictEqual([`${a.conta} Conta ${a.conta}`, `${b.conta} Conta ${b.conta}`]);
  });

  it('⚠️ uma conta 21 ou 22 sem saldos nem movimento não precisa de ficha', async () => {
    const parada = lancamento('Z1', [
      ['2119', 'D', 400],
      ['2119', 'C', 400],
    ]);
    const registos = construir({ lancamentos: [...lancamentosDoGerador(), parada] });
    const fichas = registos.fichas.filter((f) => f.conta !== '2119');
    expect(await resultados({ ...registos, fichas })).toStrictEqual(COERENTE);
  });
});
