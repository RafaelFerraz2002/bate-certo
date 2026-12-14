import {
  criarGerador,
  SEMENTE_DOS_TESTES,
  type DataFicticia,
  type LancamentoFicticio,
} from '@bate-certo/dados-ficticios';
import { cents, type Cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  criarDataCivil,
  somarDias,
  type DataCivil,
  type LancamentoContabilistico,
} from '../comum/index.ts';
import { linhasDaConta } from './conta-12.ts';
import {
  CUSTO_DO_PAR,
  emparelharUmParaUm,
  JANELA_DO_PAR,
  type DaEmpresaEConta,
  type EmparelhamentoUmParaUm,
  type JanelaDoPar,
  type LinhaAEmparelhar,
  type MovimentoAEmparelhar,
  type ParUmParaUm,
} from './emparelhar-um-para-um.ts';

// Movimentos e linhas inventados aqui, com valores pequenos, ou do gerador de dados fictícios (#63).

const dia = (mes: number, d: number, ano = 2031): DataCivil => criarDataCivil(ano, mes, d);

// R15: as empresas e as contas do gerador; a primeira empresa com duas contas ou mais.
const EMPRESAS = criarGerador(SEMENTE_DOS_TESTES)
  .gabinetes()
  .flatMap((g) => g.empresas);
const EMPRESA = EMPRESAS.find((e) => e.contas.length >= 2);
const OUTRA_EMPRESA = EMPRESAS.find((e) => e !== EMPRESA);
if (EMPRESA === undefined || OUTRA_EMPRESA === undefined) throw new Error('Faltam empresas.');
const [CONTA, OUTRA_CONTA] = EMPRESA.contas;
if (CONTA === undefined || OUTRA_CONTA === undefined) throw new Error('Faltam contas.');
const ORIGEM: DaEmpresaEConta = { empresa: EMPRESA.id, conta: CONTA.id };

const mov = (
  data: DataCivil,
  valor: number,
  descritivo = 'MOV FICTICIO',
): MovimentoAEmparelhar => ({
  data,
  valor: cents(valor),
  descritivo,
  ...ORIGEM,
});

const lin = (data: DataCivil, valor: number, descricao = 'Linha ficticia'): LinhaAEmparelhar => ({
  data,
  valor: cents(valor),
  descricao,
  ...ORIGEM,
});

/** As listas da empresa e conta de `ORIGEM`. */
const emparelhar = <M extends MovimentoAEmparelhar, L extends LinhaAEmparelhar>(
  movimentos: readonly M[],
  linhas: readonly L[],
  opcoes?: Partial<JanelaDoPar>,
) => emparelharUmParaUm({ ...ORIGEM, movimentos, linhas }, opcoes);

/** Um movimento a 1 de março e uma linha do mesmo valor `dias` dias depois (antes, se negativo). */
function aDias(dias: number) {
  const movimento = mov(dia(3, 1), -1000);
  return emparelhar([movimento], [lin(somarDias(movimento.data, dias), -1000)]);
}

describe('emparelharUmParaUm: a janela do par (R6)', () => {
  it('R6: a contabilidade até 45 dias depois do banco é par; com 46 já não', () => {
    expect(aDias(45).aceitesPeloSistema).toHaveLength(1);
    expect(aDias(46).aceitesPeloSistema).toHaveLength(0);
    expect(aDias(46).semPar.movimentos).toHaveLength(1);
  });

  it('R6: a contabilidade até 60 dias antes do banco é par (cheques); com 61 já não', () => {
    expect(aDias(-60).aceitesPeloSistema).toHaveLength(1);
    expect(aDias(-61).aceitesPeloSistema).toHaveLength(0);
  });

  it('R6: um cêntimo de diferença não é par', () => {
    const r = emparelhar([mov(dia(3, 1), 1000)], [lin(dia(3, 1), 1001)]);
    expect(r.aceitesPeloSistema).toHaveLength(0);
    expect(r.semPar.linhas).toHaveLength(1);
  });

  it('R6: o mesmo valor com o sinal trocado não é par', () => {
    const r = emparelhar([mov(dia(3, 1), 1000)], [lin(dia(3, 1), -1000)]);
    expect(r.aceitesPeloSistema).toHaveLength(0);
    expect(r.sugeridos).toHaveLength(0);
  });

  it('R6: conta os dias de calendário no fim do mês e do ano, e no 29 de fevereiro', () => {
    const fimDoAno = mov(dia(12, 31, 2030), 500);
    expect(emparelhar([fimDoAno], [lin(dia(2, 14), 500)]).aceitesPeloSistema).toHaveLength(1);
    expect(emparelhar([fimDoAno], [lin(dia(2, 15), 500)]).aceitesPeloSistema).toHaveLength(0);
    const bissexto = mov(dia(2, 29, 2032), 500);
    const [par] = emparelhar([bissexto], [lin(dia(4, 14, 2032), 500)]).aceitesPeloSistema;
    expect(par?.dias).toBe(45);
    expect(emparelhar([bissexto], [lin(dia(12, 30, 2031), 500)]).semPar.linhas).toHaveLength(1);
  });

  it('R6: a janela entra como parâmetro; antes do banco vale a maior das duas, como na app', () => {
    const movimento = mov(dia(3, 1), 700);
    const linhas = [lin(dia(3, 11), 700), lin(dia(2, 19), 700)];
    expect(
      emparelhar([movimento], linhas, { janela: 10, janelaAntes: 0 }).sugeridos.map((p) => p.dias),
    ).toStrictEqual([-10, 10]);
    expect(emparelhar([movimento], linhas, { janela: 9 }).aceitesPeloSistema).toHaveLength(1);
    expect(JANELA_DO_PAR).toStrictEqual({ janela: 45, janelaAntes: 60 });
  });

  it.each([Number.NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    'recusa uma janela que não é um inteiro ≥ 0 (%s)',
    (valor) => {
      expect(() => emparelhar([], [], { janela: valor })).toThrow(RangeError);
      expect(() => emparelhar([], [], { janelaAntes: valor })).toThrow(RangeError);
    },
  );

  it('R6: conta os dias também no ano 0001', () => {
    const [par] = emparelhar(
      [mov(dia(1, 1, 1), 500)],
      [lin(dia(2, 15, 1), 500)],
    ).aceitesPeloSistema;
    expect(par?.dias).toBe(45);
  });

  it.each([Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 2])(
    'recusa um valor que não é um inteiro seguro de cêntimos (%s), mesmo igual dos dois lados',
    (valor) => {
      const movimento = { ...mov(dia(3, 1), 0), valor: valor as Cents };
      const linha = { ...lin(dia(3, 1), 0), valor: valor as Cents };
      expect(() => emparelhar([movimento], [linha])).toThrow(RangeError);
      expect(() => emparelhar([], [linha])).toThrow(RangeError);
    },
  );

  it('sem movimentos ou sem linhas, tudo fica sem par', () => {
    const movimentos = [mov(dia(3, 1), 100)];
    const linhas = [lin(dia(3, 1), 100)];
    expect(emparelhar([], [])).toStrictEqual({
      aceitesPeloSistema: [],
      sugeridos: [],
      semPar: { movimentos: [], linhas: [] },
    });
    expect(emparelhar(movimentos, []).semPar.movimentos).toStrictEqual(movimentos);
    expect(emparelhar([], linhas).semPar.linhas).toStrictEqual(linhas);
  });
});

describe('emparelharUmParaUm: exato e provável (R2, R6)', () => {
  it('R2: com um só candidato dos dois lados, o par é aceite pelo sistema', () => {
    const movimento = mov(dia(3, 1), -2500);
    const linha = lin(dia(3, 2), -2500);
    expect(emparelhar([movimento], [linha])).toStrictEqual({
      aceitesPeloSistema: [{ movimento, linha, dias: 1, custo: 1.5 }],
      sugeridos: [],
      semPar: { movimentos: [], linhas: [] },
    });
  });

  it('R2: dois movimentos iguais e uma linha: nada é aceite, os dois pares ficam sugeridos', () => {
    const a = mov(dia(3, 1), 900);
    const b = mov(dia(3, 1), 900);
    const linha = lin(dia(3, 3), 900);
    const r = emparelhar([a, b], [linha]);
    expect(r.aceitesPeloSistema).toHaveLength(0);
    expect(r.sugeridos.map((p) => p.movimento)).toStrictEqual([a, b]);
  });

  it('R2: dois movimentos iguais e duas linhas iguais: os quatro pares ficam sugeridos, pela ordem do banco e depois da contabilidade', () => {
    const movimentos = [mov(dia(3, 1), 900), mov(dia(3, 1), 900)];
    const linhas = [lin(dia(3, 1), 900), lin(dia(3, 1), 900)];
    const r = emparelhar(movimentos, linhas);
    expect(r.aceitesPeloSistema).toHaveLength(0);
    expect(
      r.sugeridos.map((p) => [movimentos.indexOf(p.movimento), linhas.indexOf(p.linha)]),
    ).toStrictEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ]);
  });

  it('R2: um par exato ao lado de um provável continua aceite', () => {
    const exato = mov(dia(3, 5), 4321);
    const r = emparelhar(
      [exato, mov(dia(3, 1), 900)],
      [lin(dia(3, 6), 4321), lin(dia(3, 1), 900), lin(dia(3, 2), 900)],
    );
    expect(r.aceitesPeloSistema.map((p) => p.movimento)).toStrictEqual([exato]);
    expect(r.sugeridos).toHaveLength(2);
  });

  it('R6: o custo desempata pela data: a linha mais perto vem primeiro, e um dia depois pesa mais do que antes', () => {
    const r = emparelhar(
      [mov(dia(3, 10), 300)],
      [lin(dia(3, 14), 300), lin(dia(3, 12), 300), lin(dia(3, 8), 300)],
    );
    expect(r.sugeridos.map((p) => [p.dias, p.custo])).toStrictEqual([
      [-2, 2],
      [2, 2.5],
      [4, 4.5],
    ]);
  });

  it('R6: o custo desempata pela afinidade dos descritivos, até 6 pontos', () => {
    const r = emparelhar(
      [mov(dia(3, 10), 300, 'TRF FATURA 4567 FORNECEDOR')],
      [
        lin(dia(3, 10), 300, 'Outra coisa'),
        lin(dia(3, 15), 300, 'Fatura 4567'),
        lin(dia(3, 20), 300, 'Fatura 4567 fornecedor 1234 9876 extra'),
      ],
    );
    // Afinidade 3 (4567 vale 2, FATURA vale 1): 5 + 0,5 − 4,5. Afinidade 4: 10 + 0,5 − 6.
    expect(r.sugeridos.map((p) => [p.dias, p.custo])).toStrictEqual([
      [0, 0],
      [5, 1],
      [10, 4.5],
    ]);
    const muita = emparelhar(
      [mov(dia(3, 10), 300, '1111 2222 3333 4444'), mov(dia(3, 10), 300)],
      [lin(dia(3, 10), 300, '1111 2222 3333 4444')],
    );
    expect(muita.sugeridos[0]?.custo).toBe(-CUSTO_DO_PAR.maximoAfinidade * 1.5);
  });
});

describe('emparelharUmParaUm: a mesma empresa e a mesma conta (R15)', () => {
  it('R15: um movimento da empresa A e uma linha da empresa B, com a mesma data e valor, são recusados', () => {
    const movimento = mov(dia(3, 1), 1000);
    const linha = { ...lin(dia(3, 1), 1000), empresa: OUTRA_EMPRESA.id };
    expect(() => emparelhar([movimento], [linha])).toThrow(
      new RangeError(
        'R15: a linha 1 é de outra empresa; um emparelhamento só liga elementos da mesma empresa e da mesma conta.',
      ),
    );
    const deFora = { ...movimento, empresa: OUTRA_EMPRESA.id };
    expect(() => emparelhar([movimento, deFora], [lin(dia(3, 1), 1000)])).toThrow(
      /^R15: o movimento 2 é de outra empresa/,
    );
  });

  it('R15: um movimento e uma linha de contas diferentes da mesma empresa são recusados', () => {
    const movimento = { ...mov(dia(3, 1), 1000), conta: OUTRA_CONTA.id };
    expect(() => emparelhar([movimento], [lin(dia(3, 1), 1000)])).toThrow(
      /^R15: o movimento 1 é de outra conta/,
    );
    const linha = { ...lin(dia(3, 1), 1000), conta: OUTRA_CONTA.id };
    expect(() => emparelhar([mov(dia(3, 1), 1000)], [linha])).toThrow(
      /^R15: a linha 1 é de outra conta/,
    );
  });

  it('R15: as listas de outra empresa ou conta recusam os elementos de ORIGEM, mesmo sem candidatos', () => {
    const listas = { movimentos: [mov(dia(3, 1), 1000)], linhas: [] };
    expect(() =>
      emparelharUmParaUm({ ...listas, empresa: OUTRA_EMPRESA.id, conta: CONTA.id }),
    ).toThrow(/^R15: o movimento 1 é de outra empresa/);
    expect(() => emparelharUmParaUm({ ...listas, ...ORIGEM, conta: OUTRA_CONTA.id })).toThrow(
      /^R15: o movimento 1 é de outra conta/,
    );
  });

  it.each(['', '   '])('R15: recusa uma empresa ou uma conta vazia («%s»)', (vazia) => {
    const listas = { movimentos: [], linhas: [] };
    expect(() => emparelharUmParaUm({ ...listas, ...ORIGEM, empresa: vazia })).toThrow(
      'R15: a empresa das listas a emparelhar não pode vir vazia.',
    );
    expect(() => emparelharUmParaUm({ ...listas, ...ORIGEM, conta: vazia })).toThrow(
      'R15: a conta das listas a emparelhar não pode vir vazia.',
    );
  });
});

// --- Propriedades.

const elementoArbitrario = fc
  .record({ dias: fc.integer({ min: -90, max: 90 }), valor: fc.constantFrom(-500, 100, 250) })
  .map(({ dias, valor }) => ({ data: somarDias(dia(6, 1), dias), valor }));
const movimentoArbitrario = elementoArbitrario.map(({ data, valor }) => mov(data, valor));
const linhaArbitraria = elementoArbitrario.map(({ data, valor }) => lin(data, valor));

/** O resultado com cada elemento trocado pela sua posição nas listas (para comparar cópias). */
function porPosicoes<M, L>(
  r: EmparelhamentoUmParaUm<M, L>,
  { movimentos, linhas }: { readonly movimentos: readonly M[]; readonly linhas: readonly L[] },
) {
  const par = (p: ParUmParaUm<M, L>) => [
    movimentos.indexOf(p.movimento),
    linhas.indexOf(p.linha),
    p.dias,
    p.custo,
  ];
  return {
    aceitesPeloSistema: r.aceitesPeloSistema.map(par),
    sugeridos: r.sugeridos.map(par),
    semPar: [
      r.semPar.movimentos.map((m) => movimentos.indexOf(m)),
      r.semPar.linhas.map((l) => linhas.indexOf(l)),
    ],
  };
}

describe('emparelharUmParaUm: propriedades', () => {
  it('R7: nenhum movimento nem linha está em dois pares aceites, e cada um está num só dos três grupos', () => {
    fc.assert(
      fc.property(
        fc.array(movimentoArbitrario, { maxLength: 12 }),
        fc.array(linhaArbitraria, { maxLength: 12 }),
        (movimentos, linhas) => {
          const r = emparelhar(movimentos, linhas);
          const aceitesM = r.aceitesPeloSistema.map((p) => p.movimento);
          const aceitesL = r.aceitesPeloSistema.map((p) => p.linha);
          expect(new Set(aceitesM).size).toBe(aceitesM.length);
          expect(new Set(aceitesL).size).toBe(aceitesL.length);
          const sugeridosM = new Set(r.sugeridos.map((p) => p.movimento));
          const sugeridosL = new Set(r.sugeridos.map((p) => p.linha));
          for (const m of movimentos) {
            const grupos = [
              aceitesM.includes(m),
              sugeridosM.has(m),
              r.semPar.movimentos.includes(m),
            ];
            expect(grupos.filter(Boolean)).toHaveLength(1);
          }
          for (const l of linhas) {
            const grupos = [aceitesL.includes(l), sugeridosL.has(l), r.semPar.linhas.includes(l)];
            expect(grupos.filter(Boolean)).toHaveLength(1);
          }
        },
      ),
    );
  });

  it('R15: com listas todas da mesma empresa e conta, qualquer que seja, os pares são os mesmos', () => {
    const ids = {
      empresa: fc.constantFrom(...EMPRESAS.map((e) => e.id)),
      conta: fc.constantFrom(...EMPRESAS.flatMap((e) => e.contas.map((c) => c.id))),
    };
    fc.assert(
      fc.property(
        fc.array(movimentoArbitrario, { maxLength: 12 }),
        fc.array(linhaArbitraria, { maxLength: 12 }),
        fc.record(ids),
        (movimentos, linhas, outra) => {
          const mudar = <T extends DaEmpresaEConta>(x: T): T => ({ ...x, ...outra });
          const outros = { movimentos: movimentos.map(mudar), linhas: linhas.map(mudar) };
          expect(porPosicoes(emparelharUmParaUm({ ...outra, ...outros }), outros)).toStrictEqual(
            porPosicoes(emparelhar(movimentos, linhas), { movimentos, linhas }),
          );
        },
      ),
    );
  });

  it('R6: numa contabilidade gerada que espelha o banco sem valores repetidos, todos os pares são exatos', () => {
    fc.assert(
      fc.property(fc.integer(), (semente) => {
        const { movimentos, linhas } = espelho(semente);
        fc.pre(new Set(movimentos.map((m) => m.valor)).size === movimentos.length);
        const r = emparelhar(movimentos, linhas);
        expect(r.aceitesPeloSistema).toHaveLength(movimentos.length);
        expect(r.aceitesPeloSistema.every((p) => p.dias === 0)).toBe(true);
        expect(r.sugeridos).toHaveLength(0);
        expect(r.semPar).toStrictEqual({ movimentos: [], linhas: [] });
      }),
    );
  });
});

// --- Uma contabilidade gerada que espelha o banco (gerador de dados fictícios, #63).

const dataCivil = ({ ano, mes, dia: d }: DataFicticia): DataCivil => criarDataCivil(ano, mes, d);

function lancamentoDoGerador(l: LancamentoFicticio, id: string): LancamentoContabilistico {
  const data = dataCivil(l.data);
  return {
    diario: l.diario,
    id,
    periodo: data.mes,
    data,
    numeroDocumento: l.numeroDocumento,
    linhas: l.linhas.map((linha, i) => ({ ...linha, recordId: String(i + 1), abertura: false })),
  };
}

function espelho(semente: number) {
  const gerador = criarGerador(semente);
  const conta = gerador.gabinetes()[0]?.empresas[0]?.contas[0];
  if (conta === undefined) throw new Error('O gerador não deu nenhuma conta.');
  const extrato = gerador.extrato(conta);
  const lancamentos = gerador
    .espelhoDoExtrato(extrato)
    .lancamentos.map((l, i) => lancamentoDoGerador(l, `T${i}`));
  const intervalo = { inicio: dataCivil(extrato.inicio), fim: dataCivil(extrato.fim) };
  return {
    movimentos: extrato.movimentos.map((m) =>
      mov(dataCivil(m.dataLancamento), m.valor, m.descritivo),
    ),
    linhas: linhasDaConta(lancamentos, conta.contaContabilistica, intervalo).map((linha) => ({
      ...linha,
      ...ORIGEM,
    })),
  };
}
