import {
  criarGerador,
  SEMENTE_DOS_TESTES,
  type DataFicticia,
  type ExtratoFicticio,
  type MovimentoFicticio,
  type OpcoesExtratosSeguidos,
} from '@bate-certo/dados-ficticios';
import { cents, formatar, somar, type Cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { compararDatas, criarDataCivil, type DataCivil } from '../comum/index.ts';
import type { Movimento } from './extrato-lido.ts';
import {
  INTERVALO_MAXIMO_ENTRE_EXTRATOS,
  juntarExtratos,
  sequenciaContinua,
  type AvisoContinuidade,
  type ExtratoDaConta,
} from './juntar-extratos.ts';

// Os extratos vêm do gerador de dados fictícios (#63) ou são inventados aqui, com valores pequenos.

// --- Helper de teste: os objetos do gerador passam para os tipos do domínio (o gerador não importa
// o domínio, #63).

const dataCivil = ({ ano, mes, dia }: DataFicticia): DataCivil => criarDataCivil(ano, mes, dia);

const movimentoDoGerador = (m: MovimentoFicticio): Movimento => ({
  data: dataCivil(m.dataLancamento),
  dataValor: dataCivil(m.dataValor),
  valor: m.valor,
  descritivo: m.descritivo,
});

function doGerador(extrato: ExtratoFicticio, nome: string): ExtratoDaConta {
  return {
    nome,
    periodo: { inicio: dataCivil(extrato.inicio), fim: dataCivil(extrato.fim) },
    saldoInicial: extrato.saldoInicial,
    saldoFinal: extrato.saldoFinal,
    movimentos: extrato.movimentos.map(movimentoDoGerador),
  };
}

function seguidos(semente: number, opcoes: Partial<OpcoesExtratosSeguidos> = {}) {
  const gerador = criarGerador(semente);
  const conta = gerador.gabinetes()[0]?.empresas[0]?.contas[0];
  if (conta === undefined) throw new Error('O gerador não deu nenhuma conta.');
  const ficticios = gerador.extratosSeguidos(conta, { quantidade: 4, ...opcoes });
  return {
    ficticios,
    extratos: ficticios.map((extrato, i) => doGerador(extrato, `extrato-${i + 1}.pdf`)),
  };
}

/** Os movimentos do `anterior` nos dias que o `seguinte` repete (numa sobreposição do gerador). */
const movimentosNosDiasEmComum = (anterior: ExtratoFicticio, seguinte: ExtratoFicticio) =>
  anterior.movimentos.filter((m) => compararDatas(m.dataLancamento, seguinte.inicio) >= 0);

// --- Extratos inventados à mão, para os casos com datas e saldos certos.

const dia = (mes: number, d: number): DataCivil => criarDataCivil(2031, mes, d);

function extrato(
  nome: string,
  inicio: DataCivil,
  fim: DataCivil,
  saldoInicial: number,
  valores: readonly number[] = [],
): ExtratoDaConta {
  const movimentos = valores.map((valor) => ({
    data: inicio,
    dataValor: inicio,
    valor: cents(valor),
    descritivo: 'MOVIMENTO FICTICIO',
  }));
  return {
    nome,
    periodo: { inicio, fim },
    saldoInicial: cents(saldoInicial),
    saldoFinal: somar([cents(saldoInicial), ...movimentos.map((m) => m.valor)]),
    movimentos,
  };
}

/** O mesmo extrato, sem o período (um extrato de que não se leu o período). */
function semPeriodo({
  nome,
  saldoInicial,
  saldoFinal,
  movimentos,
}: ExtratoDaConta): ExtratoDaConta {
  return { nome, saldoInicial, saldoFinal, movimentos };
}

const tipos = (avisos: readonly AvisoContinuidade[]) => avisos.map((aviso) => aviso.tipo);

const ultimoSaldo = (juntos: ReturnType<typeof juntarExtratos>): Cents | undefined =>
  juntos.movimentos.at(-1)?.saldo;

describe('juntarExtratos', () => {
  it('R4: extratos contínuos dão os movimentos pela ordem dos extratos, com o saldo corrente, sem avisos', () => {
    const { ficticios, extratos } = seguidos(SEMENTE_DOS_TESTES, { quantidade: 3 });
    const juntos = juntarExtratos([...extratos].reverse());

    expect(juntos.avisos).toEqual([]);
    expect(juntos.extratos.map((e) => e.nome)).toEqual(extratos.map((e) => e.nome));
    const doGeradorPorOrdem = ficticios.flatMap((e) => e.movimentos);
    expect(juntos.movimentos.map((m) => m.saldo)).toEqual(doGeradorPorOrdem.map((m) => m.saldo));
    expect(juntos.movimentos.map((m) => m.movimento.valor)).toEqual(
      doGeradorPorOrdem.map((m) => m.valor),
    );
    expect(ultimoSaldo(juntos)).toBe(ficticios.at(-1)?.saldoFinal);
  });

  it('cada movimento diz de que extrato vem e em que posição', () => {
    const a = extrato('a.pdf', dia(1, 1), dia(1, 31), 1000, [10, -20]);
    const b = extrato('b.pdf', dia(2, 1), dia(2, 28), 990, [5]);
    const juntos = juntarExtratos([b, a]);

    expect(juntos.movimentos.map((m) => [m.extrato, m.posicao])).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
    ]);
    expect(juntos.movimentos[2]?.movimento).toBe(b.movimentos[0]);
  });

  it('o saldo corrente recomeça em cada extrato no seu saldo inicial (C = +, D = −)', () => {
    const a = extrato('a.pdf', dia(1, 1), dia(1, 31), 1000, [250, -100]);
    const b = extrato('b.pdf', dia(2, 1), dia(2, 28), 5000, [-1]);
    const juntos = juntarExtratos([a, b]);

    expect(juntos.movimentos.map((m) => m.saldo)).toEqual([1250, 1150, 4999]);
  });

  it('R4: buraco de dias entre dois extratos dá o aviso de falta, com os dias que faltam', () => {
    const { ficticios, extratos } = seguidos(SEMENTE_DOS_TESTES, {
      quantidade: 3,
      falta: { depoisDe: 0, dias: 5 },
    });
    const juntos = juntarExtratos(extratos);

    expect(juntos.avisos).toHaveLength(1);
    const [aviso] = juntos.avisos;
    expect(aviso?.tipo).toBe('falta');
    if (aviso?.tipo !== 'falta') return;
    expect([aviso.anterior, aviso.seguinte]).toEqual([0, 1]);
    // Os dias em falta são os dos movimentos que nenhum extrato mostra.
    for (const m of ficticios[1]?.movimentosEmFalta ?? []) {
      const data = dataCivil(m.dataLancamento);
      expect(compararDatas(data, aviso.de)).toBeGreaterThanOrEqual(0);
      expect(compararDatas(data, aviso.ate)).toBeLessThanOrEqual(0);
    }
  });

  it('R4: o aviso de falta diz de que dia a que dia, e entre que extratos', () => {
    const a = extrato('jan.pdf', dia(1, 1), dia(1, 31), 1000);
    const b = extrato('mar.pdf', dia(3, 1), dia(3, 31), 1000);
    const [aviso] = juntarExtratos([a, b]).avisos;

    expect(aviso).toMatchObject({ tipo: 'falta', de: dia(2, 1), ate: dia(2, 28) });
    expect(aviso?.texto).toBe(
      'Falta o extrato de 01/02/2031 a 28/02/2031 (entre jan.pdf e mar.pdf).',
    );
  });

  it('com um buraco, só se avisa da falta, mesmo que o saldo não continue (como a app)', () => {
    const a = extrato('jan.pdf', dia(1, 1), dia(1, 31), 1000);
    const b = extrato('mar.pdf', dia(3, 1), dia(3, 31), 7000);

    expect(tipos(juntarExtratos([a, b]).avisos)).toEqual(['falta']);
  });

  it('um dia de intervalo entre o fim de um e o início do seguinte não é falta', () => {
    expect(INTERVALO_MAXIMO_ENTRE_EXTRATOS).toBe(1);
    const a = extrato('a.pdf', dia(1, 1), dia(1, 31), 1000);
    const b = extrato('b.pdf', dia(2, 1), dia(2, 28), 1000);
    const c = extrato('c.pdf', dia(3, 2), dia(3, 31), 1000);

    expect(juntarExtratos([a, b]).avisos).toEqual([]);
    expect(tipos(juntarExtratos([b, c]).avisos)).toEqual(['falta']);
  });

  it('R4: o mesmo período repetido dá só o aviso de extrato repetido', () => {
    const { ficticios } = seguidos(SEMENTE_DOS_TESTES, { quantidade: 1 });
    const [ficticio] = ficticios;
    if (ficticio === undefined) throw new Error('Sem extrato.');
    const juntos = juntarExtratos([doGerador(ficticio, 'a.pdf'), doGerador(ficticio, 'b.pdf')]);

    expect(tipos(juntos.avisos)).toEqual(['repetido']);
  });

  it('o aviso de extrato repetido diz o período e os dois extratos', () => {
    const a = extrato('a.pdf', dia(1, 1), dia(1, 31), 1000, [5]);
    const b = extrato('b.pdf', dia(1, 1), dia(1, 31), 1000, [5]);

    expect(juntarExtratos([a, b]).avisos[0]?.texto).toBe(
      'a.pdf e b.pdf: o mesmo período (01/01/2031 a 31/01/2031). Extrato repetido?',
    );
  });

  it('R4: uma sobreposição parcial dá o aviso para confirmar que não há movimentos repetidos', () => {
    const a = extrato('a.pdf', dia(1, 1), dia(1, 31), 1000, [100]);
    const b = extrato('b.pdf', dia(1, 25), dia(2, 28), 1100, [5]);
    const juntos = juntarExtratos([a, b]);

    expect(tipos(juntos.avisos)).toEqual(['sobreposicao']);
    expect(juntos.avisos[0]?.texto).toBe(
      'Os extratos a.pdf e b.pdf sobrepõem-se: confirme que não há movimentos repetidos.',
    );
    // Aqui só se avisa: os movimentos repetidos não se tiram (fica para a importação, R4).
    expect(juntos.movimentos).toHaveLength(2);
  });

  it('R4: numa sobreposição com movimentos nos dias repetidos, o saldo também não continua (como a app)', () => {
    const { ficticios, extratos } = seguidos(SEMENTE_DOS_TESTES, {
      quantidade: 2,
      movimentos: 25,
      sobreposicao: { depoisDe: 0, dias: 10 },
    });
    const [primeiro, segundo] = ficticios;
    if (primeiro === undefined || segundo === undefined) throw new Error('Sem extratos.');
    // O gerador repete exatamente os movimentos dos dias em comum.
    expect(somar(movimentosNosDiasEmComum(primeiro, segundo).map((m) => m.valor))).not.toBe(0);

    expect(tipos(juntarExtratos(extratos).avisos)).toEqual(['sobreposicao', 'saldo']);
  });

  it('R4: um extrato contido noutro dá o aviso de sobreposição', () => {
    const grande = extrato('trimestre.pdf', dia(1, 1), dia(3, 31), 1000);
    const contido = extrato('fevereiro.pdf', dia(2, 1), dia(2, 28), 1000);

    expect(tipos(juntarExtratos([contido, grande]).avisos)).toEqual(['sobreposicao']);
  });

  it('R4: um extrato contido noutro, com o mesmo início, também é sobreposição (e fica a ordem recebida)', () => {
    const grande = extrato('trimestre.pdf', dia(1, 1), dia(3, 31), 1000);
    const contido = extrato('janeiro.pdf', dia(1, 1), dia(1, 31), 1000);

    const juntos = juntarExtratos([contido, grande]);
    expect(juntos.extratos.map((e) => e.nome)).toEqual(['janeiro.pdf', 'trimestre.pdf']);
    expect(tipos(juntos.avisos)).toEqual(['sobreposicao']);
  });

  it('R4: saldo final de um extrato diferente do saldo inicial do seguinte dá um aviso com os dois saldos', () => {
    const a = extrato('jan.pdf', dia(1, 1), dia(1, 31), 1000, [234_567]);
    const b = extrato('fev.pdf', dia(2, 1), dia(2, 28), 1000);
    const [aviso] = juntarExtratos([a, b]).avisos;

    expect(aviso).toMatchObject({
      tipo: 'saldo',
      anterior: 0,
      seguinte: 1,
      saldoFinalAnterior: 235_567,
      saldoInicial: 1000,
    });
    expect(aviso?.texto).toBe(
      `O saldo inicial de fev.pdf (${formatar(cents(1000))}) não é igual ao saldo final de jan.pdf (${formatar(cents(235_567))}).`,
    );
  });

  it('o saldo final que conta é o do extrato, e não o calculado', () => {
    const a = { ...extrato('jan.pdf', dia(1, 1), dia(1, 31), 1000, [50]), saldoFinal: cents(999) };
    const b = extrato('fev.pdf', dia(2, 1), dia(2, 28), 999);

    expect(juntarExtratos([a, b]).avisos).toEqual([]);
  });

  it('os extratos sem período ficam de fora (como a app)', () => {
    const a = extrato('a.pdf', dia(1, 1), dia(1, 31), 1000, [1]);
    const extratoSemPeriodo = semPeriodo(extrato('x.pdf', dia(1, 1), dia(1, 1), 0, [7]));

    const juntos = juntarExtratos([extratoSemPeriodo, a]);
    expect(juntos.extratos.map((e) => e.nome)).toEqual(['a.pdf']);
    expect(juntos.movimentos).toHaveLength(1);
  });

  it('sem extratos, não há movimentos nem avisos', () => {
    expect(juntarExtratos([])).toEqual({ extratos: [], movimentos: [], avisos: [] });
  });

  it('o resultado fica congelado', () => {
    const juntos = juntarExtratos([extrato('a.pdf', dia(1, 1), dia(1, 31), 1000, [1])]);
    expect(Object.isFrozen(juntos)).toBe(true);
    expect(Object.isFrozen(juntos.extratos)).toBe(true);
    expect(Object.isFrozen(juntos.movimentos)).toBe(true);
    expect(Object.isFrozen(juntos.movimentos[0])).toBe(true);
    expect(Object.isFrozen(juntos.avisos)).toBe(true);
  });

  describe('R4: cadeia de saldos (fast-check, com o gerador)', () => {
    const semente = fc.integer();
    const quantidade = fc.integer({ min: 1, max: 6 });
    const valoresRepetidos = fc.integer({ min: 0, max: 3 });

    it('R4: sem falhas, o saldo final = saldo inicial + Σ movimentos, e os avisos estão vazios', () => {
      fc.assert(
        fc.property(semente, quantidade, valoresRepetidos, (s, n, repetidos) => {
          const { ficticios, extratos } = seguidos(s, {
            quantidade: n,
            valoresRepetidos: repetidos,
          });
          const juntos = juntarExtratos(extratos);
          const primeiro = ficticios[0];
          const ultimo = ficticios.at(-1);
          if (primeiro === undefined || ultimo === undefined) throw new Error('Sem extratos.');

          expect(juntos.avisos).toEqual([]);
          const todos = juntos.movimentos.map((m) => m.movimento.valor);
          expect(somar([primeiro.saldoInicial, ...todos])).toBe(ultimo.saldoFinal);
          expect(ultimoSaldo(juntos) ?? ultimo.saldoInicial).toBe(ultimo.saldoFinal);
          // Cada extrato fecha no seu saldo final.
          juntos.extratos.forEach((e, i) => {
            const doExtrato = juntos.movimentos.filter((m) => m.extrato === i);
            expect(doExtrato.at(-1)?.saldo ?? e.saldoInicial).toBe(e.saldoFinal);
          });
        }),
      );
    });

    it('R4: com uma falta, só há o aviso de falta, e os movimentos em falta explicam o salto do saldo', () => {
      fc.assert(
        fc.property(
          semente,
          fc.integer({ min: 2, max: 5 }),
          fc.integer({ min: 2, max: 40 }),
          fc.nat(),
          (s, n, dias, onde) => {
            const depoisDe = onde % (n - 1);
            const { ficticios, extratos } = seguidos(s, {
              quantidade: n,
              falta: { depoisDe, dias },
            });
            const juntos = juntarExtratos(extratos);

            expect(juntos.avisos).toMatchObject([
              { tipo: 'falta', anterior: depoisDe, seguinte: depoisDe + 1 },
            ]);
            const emFalta = ficticios[depoisDe + 1]?.movimentosEmFalta ?? [];
            const primeiro = ficticios[0];
            const ultimo = ficticios.at(-1);
            if (primeiro === undefined || ultimo === undefined) throw new Error('Sem extratos.');
            expect(
              somar([
                primeiro.saldoInicial,
                ...juntos.movimentos.map((m) => m.movimento.valor),
                ...emFalta.map((m) => m.valor),
              ]),
            ).toBe(ultimo.saldoFinal);
          },
        ),
      );
    });

    it('R4: com uma sobreposição, avisa-se dela, e do saldo só se os dias repetidos têm movimentos que não somam zero', () => {
      fc.assert(
        fc.property(
          semente,
          fc.integer({ min: 2, max: 5 }),
          fc.integer({ min: 1, max: 20 }),
          fc.nat(),
          (s, n, dias, onde) => {
            const depoisDe = onde % (n - 1);
            const { ficticios, extratos } = seguidos(s, {
              quantidade: n,
              sobreposicao: { depoisDe, dias },
            });
            const anterior = ficticios[depoisDe];
            const seguinte = ficticios[depoisDe + 1];
            if (anterior === undefined || seguinte === undefined) throw new Error('Sem extratos.');
            const repetidos = movimentosNosDiasEmComum(anterior, seguinte);
            const saldoMuda = somar(repetidos.map((m) => m.valor)) !== 0;

            expect(tipos(juntarExtratos(extratos).avisos)).toEqual(
              saldoMuda ? ['sobreposicao', 'saldo'] : ['sobreposicao'],
            );
          },
        ),
      );
    });
  });
});

describe('sequenciaContinua', () => {
  const nomes = (extratos: readonly ExtratoDaConta[]) => extratos.map((e) => e.nome);

  it('R4: sem faltas, usam-se todos os extratos e o início é o do primeiro', () => {
    const { extratos } = seguidos(SEMENTE_DOS_TESTES);
    const sequencia = sequenciaContinua(extratos);

    expect(nomes(sequencia.extratos)).toEqual(nomes(extratos));
    expect(sequencia.inicio).toEqual(extratos[0]?.periodo?.inicio);
    expect(sequencia.aviso).toBeUndefined();
  });

  it('R4: com a falta de um extrato a meio, a sequência começa depois da falta, com o aviso de corte', () => {
    const { extratos } = seguidos(SEMENTE_DOS_TESTES, { falta: { depoisDe: 1, dias: 10 } });
    const ultimo = extratos.at(-1)?.periodo?.fim;
    if (ultimo === undefined) throw new Error('Sem extratos.');
    const sequencia = sequenciaContinua(extratos, ultimo);

    expect(nomes(sequencia.extratos)).toEqual(['extrato-3.pdf', 'extrato-4.pdf']);
    const inicio = extratos[2]?.periodo?.inicio;
    expect(sequencia.inicio).toEqual(inicio);
    expect(sequencia.aviso).toMatchObject({ tipo: 'corte', inicio });
  });

  it('o aviso de corte diz em que dia começa a reconciliação', () => {
    const a = extrato('jan.pdf', dia(1, 1), dia(1, 31), 1000);
    const c = extrato('mar.pdf', dia(3, 1), dia(3, 31), 1000);

    expect(sequenciaContinua([a, c], dia(3, 31)).aviso?.texto).toBe(
      'Por haver extratos em falta, a reconciliação começa em 01/03/2031.',
    );
  });

  it('R4: os extratos posteriores à data de referência também entram, mesmo com faltas entre eles', () => {
    const a = extrato('jan.pdf', dia(1, 1), dia(1, 31), 1000);
    const b = extrato('fev.pdf', dia(2, 1), dia(2, 28), 1000);
    const d = extrato('abr.pdf', dia(4, 1), dia(4, 30), 1000);
    const f = extrato('jun.pdf', dia(6, 1), dia(6, 30), 1000);
    const sequencia = sequenciaContinua([f, d, b, a], dia(2, 15));

    expect(nomes(sequencia.extratos)).toEqual(['jan.pdf', 'fev.pdf', 'abr.pdf', 'jun.pdf']);
    expect(sequencia.inicio).toEqual(dia(1, 1));
    expect(sequencia.aviso).toBeUndefined();
  });

  it('R4: com uma falta antes da data e extratos depois dela, corta-se antes e ficam os de depois', () => {
    const { extratos } = seguidos(SEMENTE_DOS_TESTES, { falta: { depoisDe: 0, dias: 3 } });
    const data = extratos[1]?.periodo?.fim;
    if (data === undefined) throw new Error('Sem extratos.');
    const sequencia = sequenciaContinua(extratos, data);

    expect(nomes(sequencia.extratos)).toEqual(['extrato-2.pdf', 'extrato-3.pdf', 'extrato-4.pdf']);
    expect(sequencia.aviso?.tipo).toBe('corte');
  });

  it('uma sobreposição não corta a sequência (como a app)', () => {
    const { extratos } = seguidos(SEMENTE_DOS_TESTES, { sobreposicao: { depoisDe: 1, dias: 5 } });
    const sequencia = sequenciaContinua(extratos);

    expect(nomes(sequencia.extratos)).toEqual(nomes(extratos));
    expect(sequencia.aviso).toBeUndefined();
  });

  it('sem data de referência, usa o fim do extrato que começa por último', () => {
    const a = extrato('jan.pdf', dia(1, 1), dia(1, 31), 1000);
    const c = extrato('mar.pdf', dia(3, 1), dia(3, 31), 1000);

    const sequencia = sequenciaContinua([c, a]);
    expect(nomes(sequencia.extratos)).toEqual(['mar.pdf']);
    expect(sequencia.aviso?.inicio).toEqual(dia(3, 1));
  });

  it('se todos os extratos começam depois da data, entram todos e o início é o do primeiro', () => {
    const b = extrato('fev.pdf', dia(2, 1), dia(2, 28), 1000);
    const d = extrato('abr.pdf', dia(4, 1), dia(4, 30), 1000);
    const sequencia = sequenciaContinua([d, b], dia(1, 15));

    expect(nomes(sequencia.extratos)).toEqual(['fev.pdf', 'abr.pdf']);
    expect(sequencia.inicio).toEqual(dia(2, 1));
    expect(sequencia.aviso).toBeUndefined();
  });

  it('sem extratos com período, não há sequência nem início', () => {
    const extratoSemPeriodo = semPeriodo(extrato('x.pdf', dia(1, 1), dia(1, 1), 0));
    const sequencia = sequenciaContinua([extratoSemPeriodo]);

    expect(sequencia).toEqual({ extratos: [], inicio: undefined });
  });

  it('R4: os extratos da sequência, juntos, dão uma cadeia de saldos sem avisos (fast-check)', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer({ min: 3, max: 6 }), fc.nat(), (s, n, onde) => {
        const depoisDe = onde % (n - 1);
        const { extratos } = seguidos(s, { quantidade: n, falta: { depoisDe, dias: 7 } });
        const fim = extratos.at(-1)?.periodo?.fim;
        if (fim === undefined) throw new Error('Sem extratos.');
        const sequencia = sequenciaContinua(extratos, fim);

        expect(nomes(sequencia.extratos)).toEqual(nomes(extratos.slice(depoisDe + 1)));
        expect(juntarExtratos(sequencia.extratos).avisos).toEqual([]);
      }),
    );
  });
});
