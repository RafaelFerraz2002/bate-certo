import { cents, somar } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { criarAleatorio } from './aleatorio.ts';
import { compararDatas, data, diasEntre, somarDias } from './datas.ts';
import { gerarExtrato, gerarExtratosSeguidos, type ExtratoFicticio } from './extratos.ts';
import { gerarGabinetes } from './gabinetes.ts';

const semente = fc.integer();

function contaDe(s: number) {
  const conta = gerarGabinetes(criarAleatorio(s))[0]?.empresas[0]?.contas[0];
  if (conta === undefined) throw new Error('Sem conta.');
  return conta;
}

function extrato(s: number, opcoes = {}): ExtratoFicticio {
  return gerarExtrato(criarAleatorio(s), contaDe(s), opcoes);
}

function seguidos(s: number, opcoes: object) {
  return gerarExtratosSeguidos(criarAleatorio(s), contaDe(s), { quantidade: 4, ...opcoes });
}

function somaMovimentos(e: ExtratoFicticio) {
  return somar(e.movimentos.map((m) => m.valor));
}

describe('gerarExtrato', () => {
  it('o saldo final é o saldo inicial mais a soma dos movimentos, e cada saldo é corrente', () => {
    fc.assert(
      fc.property(semente, fc.integer({ min: 0, max: 40 }), (s, n) => {
        const e = extrato(s, { movimentos: n });
        expect(e.movimentos).toHaveLength(n);
        expect(e.saldoFinal).toBe(somar([e.saldoInicial, somaMovimentos(e)]));
        let saldo = e.saldoInicial;
        for (const m of e.movimentos) {
          saldo = somar([saldo, m.valor]);
          expect(m.saldo).toBe(saldo);
        }
      }),
    );
  });

  it('R5: o valor é positivo se entra e negativo se sai, nunca zero, e o tipo concorda', () => {
    fc.assert(
      fc.property(semente, (s) => {
        for (const m of extrato(s, { movimentos: 30 }).movimentos) {
          expect(m.valor).not.toBe(0);
          const entra = m.tipo === 'transferencia-recebida' || m.tipo === 'deposito';
          expect(m.valor > 0).toBe(entra);
        }
      }),
    );
  });

  it('por omissão cobre um mês de calendário inteiro de 2026', () => {
    fc.assert(
      fc.property(semente, (s) => {
        const e = extrato(s);
        expect(e.inicio.ano).toBe(2026);
        expect(e.inicio.dia).toBe(1);
        expect(e.fim.mes).toBe(e.inicio.mes);
        expect(somarDias(e.fim, 1).dia).toBe(1);
        expect(e.movimentos.length).toBeGreaterThanOrEqual(8);
        expect(e.movimentos.length).toBeLessThanOrEqual(25);
      }),
    );
  });

  it('com início e sem fim, vai até ao fim desse mês', () => {
    const e = extrato(1, { inicio: data(2026, 2, 10) });
    expect(e.fim).toEqual(data(2026, 2, 28));
    expect(e.inicio).toEqual(data(2026, 2, 10));
  });

  it('os movimentos estão ordenados e dentro do período; a data-valor é igual ou poucos dias depois', () => {
    fc.assert(
      fc.property(semente, (s) => {
        const e = extrato(s, { movimentos: 30 });
        let anterior = e.inicio;
        for (const m of e.movimentos) {
          expect(compararDatas(m.dataLancamento, anterior)).toBeGreaterThanOrEqual(0);
          expect(compararDatas(m.dataLancamento, e.inicio)).toBeGreaterThanOrEqual(0);
          expect(compararDatas(m.dataLancamento, e.fim)).toBeLessThanOrEqual(0);
          const atraso = diasEntre(m.dataLancamento, m.dataValor);
          expect(atraso).toBeGreaterThanOrEqual(0);
          expect(atraso).toBeLessThanOrEqual(4);
          anterior = m.dataLancamento;
        }
      }),
    );
  });

  it('o imposto do selo vem logo a seguir à comissão, no mesmo dia, e vale 4 % dela', () => {
    let vistas = 0;
    fc.assert(
      fc.property(semente, (s) => {
        const { movimentos } = extrato(s, { movimentos: 40 });
        movimentos.forEach((m, i) => {
          if (m.tipo === 'comissao') {
            vistas++;
            const selo = movimentos[i + 1];
            expect(selo?.tipo).toBe('imposto-selo');
            expect(selo?.dataLancamento).toEqual(m.dataLancamento);
            expect(selo?.descritivo).toBe('IMPOSTO SELO S/ COMISSAO');
            const esperado = Math.floor((Math.abs(m.valor) * 4 + 50) / 100);
            expect(selo?.valor).toBe(cents(-esperado));
          }
        });
      }),
    );
    expect(vistas).toBeGreaterThan(0);
  });

  it('os descritivos são em maiúsculas, sem acentos, e não vazios', () => {
    fc.assert(
      fc.property(semente, (s) => {
        for (const m of extrato(s, { movimentos: 30 }).movimentos) {
          expect(m.descritivo).toMatch(/^[A-Z0-9 +/.,-]+$/);
        }
      }),
    );
  });

  it('valoresRepetidos: pelo menos n movimentos com o mesmo valor e sentido', () => {
    fc.assert(
      fc.property(semente, fc.integer({ min: 2, max: 6 }), (s, n) => {
        const { movimentos } = extrato(s, { valoresRepetidos: n });
        const contagem = new Map<number, number>();
        for (const m of movimentos) contagem.set(m.valor, (contagem.get(m.valor) ?? 0) + 1);
        expect(Math.max(...contagem.values())).toBeGreaterThanOrEqual(n);
        expect(movimentos.length).toBeGreaterThanOrEqual(n);
      }),
    );
  });

  it('atravessa o ano quando o período o pede, e respeita o saldo inicial', () => {
    const e = extrato(3, {
      inicio: data(2026, 12, 20),
      fim: data(2027, 1, 10),
      saldoInicial: cents(123456),
    });
    expect(e.saldoInicial).toBe(123456);
    expect(e.movimentos.some((m) => m.dataLancamento.ano === 2027)).toBe(true);
    expect(e.movimentos.some((m) => m.dataLancamento.ano === 2026)).toBe(true);
    expect(e.saldoFinal).toBe(somar([e.saldoInicial, somaMovimentos(e)]));
  });

  it('recusa um fim antes do início e um número de movimentos negativo', () => {
    expect(() => extrato(1, { inicio: data(2026, 5, 10), fim: data(2026, 5, 9) })).toThrow(
      RangeError,
    );
    expect(() => extrato(1, { movimentos: -1 })).toThrow(/movimentos/);
    expect(() => extrato(1, { movimentos: 1.5 })).toThrow(RangeError);
  });

  it('é determinista e muda com a semente; fica congelado', () => {
    expect(extrato(7)).toEqual(extrato(7));
    expect(extrato(7)).not.toEqual(extrato(8));
    const e = extrato(7);
    expect(Object.isFrozen(e)).toBe(true);
    expect(Object.isFrozen(e.movimentos)).toBe(true);
    expect(Object.isFrozen(e.movimentos[0])).toBe(true);
  });
});

describe('gerarExtratosSeguidos', () => {
  it('cada extrato começa no dia a seguir ao anterior e com o saldo final dele', () => {
    fc.assert(
      fc.property(semente, (s) => {
        const lista = seguidos(s, {});
        expect(lista).toHaveLength(4);
        lista.forEach((e, i) => {
          expect(e.saldoFinal).toBe(somar([e.saldoInicial, somaMovimentos(e)]));
          const anterior = lista[i - 1];
          if (anterior !== undefined) {
            expect(e.inicio).toEqual(somarDias(anterior.fim, 1));
            expect(e.saldoInicial).toBe(anterior.saldoFinal);
          }
        });
      }),
    );
  });

  it('por omissão cada extrato é um mês de calendário, mesmo a atravessar o ano', () => {
    const lista = seguidos(2, { inicio: data(2026, 11, 1), quantidade: 3 });
    expect(lista.map((e) => [e.inicio.mes, e.fim.dia])).toEqual([
      [11, 30],
      [12, 31],
      [1, 31],
    ]);
    expect(lista[2]?.inicio.ano).toBe(2027);
  });

  it('diasPorExtrato fixa a duração de cada extrato', () => {
    const lista = seguidos(2, { diasPorExtrato: 10, inicio: data(2026, 3, 1) });
    for (const e of lista) expect(diasEntre(e.inicio, e.fim)).toBe(9);
  });

  it('falta: o extrato seguinte começa depois do buraco e o saldo não bate', () => {
    fc.assert(
      fc.property(semente, (s) => {
        const lista = seguidos(s, { falta: { depoisDe: 1, dias: 5 } });
        lista.forEach((e, i) => {
          expect(e.saldoFinal).toBe(somar([e.saldoInicial, somaMovimentos(e)]));
          const anterior = lista[i - 1];
          if (anterior === undefined) return;
          if (i === 2) {
            expect(e.inicio).toEqual(somarDias(anterior.fim, 6));
          } else {
            expect(e.inicio).toEqual(somarDias(anterior.fim, 1));
            expect(e.saldoInicial).toBe(anterior.saldoFinal);
          }
        });
      }),
    );
  });

  it('falta: a diferença entre os saldos é a soma dos movimentos dos dias em falta', () => {
    const lista = seguidos(5, { falta: { depoisDe: 0, dias: 4 }, quantidade: 2 });
    const [a, b] = lista;
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    if (a === undefined || b === undefined) return;
    expect(a.saldoFinal === b.saldoInicial).toBe(false);
    const todos = [...a.movimentos, ...b.movimentos];
    for (const m of todos) {
      const emFalta =
        compararDatas(m.dataLancamento, somarDias(a.fim, 1)) >= 0 &&
        compararDatas(m.dataLancamento, somarDias(a.fim, 4)) <= 0;
      expect(emFalta).toBe(false);
    }
  });

  it('sobreposição: repete exatamente os movimentos dos últimos dias e recua o saldo inicial', () => {
    fc.assert(
      fc.property(semente, (s) => {
        const lista = seguidos(s, { sobreposicao: { depoisDe: 0, dias: 5 }, movimentos: 25 });
        const [a, b] = lista;
        if (a === undefined || b === undefined) throw new Error('Faltam extratos.');
        const desde = somarDias(a.fim, -4);
        expect(b.inicio).toEqual(desde);
        const repetidos = a.movimentos.filter((m) => compararDatas(m.dataLancamento, desde) >= 0);
        expect(b.movimentos.slice(0, repetidos.length)).toEqual(repetidos);
        expect(b.saldoInicial).toBe(
          somar([a.saldoFinal, ...repetidos.map((m) => cents(0 - m.valor))]),
        );
        expect(b.saldoFinal).toBe(somar([b.saldoInicial, somaMovimentos(b)]));
        const nova = b.movimentos.slice(repetidos.length);
        for (const m of nova) {
          expect(compararDatas(m.dataLancamento, a.fim)).toBeGreaterThan(0);
        }
        expect(lista[2]?.inicio).toEqual(somarDias(b.fim, 1));
        expect(lista[2]?.saldoInicial).toBe(b.saldoFinal);
      }),
    );
  });

  it('sobreposição maior que o extrato anterior recua, no máximo, ao início dele', () => {
    const lista = seguidos(4, { sobreposicao: { depoisDe: 0, dias: 90 }, quantidade: 2 });
    const [a, b] = lista;
    expect(b?.inicio).toEqual(a?.inicio);
    expect(b?.saldoInicial).toBe(a?.saldoInicial);
  });

  it('valoresRepetidos aplica-se a cada extrato', () => {
    const lista = seguidos(6, { valoresRepetidos: 3 });
    for (const e of lista) {
      const contagem = new Map<number, number>();
      for (const m of e.movimentos) contagem.set(m.valor, (contagem.get(m.valor) ?? 0) + 1);
      expect(Math.max(...contagem.values())).toBeGreaterThanOrEqual(3);
    }
  });

  it('recusa quantidade inválida, falta ou sobreposição inválidas; é determinista e congelado', () => {
    expect(() => seguidos(1, { quantidade: 0 })).toThrow(RangeError);
    expect(() => seguidos(1, { falta: { depoisDe: 0, dias: 0 } })).toThrow(RangeError);
    expect(() => seguidos(1, { sobreposicao: { depoisDe: 0, dias: 0 } })).toThrow(RangeError);
    expect(() => seguidos(1, { diasPorExtrato: 0 })).toThrow(RangeError);
    expect(seguidos(9, { falta: { depoisDe: 0, dias: 3 } })).toEqual(
      seguidos(9, { falta: { depoisDe: 0, dias: 3 } }),
    );
    expect(seguidos(9, {})).not.toEqual(seguidos(10, {}));
    expect(Object.isFrozen(seguidos(9, {}))).toBe(true);
  });
});

describe('opções inválidas e casos de limite (review do #123)', () => {
  it.each([-1, 1.5, Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY])(
    'recusa valoresRepetidos = %s',
    (valoresRepetidos) => {
      expect(() => extrato(1, { valoresRepetidos })).toThrow(RangeError);
      expect(() => seguidos(1, { valoresRepetidos, quantidade: 2 })).toThrow(RangeError);
    },
  );

  it('aguenta muitos valores repetidos (sem um argumento por grupo)', () => {
    const e = extrato(1, { valoresRepetidos: 200_000, movimentos: 0 });
    expect(e.movimentos).toHaveLength(200_000);
    expect(e.saldoFinal).toBe(somar([e.saldoInicial, somaMovimentos(e)]));
  });

  it.each([-1, 1, 0.5])('recusa um depoisDe sem extrato seguinte: %s', (depoisDe) => {
    expect(() => seguidos(1, { quantidade: 2, falta: { depoisDe, dias: 2 } })).toThrow(RangeError);
    expect(() => seguidos(1, { quantidade: 2, sobreposicao: { depoisDe, dias: 2 } })).toThrow(
      RangeError,
    );
  });

  it('aceita o depoisDe 0 numa sequência de dois extratos', () => {
    expect(seguidos(1, { quantidade: 2, falta: { depoisDe: 0, dias: 2 } })).toHaveLength(2);
  });

  it('recusa falta e sobreposição na mesma passagem, mas aceita-as em passagens diferentes', () => {
    const mesma = { depoisDe: 0, dias: 2 };
    expect(() => seguidos(1, { quantidade: 2, falta: mesma, sobreposicao: mesma })).toThrow(
      RangeError,
    );
    const lista = seguidos(1, {
      quantidade: 3,
      diasPorExtrato: 10,
      falta: { depoisDe: 0, dias: 2 },
      sobreposicao: { depoisDe: 1, dias: 2 },
    });
    expect(lista).toHaveLength(3);
  });

  it('falta: o extrato seguinte traz os movimentos em falta, e são eles que explicam o salto do saldo', () => {
    fc.assert(
      fc.property(semente, fc.integer({ min: 1, max: 20 }), (s, dias) => {
        const lista = seguidos(s, { quantidade: 3, falta: { depoisDe: 0, dias } });
        const [a, b, c] = lista;
        if (a === undefined || b === undefined || c === undefined)
          throw new Error('Faltam extratos.');
        expect(a.movimentosEmFalta).toBeUndefined();
        expect(c.movimentosEmFalta).toBeUndefined();
        const emFalta = b.movimentosEmFalta ?? [];
        expect(emFalta.length).toBeGreaterThan(0);
        const soma = somar(emFalta.map((m) => m.valor));
        expect(b.saldoInicial).toBe(somar([a.saldoFinal, soma]));
        expect(emFalta.at(-1)?.saldo).toBe(b.saldoInicial);
        for (const m of emFalta) {
          expect(compararDatas(m.dataLancamento, a.fim)).toBeGreaterThan(0);
          expect(compararDatas(m.dataLancamento, b.inicio)).toBeLessThan(0);
        }
      }),
    );
  });
});
