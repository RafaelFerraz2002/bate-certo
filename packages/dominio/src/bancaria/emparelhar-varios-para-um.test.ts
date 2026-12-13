import { criarGerador, SEMENTE_DOS_TESTES, type DataFicticia } from '@bate-certo/dados-ficticios';
import { cents, somar, type Cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { criarDataCivil, diasEntre, somarDias, type DataCivil } from '../comum/index.ts';
import type {
  DaEmpresaEConta,
  LinhaAEmparelhar,
  MovimentoAEmparelhar,
} from './emparelhar-um-para-um.ts';
import {
  emparelharVariosParaUm,
  LIMITES_VARIOS_PARA_UM,
  type EmparelhamentoVariosParaUm,
  type GrupoSugerido,
} from './emparelhar-varios-para-um.ts';

// Movimentos e linhas inventados aqui, com valores pequenos, ou do gerador de dados fictícios (#63).

const dia = (d: number, mes = 3, ano = 2031): DataCivil => criarDataCivil(ano, mes, d);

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

const mov = (data: DataCivil, valor: number): MovimentoAEmparelhar => ({
  data,
  valor: cents(valor),
  descritivo: 'MOV FICTICIO',
  ...ORIGEM,
});
const lin = (data: DataCivil, valor: number): LinhaAEmparelhar => ({
  data,
  valor: cents(valor),
  descricao: 'Linha ficticia',
  ...ORIGEM,
});

describe('emparelharVariosParaUm (R6, nível 3)', () => {
  it('R6: uma linha = vários movimentos (n:1), com os movimentos pela ordem recebida', () => {
    const linha = lin(dia(10), -1000);
    const [a, b] = [mov(dia(12), -400), mov(dia(9), -600)];
    expect(
      emparelharVariosParaUm({ ...ORIGEM, movimentos: [a, b], linhas: [linha] }),
    ).toStrictEqual({
      sugeridos: [{ tipo: 'n:1', movimentos: [a, b], linhas: [linha] }],
      limiteAtingido: false,
    });
  });

  it('R6: o mesmo objeto repetido nos "vários" entra no grupo só as vezes que a soma o escolheu', () => {
    const x = mov(dia(10), -400);
    const y = mov(dia(10), -600);
    const [grupo] = emparelharVariosParaUm({
      ...ORIGEM,
      movimentos: [x, x, y],
      linhas: [lin(dia(10), -1000)],
    }).sugeridos;
    expect(grupo?.movimentos).toStrictEqual([x, y]);
  });

  it('R6: o mesmo objeto repetido não se soma a si próprio; dois objetos iguais sim', () => {
    const x = mov(dia(10), 400);
    const linha = lin(dia(10), 800);
    expect(
      emparelharVariosParaUm({ ...ORIGEM, movimentos: [x, x], linhas: [linha] }).sugeridos,
    ).toHaveLength(0);
    const outro = mov(dia(10), 400);
    expect(
      emparelharVariosParaUm({ ...ORIGEM, movimentos: [x, outro], linhas: [linha] }).sugeridos,
    ).toHaveLength(1);
  });

  it('R6: um movimento = várias linhas (1:n)', () => {
    const movimento = mov(dia(10), 1500);
    const linhas = [lin(dia(10), 1000), lin(dia(11), 500)];
    expect(
      emparelharVariosParaUm({ ...ORIGEM, movimentos: [movimento], linhas }).sugeridos,
    ).toStrictEqual([{ tipo: '1:n', movimentos: [movimento], linhas }]);
  });

  it('R6: primeiro n:1 e depois 1:n, como a app; o que entrou num grupo não entra noutro (R7)', () => {
    const linhaPequena = lin(dia(10), 200);
    const movimentos = [mov(dia(10), 500), mov(dia(10), 120), mov(dia(10), 80)];
    const r = emparelharVariosParaUm({
      ...ORIGEM,
      movimentos,
      linhas: [linhaPequena, lin(dia(10), 300)],
    });
    expect(r.sugeridos).toStrictEqual([
      { tipo: 'n:1', movimentos: movimentos.slice(1), linhas: [linhaPequena] },
    ]);
  });

  it('R6: os itens a 7 dias entram no pool; a 8 dias já não', () => {
    const linha = lin(dia(10), -1000);
    const grupos = (diaDoMaior: number) =>
      emparelharVariosParaUm({
        ...ORIGEM,
        movimentos: [mov(dia(diaDoMaior), -600), mov(dia(17), -400)],
        linhas: [linha],
      }).sugeridos;
    expect(grupos(3)).toHaveLength(1);
    expect(grupos(2)).toHaveLength(0);
  });

  it('R6: os 7 dias contam-se por cima da passagem de ano', () => {
    const linha = lin(dia(3, 1, 2032), 900);
    const movimentos = [mov(dia(27, 12, 2031), 400), mov(dia(3, 1, 2032), 500)];
    expect(
      emparelharVariosParaUm({ ...ORIGEM, movimentos, linhas: [linha] }).sugeridos,
    ).toHaveLength(1);
  });

  it.each([Number.NaN, -Infinity])('recusa um valor que não é um inteiro seguro (%s)', (valor) => {
    const estranho = { ...mov(dia(10), 0), valor: valor as Cents };
    expect(() => emparelharVariosParaUm({ ...ORIGEM, movimentos: [estranho], linhas: [] })).toThrow(
      RangeError,
    );
  });

  it('R6: até 8 itens num grupo; com 9 já não', () => {
    const grupos = (itens: number) =>
      emparelharVariosParaUm({
        ...ORIGEM,
        movimentos: Array.from({ length: itens }, () => mov(dia(10), 100)),
        linhas: [lin(dia(10), itens * 100)],
      }).sugeridos;
    expect(grupos(8)[0]?.movimentos).toHaveLength(LIMITES_VARIOS_PARA_UM.maxItens);
    expect(grupos(9)).toHaveLength(0);
  });

  it('R6: o sinal diferente e o valor igual ou maior ficam fora do pool', () => {
    const r = emparelharVariosParaUm({
      ...ORIGEM,
      movimentos: [mov(dia(10), 700), mov(dia(10), -200), mov(dia(10), 500), mov(dia(10), 0)],
      linhas: [lin(dia(10), 500)],
    });
    expect(r.sugeridos).toHaveLength(0);
  });

  it('R6: diz quando o limite de passos foi atingido, sem grupo', () => {
    const semPar = {
      ...ORIGEM,
      movimentos: [mov(dia(10), 100), mov(dia(10), 100), mov(dia(10), 100)],
      linhas: [lin(dia(10), 300)],
    };
    expect(emparelharVariosParaUm(semPar, { maxPassos: 2 })).toStrictEqual({
      sugeridos: [],
      limiteAtingido: true,
    });
    expect(emparelharVariosParaUm(semPar).limiteAtingido).toBe(false);
  });

  it('R2: nenhum grupo sai como aceite, só como sugerido', () => {
    const r = emparelharVariosParaUm({
      ...ORIGEM,
      movimentos: [mov(dia(10), 100), mov(dia(10), 200)],
      linhas: [lin(dia(10), 300)],
    });
    expect(Object.keys(r)).toStrictEqual(['sugeridos', 'limiteAtingido']);
  });

  it('sem nada sem par, não há grupos', () => {
    expect(emparelharVariosParaUm({ ...ORIGEM, movimentos: [], linhas: [] })).toStrictEqual({
      sugeridos: [],
      limiteAtingido: false,
    });
  });

  it('R15: um movimento da empresa A e uma linha da empresa B, com a mesma data e valor, são recusados', () => {
    const linha = { ...lin(dia(10), -1000), empresa: OUTRA_EMPRESA.id };
    expect(() =>
      emparelharVariosParaUm({ ...ORIGEM, movimentos: [mov(dia(10), -1000)], linhas: [linha] }),
    ).toThrow(/^R15: a linha 1 é de outra empresa/);
  });

  it('R15: um movimento e uma linha de contas diferentes da mesma empresa são recusados', () => {
    const movimento = { ...mov(dia(10), -1000), conta: OUTRA_CONTA.id };
    expect(() =>
      emparelharVariosParaUm({ ...ORIGEM, movimentos: [movimento], linhas: [lin(dia(10), -1000)] }),
    ).toThrow(/^R15: o movimento 1 é de outra conta/);
    expect(() =>
      emparelharVariosParaUm({ ...ORIGEM, conta: OUTRA_CONTA.id, movimentos: [], linhas: [] }),
    ).not.toThrow();
  });

  it.each(['', '  '])('R15: recusa uma empresa ou uma conta vazia («%s»)', (vazia) => {
    expect(() =>
      emparelharVariosParaUm({ ...ORIGEM, empresa: vazia, movimentos: [], linhas: [] }),
    ).toThrow(RangeError);
  });

  it.each([Number.NaN, Infinity, -1, 2.5])('recusa uns dias ou limites inválidos (%s)', (valor) => {
    const semPar = { ...ORIGEM, movimentos: [], linhas: [] };
    expect(() => emparelharVariosParaUm(semPar, { dias: valor })).toThrow(RangeError);
    expect(() => emparelharVariosParaUm(semPar, { maxItens: valor })).toThrow(RangeError);
  });
});

// --- Propriedades.

const elemento = fc.record({
  dias: fc.integer({ min: 0, max: 20 }),
  valor: fc.constantFrom(-300, -200, -100, 100, 200, 300, 500),
});

/** O elemento "um" do grupo e os "vários". */
const ladosDoGrupo = <M, L>(g: GrupoSugerido<M, L>) =>
  g.tipo === 'n:1'
    ? { um: g.linhas, varios: g.movimentos }
    : { um: g.movimentos, varios: g.linhas };

describe('emparelharVariosParaUm: propriedades', () => {
  it('R6 e R7: cada grupo soma o valor do "um", a ±7 dias, até 8 itens, e nenhum elemento está em dois', () => {
    fc.assert(
      fc.property(
        fc.array(elemento, { maxLength: 12 }),
        fc.array(elemento, { maxLength: 12 }),
        (ms, ls) => {
          const movimentos = ms.map(({ dias, valor }) => mov(somarDias(dia(1), dias), valor));
          const linhas = ls.map(({ dias, valor }) => lin(somarDias(dia(1), dias), valor));
          const { sugeridos } = emparelharVariosParaUm({ ...ORIGEM, movimentos, linhas });
          const todos = sugeridos.flatMap((g) => [...g.movimentos, ...g.linhas]);
          expect(new Set(todos).size).toBe(todos.length);
          for (const grupo of sugeridos) {
            const { um, varios } = ladosDoGrupo(grupo);
            const [principal] = um;
            expect(um).toHaveLength(1);
            expect(varios.length).toBeGreaterThanOrEqual(2);
            expect(varios.length).toBeLessThanOrEqual(LIMITES_VARIOS_PARA_UM.maxItens);
            expect(somar(varios.map((v) => v.valor))).toBe(principal?.valor);
            for (const v of varios) {
              expect(
                Math.abs(diasEntre(v.data, (principal as MovimentoAEmparelhar).data)),
              ).toBeLessThanOrEqual(LIMITES_VARIOS_PARA_UM.dias);
            }
          }
        },
      ),
    );
  });

  it('R15: com listas todas da mesma empresa e conta, qualquer que seja, os grupos são os mesmos', () => {
    const outraOrigem = fc.record({
      empresa: fc.constantFrom(...EMPRESAS.map((e) => e.id)),
      conta: fc.constantFrom(...EMPRESAS.flatMap((e) => e.contas.map((c) => c.id))),
    });
    fc.assert(
      fc.property(
        fc.array(elemento, { maxLength: 12 }),
        fc.array(elemento, { maxLength: 12 }),
        outraOrigem,
        (ms, ls, outra) => {
          const movimentos = ms.map(({ dias, valor }) => mov(somarDias(dia(1), dias), valor));
          const linhas = ls.map(({ dias, valor }) => lin(somarDias(dia(1), dias), valor));
          const mudar = <T extends DaEmpresaEConta>(x: T): T => ({ ...x, ...outra });
          const outros = { movimentos: movimentos.map(mudar), linhas: linhas.map(mudar) };
          const porPosicoes = (
            r: EmparelhamentoVariosParaUm<MovimentoAEmparelhar, LinhaAEmparelhar>,
            listas: typeof outros,
          ) => ({
            limiteAtingido: r.limiteAtingido,
            sugeridos: r.sugeridos.map((g) => [
              g.tipo,
              g.movimentos.map((m) => listas.movimentos.indexOf(m)),
              g.linhas.map((l) => listas.linhas.indexOf(l)),
            ]),
          });
          expect(
            porPosicoes(emparelharVariosParaUm({ ...outra, ...outros }), outros),
          ).toStrictEqual(
            porPosicoes(emparelharVariosParaUm({ ...ORIGEM, movimentos, linhas }), {
              movimentos,
              linhas,
            }),
          );
        },
      ),
    );
  });

  it('R6: uma linha gerada que junta dois movimentos do mesmo sentido a ±7 dias tem um grupo n:1', () => {
    const dataCivil = ({ ano, mes, dia: d }: DataFicticia) => criarDataCivil(ano, mes, d);
    fc.assert(
      fc.property(fc.integer(), fc.nat(), fc.nat(), (semente, i, j) => {
        const gerador = criarGerador(semente);
        const conta = gerador.gabinetes()[0]?.empresas[0]?.contas[0];
        if (conta === undefined) throw new Error('O gerador não deu nenhuma conta.');
        const movimentos = gerador
          .extrato(conta, { movimentos: 10 })
          .movimentos.map((m) => mov(dataCivil(m.dataLancamento), m.valor));
        const a = movimentos[i % movimentos.length] as MovimentoAEmparelhar;
        const b = movimentos[j % movimentos.length] as MovimentoAEmparelhar;
        fc.pre(a !== b && Math.sign(a.valor) === Math.sign(b.valor));
        fc.pre(Math.abs(diasEntre(a.data, b.data)) <= LIMITES_VARIOS_PARA_UM.dias);
        const linha = lin(a.data, somar([a.valor, b.valor]));
        const { sugeridos } = emparelharVariosParaUm({ ...ORIGEM, movimentos, linhas: [linha] });
        expect(sugeridos.map((g) => g.linhas)).toStrictEqual([[linha]]);
      }),
    );
  });
});
