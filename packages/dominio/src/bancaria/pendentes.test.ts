import {
  criarGerador,
  type DataFicticia,
  type LancamentoFicticio,
} from '@bate-certo/dados-ficticios';
import { cents, type Cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { criarDataCivil, type DataCivil, type LancamentoContabilistico } from '../comum/index.ts';
import { janelaDeProcura, linhasDaConta, saldoBancoEm, saldoContabilidadeEm } from './conta-12.ts';
import { emparelharUmParaUm } from './emparelhar-um-para-um.ts';
import { juntarExtratos } from './juntar-extratos.ts';
import {
  classificarPendentes,
  mapaDeReconciliacao,
  type EmparelhamentoAceite,
  type ElementoPendente,
  type Pendentes,
} from './pendentes.ts';

// Movimentos e linhas inventados aqui, com valores pequenos, ou do gerador de dados fictícios (#63).

const dia = (mes: number, d: number, ano = 2031): DataCivil => criarDataCivil(ano, mes, d);
const el = (data: DataCivil, valor: number): ElementoPendente => ({ data, valor: cents(valor) });
const par = <M, L>(movimentos: M[], linhas: L[]): EmparelhamentoAceite<M, L> => ({
  movimentos,
  linhas,
});

/** Reconciliar fevereiro de 2031: de 1 a 28 de fevereiro. */
const FEVEREIRO = { inicio: dia(2, 1), referencia: dia(2, 28) };

describe('classificarPendentes (R6: os pendentes depois do emparelhamento)', () => {
  it('R6: uma linha até à data de referência emparelhada com um movimento depois dela fica pendente, com a nota', () => {
    const cheque = el(dia(2, 20), -50_000);
    const desconto = el(dia(3, 5), -50_000);
    const r = classificarPendentes(
      { movimentos: [desconto], linhas: [cheque], aceites: [par([desconto], [cheque])] },
      FEVEREIRO,
    );
    expect(r.contabilidade).toStrictEqual([
      {
        linha: cheque,
        nota: {
          tipo: 'movimentado-no-banco',
          data: dia(3, 5),
          texto: 'movimentado no banco em 05/03/2031',
        },
      },
    ]);
    expect(r.banco).toStrictEqual([]);
    expect(r.anteriores).toStrictEqual([]);
  });

  it('R6: uma linha antes do início emparelhada com um movimento do período é um pendente anterior já regularizado', () => {
    const cheque = el(dia(1, 20), -50_000);
    const desconto = el(dia(2, 3), -50_000);
    const r = classificarPendentes(
      { movimentos: [desconto], linhas: [cheque], aceites: [par([desconto], [cheque])] },
      FEVEREIRO,
    );
    expect(r.anteriores).toStrictEqual([
      {
        linha: cheque,
        nota: {
          tipo: 'regularizado-no-periodo',
          data: dia(2, 3),
          texto: 'pendente do período anterior, movimentado no banco em 03/02/2031',
        },
      },
    ]);
    expect(r.contabilidade).toStrictEqual([]);
    expect(r.banco).toStrictEqual([]);
  });

  it('R6: uma linha antes do início emparelhada com um movimento também anterior não é pendente', () => {
    const linha = el(dia(1, 20), 700);
    const movimento = el(dia(1, 21), 700);
    const r = classificarPendentes(
      { movimentos: [movimento], linhas: [linha], aceites: [par([movimento], [linha])] },
      FEVEREIRO,
    );
    expect(r).toStrictEqual({ contabilidade: [], banco: [], anteriores: [] });
  });

  it('R6: uma linha do período sem par fica pendente; antes do início ou depois da referência, não', () => {
    const noInicio = el(dia(2, 1), 100);
    const naReferencia = el(dia(2, 28), -200);
    const antes = el(dia(1, 31), 300);
    const depois = el(dia(3, 1), 400);
    const r = classificarPendentes(
      { movimentos: [], linhas: [naReferencia, antes, noInicio, depois], aceites: [] },
      FEVEREIRO,
    );
    expect(r.contabilidade).toStrictEqual([{ linha: noInicio }, { linha: naReferencia }]);
  });

  it('R6: um movimento até à referência emparelhado com uma linha depois dela fica pendente, com a nota', () => {
    const comissao = el(dia(2, 27), -250);
    const lancada = el(dia(3, 3), -250);
    const r = classificarPendentes(
      { movimentos: [comissao], linhas: [lancada], aceites: [par([comissao], [lancada])] },
      FEVEREIRO,
    );
    expect(r.banco).toStrictEqual([
      {
        movimento: comissao,
        nota: {
          tipo: 'lancado-na-contabilidade',
          data: dia(3, 3),
          texto: 'lançado na contabilidade em 03/03/2031',
        },
      },
    ]);
    expect(r.contabilidade).toStrictEqual([]);
  });

  it('R6: um movimento até à referência sem par fica pendente; depois dela, não', () => {
    const comissao = el(dia(2, 28), -250);
    const depois = el(dia(3, 1), -250);
    const r = classificarPendentes(
      { movimentos: [depois, comissao], linhas: [], aceites: [] },
      FEVEREIRO,
    );
    expect(r.banco).toStrictEqual([{ movimento: comissao }]);
  });

  it('R6: num grupo, conta a data mais tardia do outro lado', () => {
    const linha = el(dia(2, 25), 900);
    const antes = el(dia(2, 26), 400);
    const depois = el(dia(3, 2), 500);
    const r = classificarPendentes(
      { movimentos: [antes, depois], linhas: [linha], aceites: [par([antes, depois], [linha])] },
      FEVEREIRO,
    );
    expect(r.contabilidade.map((p) => p.nota?.data)).toStrictEqual([dia(3, 2)]);
    expect(r.banco).toStrictEqual([]);
  });

  it('R6: um emparelhamento sem linhas (um movimento e o seu estorno) não deixa pendentes, como a app', () => {
    const movimento = el(dia(2, 10), 100);
    const estorno = el(dia(2, 11), -100);
    const r = classificarPendentes(
      { movimentos: [movimento, estorno], linhas: [], aceites: [par([movimento, estorno], [])] },
      FEVEREIRO,
    );
    expect(r).toStrictEqual({ contabilidade: [], banco: [], anteriores: [] });
  });

  it('R6: os pendentes saem por ordem de data; dois iguais sem par ficam os dois', () => {
    const a = el(dia(2, 9), 100);
    const b = el(dia(2, 9), 100);
    const c = el(dia(2, 2), 100);
    const r = classificarPendentes(
      { movimentos: [a, b, c], linhas: [a, b, c], aceites: [] },
      FEVEREIRO,
    );
    expect(r.banco.map((p) => p.movimento)).toStrictEqual([c, a, b]);
    expect(r.contabilidade.map((p) => p.linha)).toStrictEqual([c, a, b]);
  });

  it('R6: nos extremos das datas (29 de fevereiro, fim do ano, ano 0001)', () => {
    const bissexto = { inicio: dia(2, 1, 2032), referencia: dia(2, 29, 2032) };
    const linha = el(dia(2, 29, 2032), 100);
    const movimento = el(dia(3, 1, 2032), 100);
    expect(
      classificarPendentes(
        { movimentos: [movimento], linhas: [linha], aceites: [par([movimento], [linha])] },
        bissexto,
      ).contabilidade[0]?.nota?.texto,
    ).toBe('movimentado no banco em 01/03/2032');
    const primeiroAno = { inicio: dia(1, 1, 1), referencia: dia(12, 31, 1) };
    expect(
      classificarPendentes(
        { movimentos: [el(dia(12, 31, 1), 5)], linhas: [el(dia(1, 1, 1), 5)], aceites: [] },
        primeiroAno,
      ),
    ).toMatchObject({ contabilidade: [{}], banco: [{}] });
  });

  it('R7: um elemento em dois emparelhamentos aceites é recusado', () => {
    const linha = el(dia(2, 10), 100);
    const m1 = el(dia(2, 10), 100);
    const m2 = el(dia(2, 11), 100);
    expect(() =>
      classificarPendentes(
        {
          movimentos: [m1, m2],
          linhas: [linha],
          aceites: [par([m1], [linha]), par([m2], [linha])],
        },
        FEVEREIRO,
      ),
    ).toThrow(RangeError);
    expect(() =>
      classificarPendentes(
        { movimentos: [m1], linhas: [linha], aceites: [par([m1], [linha]), par([m1], [])] },
        FEVEREIRO,
      ),
    ).toThrow(RangeError);
  });

  it('recusa um emparelhamento com uma cópia, e não o próprio elemento, dos movimentos ou das linhas', () => {
    const linha = el(dia(2, 10), 100);
    const movimento = el(dia(2, 10), 100);
    const copia = { ...movimento };
    expect(() =>
      classificarPendentes(
        { movimentos: [movimento], linhas: [linha], aceites: [par([copia], [linha])] },
        FEVEREIRO,
      ),
    ).toThrow(RangeError);
    expect(() =>
      classificarPendentes(
        { movimentos: [movimento], linhas: [linha], aceites: [par([movimento], [{ ...linha }])] },
        FEVEREIRO,
      ),
    ).toThrow(RangeError);
  });

  it('R10: um grupo que atravessa a data de referência conta inteiro, como na app (⚠️)', () => {
    const movimento = el(dia(2, 20), 1_000);
    const ate = el(dia(2, 21), 600);
    const depois = el(dia(3, 2), 400);
    const r = classificarPendentes(
      {
        movimentos: [movimento],
        linhas: [ate, depois],
        aceites: [par([movimento], [ate, depois])],
      },
      FEVEREIRO,
    );
    expect(r.banco.map((p) => p.movimento)).toStrictEqual([movimento]);
    expect(r.contabilidade).toStrictEqual([]);
    // O banco tem os 1000 € e a contabilidade só os 600 € até R: o mapa mostra 600 € por explicar.
    const mapa = mapaDeReconciliacao({ saldoBanco: cents(1_000), saldoContab: cents(600) }, r);
    expect(mapa.diferenca).toBe(600);
  });

  it.each([Number.NaN, Infinity, 1.5])(
    'recusa um valor que não é um inteiro de cêntimos (%s)',
    (valor) => {
      const errado = { data: dia(2, 1), valor: valor as Cents };
      expect(() =>
        classificarPendentes({ movimentos: [errado], linhas: [], aceites: [] }, FEVEREIRO),
      ).toThrow(RangeError);
      expect(() =>
        classificarPendentes({ movimentos: [], linhas: [errado], aceites: [] }, FEVEREIRO),
      ).toThrow(RangeError);
    },
  );
});

const semPendentes: Pendentes<ElementoPendente, ElementoPendente> = {
  contabilidade: [],
  banco: [],
  anteriores: [],
};

describe('mapaDeReconciliacao (R10: o mapa a uma data)', () => {
  it('R10: os quatro totais, o saldo calculado e a diferença, como a app', () => {
    const pendentes = {
      contabilidade: [{ linha: el(dia(2, 3), 1000) }, { linha: el(dia(2, 4), -300) }],
      banco: [{ movimento: el(dia(2, 5), 200) }, { movimento: el(dia(2, 6), -50) }],
      anteriores: [],
    };
    const mapa = mapaDeReconciliacao(
      { saldoBanco: cents(10_000), saldoContab: cents(10_550) },
      pendentes,
    );
    expect(mapa).toMatchObject({
      pendContabD: 1000,
      pendContabC: 300,
      pendBancoC: 200,
      pendBancoD: 50,
      saldoCalculado: 10_000 + 1000 - 300 - 200 + 50,
      diferenca: 0,
      reconciliado: true,
      nPendentes: 4,
      pendentes,
    });
  });

  it('R10: sem pendentes e com saldos diferentes, a diferença é a dos saldos', () => {
    const mapa = mapaDeReconciliacao(
      { saldoBanco: cents(-100), saldoContab: cents(0) },
      semPendentes,
    );
    expect(mapa).toMatchObject({
      saldoCalculado: -100,
      diferenca: 100,
      reconciliado: false,
      nPendentes: 0,
    });
    expect(
      Object.is(
        mapaDeReconciliacao({ saldoBanco: cents(0), saldoContab: cents(0) }, semPendentes)
          .diferenca,
        -0,
      ),
    ).toBe(false);
  });

  it('R10: o mapa guarda uma cópia dos pendentes: mudar a lista depois não o deixa incoerente', () => {
    const banco = [{ movimento: el(dia(2, 5), -50) }];
    const pendentes = { contabilidade: [], banco, anteriores: [] };
    const mapa = mapaDeReconciliacao({ saldoBanco: cents(0), saldoContab: cents(50) }, pendentes);
    banco.push({ movimento: el(dia(2, 6), -70) });
    expect(mapa.pendentes.banco).toHaveLength(1);
    expect(mapa.nPendentes).toBe(1);
    expect(Object.isFrozen(mapa.pendentes.banco)).toBe(true);
  });

  it('R10: mudar um movimento ou uma linha depois não muda a fotografia (o detalhe e os totais)', () => {
    const movimento = { data: dia(2, 5), valor: cents(-50) };
    const linha = { data: dia(2, 3), valor: cents(1000) };
    const pendentes = {
      contabilidade: [{ linha }],
      banco: [{ movimento }],
      anteriores: [],
    };
    const mapa = mapaDeReconciliacao({ saldoBanco: cents(0), saldoContab: cents(0) }, pendentes);
    movimento.valor = cents(-70);
    movimento.data = dia(2, 9);
    linha.valor = cents(5);
    expect(mapa.pendentes.banco[0]?.movimento).toEqual({ data: dia(2, 5), valor: -50 });
    expect(mapa.pendentes.contabilidade[0]?.linha).toEqual({ data: dia(2, 3), valor: 1000 });
    expect(mapa.pendBancoD).toBe(50);
    expect(mapa.pendContabD).toBe(1000);
    expect(Object.isFrozen(mapa.pendentes.banco[0]?.movimento)).toBe(true);
    expect(Object.isFrozen(mapa.pendentes.banco[0]?.movimento.data)).toBe(true);
  });

  it('R10: a fotografia só guarda dados simples: um campo de outra classe (uma Date) dá erro', () => {
    const movimento = { data: dia(2, 5), valor: cents(-50), importadoEm: new Date(0) };
    expect(() =>
      mapaDeReconciliacao(
        { saldoBanco: cents(0), saldoContab: cents(50) },
        { contabilidade: [], banco: [{ movimento }], anteriores: [] },
      ),
    ).toThrow(
      new RangeError(
        'O mapa de reconciliação só guarda dados simples (objetos, listas, números e texto).',
      ),
    );
  });

  it('R10: recusa saldos que não são cêntimos inteiros seguros', () => {
    for (const errado of [Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() =>
        mapaDeReconciliacao({ saldoBanco: errado as Cents, saldoContab: cents(0) }, semPendentes),
      ).toThrow(RangeError);
    }
    expect(() =>
      mapaDeReconciliacao(
        { saldoBanco: cents(Number.MAX_SAFE_INTEGER), saldoContab: cents(0) },
        { ...semPendentes, contabilidade: [{ linha: el(dia(2, 1), 1) }] },
      ),
    ).toThrow(RangeError);
  });

  it('R10: invariante: saldoContab − (saldoBanco + pcd − pcc − pbc + pbd) = diferença', () => {
    const valor = fc.integer({ min: -1_000_000, max: 1_000_000 }).filter((v) => v !== 0);
    fc.assert(
      fc.property(
        fc.integer({ min: -10_000_000, max: 10_000_000 }),
        fc.integer({ min: -10_000_000, max: 10_000_000 }),
        fc.array(valor, { maxLength: 8 }),
        fc.array(valor, { maxLength: 8 }),
        (saldoBanco, saldoContab, contab, banco) => {
          const mapa = mapaDeReconciliacao(
            { saldoBanco: cents(saldoBanco), saldoContab: cents(saldoContab) },
            {
              contabilidade: contab.map((v) => ({ linha: el(dia(2, 1), v) })),
              banco: banco.map((v) => ({ movimento: el(dia(2, 1), v) })),
              anteriores: [],
            },
          );
          const { pendContabD: pcd, pendContabC: pcc, pendBancoC: pbc, pendBancoD: pbd } = mapa;
          expect(mapa.diferenca).toBe(saldoContab - (saldoBanco + pcd - pcc - pbc + pbd));
          expect([pcd, pcc, pbc, pbd].every((total) => total >= 0)).toBe(true);
          expect(mapa.reconciliado).toBe(mapa.diferenca === 0);
          expect(mapa.nPendentes).toBe(contab.length + banco.length);
        },
      ),
    );
  });
});

describe('R10: cenários fictícios do mapa', () => {
  const saldos = (saldoBanco: number, saldoContab: number) => ({
    saldoBanco: cents(saldoBanco),
    saldoContab: cents(saldoContab),
  });

  it('R10: um cheque de janeiro pago em fevereiro: pendente em janeiro, regularizado em fevereiro', () => {
    const cheque = el(dia(1, 20), -50_000);
    const desconto = el(dia(2, 5), -50_000);
    const emparelhamento = {
      movimentos: [desconto],
      linhas: [cheque],
      aceites: [par([desconto], [cheque])],
    };
    const janeiro = classificarPendentes(emparelhamento, {
      inicio: dia(1, 1),
      referencia: dia(1, 31),
    });
    // O banco ainda tem os 500 € que a contabilidade já tirou.
    expect(mapaDeReconciliacao(saldos(100_000, 50_000), janeiro)).toMatchObject({
      pendContabC: 50_000,
      diferenca: 0,
    });
    const fevereiro = classificarPendentes(emparelhamento, FEVEREIRO);
    expect(fevereiro.anteriores).toHaveLength(1);
    expect(mapaDeReconciliacao(saldos(50_000, 50_000), fevereiro)).toMatchObject({
      nPendentes: 0,
      diferenca: 0,
    });
  });

  it('R10: comissões só no banco ficam pendentes do banco e o mapa bate', () => {
    const comissoes = [el(dia(2, 10), -250), el(dia(2, 10), -58)];
    const r = classificarPendentes({ movimentos: comissoes, linhas: [], aceites: [] }, FEVEREIRO);
    expect(mapaDeReconciliacao(saldos(9_692, 10_000), r)).toMatchObject({
      pendBancoD: 308,
      diferenca: 0,
      reconciliado: true,
    });
  });

  it('R10: uma comissão lançada no mês seguinte fica pendente, com a nota, e o mapa bate', () => {
    const comissao = el(dia(2, 27), -250);
    const lancada = el(dia(3, 2), -250);
    const r = classificarPendentes(
      { movimentos: [comissao], linhas: [lancada], aceites: [par([comissao], [lancada])] },
      FEVEREIRO,
    );
    expect(r.banco[0]?.nota?.tipo).toBe('lancado-na-contabilidade');
    expect(mapaDeReconciliacao(saldos(9_750, 10_000), r)).toMatchObject({
      pendBancoD: 250,
      diferenca: 0,
    });
  });

  it('R10: a falta de um extrato a meio deixa linhas sem par e uma diferença por explicar', () => {
    // Os movimentos de 10 a 14 de fevereiro não chegaram; o saldo do banco a 28 já os inclui.
    const recebimento = el(dia(2, 12), 3_000);
    const pagamento = el(dia(2, 13), -1_000);
    const r = classificarPendentes(
      { movimentos: [], linhas: [recebimento, pagamento], aceites: [] },
      FEVEREIRO,
    );
    const mapa = mapaDeReconciliacao(saldos(12_000, 12_000), r);
    expect(mapa).toMatchObject({ pendContabD: 3_000, pendContabC: 1_000, diferenca: -2_000 });
    expect(mapa.reconciliado).toBe(false);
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

describe('R10: uma contabilidade gerada que espelha o banco', () => {
  it('R10: sem pendentes e com diferença 0, em qualquer data de referência', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer({ min: 1, max: 2 }), (semente, quantidade) => {
        const gerador = criarGerador(semente);
        const empresa = gerador.gabinetes()[0]?.empresas[0];
        const conta = empresa?.contas[0];
        if (empresa === undefined || conta === undefined) {
          throw new Error('O gerador não deu nenhuma conta.');
        }
        // R15: os movimentos e as linhas levam a empresa e a conta, para o emparelhamento.
        const origem = { empresa: empresa.id, conta: conta.id };
        const extratos = gerador.extratosSeguidos(conta, { quantidade });
        const lancamentos = extratos.flatMap((extrato, e) =>
          gerador
            .espelhoDoExtrato(extrato)
            .lancamentos.map((l, i) => lancamentoDoGerador(l, `E${e}-${i}`)),
        );
        const sequencia = juntarExtratos(
          extratos.map((extrato, i) => ({
            nome: `e${i}.pdf`,
            periodo: { inicio: dataCivil(extrato.inicio), fim: dataCivil(extrato.fim) },
            saldoInicial: extrato.saldoInicial,
            saldoFinal: extrato.saldoFinal,
            movimentos: extrato.movimentos.map((m) => ({
              data: dataCivil(m.dataLancamento),
              dataValor: dataCivil(m.dataValor),
              valor: m.valor,
              descritivo: m.descritivo,
            })),
          })),
        );
        const movimentos = sequencia.movimentos.map((junto) => ({ ...junto.movimento, ...origem }));
        fc.pre(new Set(movimentos.map((m) => m.valor)).size === movimentos.length);
        const [primeiro] = extratos;
        if (primeiro === undefined) throw new Error('Sem extratos.');
        const periodo = { inicio: dataCivil(primeiro.inicio), referencia: dataCivil(primeiro.fim) };
        const linhas = linhasDaConta(
          lancamentos,
          conta.contaContabilistica,
          janelaDeProcura(periodo.inicio, periodo.referencia),
        ).map((linha) => ({ ...linha, ...origem }));
        const { aceitesPeloSistema } = emparelharUmParaUm({ ...origem, movimentos, linhas });
        const pendentes = classificarPendentes(
          {
            movimentos,
            linhas,
            aceites: aceitesPeloSistema.map((p) => par([p.movimento], [p.linha])),
          },
          periodo,
        );
        const contaComAbertura = {
          id: conta.contaContabilistica,
          saldoAbertura: primeiro.saldoInicial,
        };
        const saldoBanco = saldoBancoEm(sequencia, periodo.referencia);
        if (saldoBanco === undefined) throw new Error('Sem saldo do banco.');
        const mapa = mapaDeReconciliacao(
          {
            saldoBanco,
            saldoContab: saldoContabilidadeEm(contaComAbertura, lancamentos, periodo.referencia),
          },
          pendentes,
        );
        expect(pendentes).toStrictEqual({ contabilidade: [], banco: [], anteriores: [] });
        expect(mapa.diferenca).toBe(0);
      }),
    );
  });
});
