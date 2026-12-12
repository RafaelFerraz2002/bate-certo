import { cents, somar, type Cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { criarDataCivil, type DataCivil } from '../comum/index.ts';
import {
  diferencaDeAbertura,
  explicarDiferencaDeAbertura,
  LIMITES_DIFERENCA_DE_ABERTURA,
} from './diferenca-de-abertura.ts';
import {
  classificarPendentes,
  mapaDeReconciliacao,
  type ElementoPendente,
  type EmparelhamentoDoPeriodo,
} from './pendentes.ts';

// Movimentos e linhas inventados aqui, com valores pequenos.

const dia = (mes: number, d: number, ano = 2031): DataCivil => criarDataCivil(ano, mes, d);
const el = (data: DataCivil, valor: number): ElementoPendente => ({ data, valor: cents(valor) });

type Emparelhamento = EmparelhamentoDoPeriodo<ElementoPendente, ElementoPendente>;

/**
 * Reconciliar de 1 de fevereiro a `referencia`, com o saldo do banco a 0 nos dois extremos e a
 * contabilidade com `diferenca` a mais nos dois: o que nenhum pendente do período explica vem da
 * abertura.
 */
function cenario(
  emparelhamento: Emparelhamento,
  diferenca: number,
  {
    inicio = dia(2, 1),
    referencia = dia(2, 28),
    banco = 0,
  }: { inicio?: DataCivil; referencia?: DataCivil; banco?: number } = {},
) {
  const periodo = { inicio, referencia };
  const pendentes = classificarPendentes(emparelhamento, periodo);
  const saldoBanco = cents(banco);
  const contab = mapaDeReconciliacao({ saldoBanco, saldoContab: cents(0) }, pendentes);
  // Acerta o saldo da contabilidade para a diferença do mapa ser a pedida.
  const saldoContab = cents(contab.saldoCalculado + diferenca);
  const mapa = mapaDeReconciliacao({ saldoBanco, saldoContab }, pendentes);
  const dados = {
    emparelhamento,
    periodo,
    saldoContabAbertura: cents(diferenca),
    saldoBancoAbertura: cents(0),
  };
  return { mapa, dados };
}

const soLinhas = (...linhas: ElementoPendente[]): Emparelhamento => ({
  movimentos: [],
  linhas,
  aceites: [],
});
const soMovimentos = (...movimentos: ElementoPendente[]): Emparelhamento => ({
  movimentos,
  linhas: [],
  aceites: [],
});

describe('explicarDiferencaDeAbertura (R10: a diferença de abertura)', () => {
  it('R10: os limites são os da app (6 linhas, 4 movimentos, 45 dias, pool de 22, 60 000 passos)', () => {
    expect(LIMITES_DIFERENCA_DE_ABERTURA).toStrictEqual({
      linhasAnteriores: 6,
      movimentosDoBanco: 4,
      diasDepoisDoInicio: 45,
      maxPool: 22,
      maxPassos: 60_000,
    });
  });

  it('R10: só atua quando a diferença do mapa é a de abertura, e não é 0', () => {
    const cheque = el(dia(1, 20), -500);
    const { mapa, dados } = cenario(soLinhas(cheque), -500);
    expect(diferencaDeAbertura(mapa, dados)).toBe(-500);
    expect(explicarDiferencaDeAbertura(mapa, { ...dados, saldoContabAbertura: cents(-499) })).toBe(
      undefined,
    );
    const semDiferenca = cenario(soLinhas(cheque), 0);
    expect(explicarDiferencaDeAbertura(semDiferenca.mapa, semDiferenca.dados)).toBe(undefined);
  });

  it('R10: a diferença de abertura desconta os pendentes anteriores já regularizados', () => {
    const cheque = el(dia(1, 20), -500);
    const desconto = el(dia(2, 3), -500);
    const { mapa, dados } = cenario(
      {
        movimentos: [desconto],
        linhas: [cheque],
        aceites: [{ movimentos: [desconto], linhas: [cheque] }],
      },
      -500,
    );
    expect(mapa.pendentes.anteriores).toHaveLength(1);
    expect(diferencaDeAbertura(mapa, dados)).toBe(0);
    expect(explicarDiferencaDeAbertura(mapa, dados)).toBe(undefined);
  });

  it('R10 (a): uma linha anterior sem par com o valor exato passa a pendente provável (R2)', () => {
    const cheque = el(dia(1, 20), -500);
    const { mapa, dados } = cenario(soLinhas(el(dia(1, 25), -200), cheque), -500);
    const r = explicarDiferencaDeAbertura(mapa, dados);
    expect(r?.procura).toBe('contabilidade');
    expect(r?.difInicio).toBe(-500);
    expect(r?.itens).toStrictEqual([
      {
        linha: cheque,
        nota: {
          tipo: 'provavel-pendente-anterior',
          texto: 'provável pendente de período anterior (ainda não movimentado no banco)',
        },
        provavel: true,
      },
    ]);
    expect(r?.mapa.pendentes.contabilidade.map((p) => p.linha)).toStrictEqual([cheque]);
    expect(r?.mapa).toMatchObject({ pendContabC: 500, diferenca: 0, reconciliado: true });
  });

  it('R10 (a): um subconjunto de até 6 linhas; com 7, não chega', () => {
    const seis = [1, 2, 3, 4, 5, 6].map((d) => el(dia(1, d), -100 * d));
    const total = -2_100;
    const comSeis = cenario(soLinhas(...seis), total);
    const r = explicarDiferencaDeAbertura(comSeis.mapa, comSeis.dados);
    expect(r?.procura).toBe('contabilidade');
    expect(r?.itens).toHaveLength(6);
    expect(r?.mapa.diferenca).toBe(0);
    const sete = [1, 2, 3, 4, 5, 6, 7].map((d) => el(dia(1, d), -1));
    const comSete = cenario(soLinhas(...sete), -7);
    expect(explicarDiferencaDeAbertura(comSete.mapa, comSete.dados)).toBe(undefined);
  });

  it('R10 (a): encontra a soma com sinais misturados, que a app perdia (🐞)', () => {
    // Pela ordem da procura (a mais recente primeiro), −300 passa do alvo −100, e a app cortava aí.
    const { mapa, dados } = cenario(soLinhas(el(dia(1, 10), 200), el(dia(1, 25), -300)), -100);
    const r = explicarDiferencaDeAbertura(mapa, dados);
    expect(r?.procura).toBe('contabilidade');
    expect(r?.mapa.pendentes.contabilidade.map((p) => p.linha.valor)).toStrictEqual([200, -300]);
    expect(r?.mapa.diferenca).toBe(0);
  });

  it('R10 (a): as linhas anteriores já emparelhadas não entram na procura', () => {
    const cheque = el(dia(1, 20), -500);
    const movimento = el(dia(1, 21), -500);
    const { mapa, dados } = cenario(
      {
        movimentos: [movimento],
        linhas: [cheque],
        aceites: [{ movimentos: [movimento], linhas: [cheque] }],
      },
      -500,
    );
    expect(explicarDiferencaDeAbertura(mapa, dados)).toBe(undefined);
  });

  it('R10 (b): um movimento sem par nos 45 dias depois do início passa aos anteriores, provável', () => {
    const desconto = el(dia(2, 10), -500);
    const { mapa, dados } = cenario(soMovimentos(desconto), -500, { banco: -500 });
    const r = explicarDiferencaDeAbertura(mapa, dados);
    expect(r?.procura).toBe('banco');
    expect(r?.itens).toStrictEqual([
      {
        movimento: desconto,
        nota: {
          tipo: 'provavel-regularizacao-anterior',
          data: dia(2, 1),
          texto:
            'provável regularização de um pendente anterior a 01/02/2031 (já estava no saldo contabilístico de abertura)',
        },
        provavel: true,
      },
    ]);
    expect(r?.mapa.pendentes.banco).toStrictEqual([]);
    expect(r?.mapa.pendentes.anteriores).toStrictEqual(r?.itens);
    expect(r?.mapa.diferenca).toBe(0);
  });

  it('R10 (b): a 45 dias do início entra; a 46, não', () => {
    const referencia = dia(3, 31);
    const aos45 = cenario(soMovimentos(el(dia(3, 18), -500)), -500, { referencia });
    expect(explicarDiferencaDeAbertura(aos45.mapa, aos45.dados)?.procura).toBe('banco');
    const aos46 = cenario(soMovimentos(el(dia(3, 19), -500)), -500, { referencia });
    expect(explicarDiferencaDeAbertura(aos46.mapa, aos46.dados)).toBe(undefined);
  });

  it('R10 (b): a janela de 45 dias atravessa o fim do ano', () => {
    const opcoes = { inicio: dia(12, 1, 2030), referencia: dia(1, 31) };
    const aos45 = cenario(soMovimentos(el(dia(1, 15), -500)), -500, opcoes);
    expect(explicarDiferencaDeAbertura(aos45.mapa, aos45.dados)?.procura).toBe('banco');
    const aos46 = cenario(soMovimentos(el(dia(1, 16), -500)), -500, opcoes);
    expect(explicarDiferencaDeAbertura(aos46.mapa, aos46.dados)).toBe(undefined);
  });

  it('R10 (b): no fim do ano 9999, a janela não passa do último dia que existe', () => {
    const opcoes = { inicio: dia(12, 1, 9999), referencia: dia(12, 31, 9999) };
    const { mapa, dados } = cenario(soMovimentos(el(dia(12, 10, 9999), -500)), -500, opcoes);
    expect(explicarDiferencaDeAbertura(mapa, dados)?.procura).toBe('banco');
  });

  it('recusa saldos de abertura que não são cêntimos inteiros seguros', () => {
    const { mapa, dados } = cenario(soLinhas(el(dia(1, 20), -500)), -500);
    for (const errado of [Number.NaN, Infinity, 0.5]) {
      expect(() =>
        explicarDiferencaDeAbertura(mapa, { ...dados, saldoBancoAbertura: errado as Cents }),
      ).toThrow(RangeError);
    }
  });

  it('R10 (b): um subconjunto de até 4 movimentos; com 5, não chega; os que têm nota não entram', () => {
    const quatro = [1, 2, 3, 4].map((d) => el(dia(2, d), -100 * d));
    const comQuatro = cenario(soMovimentos(...quatro), -1_000);
    const r = explicarDiferencaDeAbertura(comQuatro.mapa, comQuatro.dados);
    expect(r?.itens).toHaveLength(4);
    expect(r?.mapa.diferenca).toBe(0);
    const cinco = [1, 2, 3, 4, 5].map((d) => el(dia(2, d), -1));
    const comCinco = cenario(soMovimentos(...cinco), -5);
    expect(explicarDiferencaDeAbertura(comCinco.mapa, comCinco.dados)).toBe(undefined);
    const comNota = el(dia(2, 27), -500);
    const lancada = el(dia(3, 2), -500);
    const anotado = cenario(
      {
        movimentos: [comNota],
        linhas: [lancada],
        aceites: [{ movimentos: [comNota], linhas: [lancada] }],
      },
      -500,
    );
    expect(explicarDiferencaDeAbertura(anotado.mapa, anotado.dados)).toBe(undefined);
  });

  it('R10: invariante: depois de aplicar a explicação, a diferença do mapa é 0 (R2: tudo provável)', () => {
    const valor = fc.integer({ min: -100_000, max: 100_000 }).filter((v) => v !== 0);
    fc.assert(
      fc.property(
        fc.array(valor, { minLength: 1, maxLength: 10 }),
        fc.integer({ min: 1, max: 6 }),
        fc.boolean(),
        (valores, quantos, doBanco) => {
          const diferenca = somar(valores.slice(0, quantos).map(cents));
          fc.pre(diferenca !== 0);
          const elementos = valores.map((v, i) => el(dia(doBanco ? 2 : 1, i + 1), v));
          const { mapa, dados } = doBanco
            ? cenario(soMovimentos(...elementos), diferenca, { banco: 0 })
            : cenario(soLinhas(...elementos), diferenca);
          fc.pre(!doBanco || quantos <= LIMITES_DIFERENCA_DE_ABERTURA.movimentosDoBanco);
          const r = explicarDiferencaDeAbertura(mapa, dados);
          expect(r).toBeDefined();
          expect(r?.mapa.diferenca).toBe(0);
          expect(r?.itens.every((item) => item.provavel)).toBe(true);
        },
      ),
    );
  });
});
