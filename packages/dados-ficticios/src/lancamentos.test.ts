import { cents, somar, type Cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { criarAleatorio } from './aleatorio.ts';
import { compararDatas, data } from './datas.ts';
import type { ExtratoFicticio, MovimentoFicticio, TipoMovimento } from './extratos.ts';
import { gerarGabinetes, type ContaBancariaFicticia } from './gabinetes.ts';
import {
  espelharExtrato,
  gerarLancamentos,
  type DesvioAplicado,
  type DesvioEspelho,
  type LancamentoFicticio,
} from './lancamentos.ts';

const semente = fc.integer();

const TIPOS: readonly TipoMovimento[] = [
  'transferencia-recebida',
  'transferencia-emitida',
  'comissao',
  'imposto-selo',
  'debito-direto',
  'pagamento-servicos',
  'deposito',
  'levantamento',
];
const DESVIOS: readonly DesvioEspelho[] = [
  'outro-mes',
  'em-falta',
  'valor-diferente',
  'sinal-trocado',
];

const conta: ContaBancariaFicticia = gerarGabinetes(criarAleatorio(1))[0]!.empresas[0]!.contas[0]!;

interface ItemExtrato {
  readonly valor: number;
  readonly tipo: TipoMovimento;
  readonly mes: number;
  readonly dia: number;
}

/** Monta à mão um extrato de 2026 (o gerador de extratos é de outro ficheiro). */
function extratoAMao(itens: readonly ItemExtrato[]): ExtratoFicticio {
  let saldo = cents(0);
  const movimentos: MovimentoFicticio[] = itens.map((item) => {
    saldo = somar([saldo, cents(item.valor)]);
    const dataMovimento = data(2026, item.mes, item.dia);
    return {
      dataLancamento: dataMovimento,
      dataValor: dataMovimento,
      valor: cents(item.valor),
      descritivo: `Movimento ${item.tipo}`,
      tipo: item.tipo,
      saldo,
    };
  });
  return {
    conta,
    inicio: data(2026, 1, 1),
    fim: data(2026, 12, 31),
    saldoInicial: cents(0),
    saldoFinal: saldo,
    movimentos,
  };
}

const itemExtrato = fc.record({
  valor: fc.integer({ min: 1, max: 10_000_000 }).chain((v) => fc.constantFrom(v, -v)),
  tipo: fc.constantFrom(...TIPOS),
  mes: fc.integer({ min: 1, max: 12 }),
  dia: fc.integer({ min: 1, max: 31 }).map((d) => d),
});

/** Dias que existem em qualquer mês (o `dia` 29 a 31 é ajustado pelo helper). */
const extratoArbitrario = fc
  .array(itemExtrato, { minLength: 1, maxLength: 15 })
  .map((itens) => extratoAMao(itens.map((i) => ({ ...i, dia: Math.min(i.dia, 28) }))));

function liquidoNaConta(lancamento: LancamentoFicticio, contaContabilistica: string): Cents {
  return somar(
    lancamento.linhas
      .filter((l) => l.conta === contaContabilistica)
      .map((l) => (l.lado === 'D' ? l.valor : cents(0 - l.valor))),
  );
}

function equilibrado(lancamento: LancamentoFicticio): boolean {
  const total = (lado: 'D' | 'C'): Cents =>
    somar(lancamento.linhas.filter((l) => l.lado === lado).map((l) => l.valor));
  return total('D') === total('C');
}

describe('gerarLancamentos', () => {
  it('R9: todos os lançamentos gerados têm débito igual ao crédito', () => {
    fc.assert(
      fc.property(semente, (s) => {
        for (const lancamento of gerarLancamentos(criarAleatorio(s), { quantidade: 20 })) {
          expect(equilibrado(lancamento)).toBe(true);
        }
      }),
    );
  });

  it('cada lançamento tem 2 a 4 linhas, com valores positivos e contas de 3 a 6 dígitos', () => {
    fc.assert(
      fc.property(semente, (s) => {
        for (const lancamento of gerarLancamentos(criarAleatorio(s), { quantidade: 20 })) {
          expect(lancamento.linhas.length).toBeGreaterThanOrEqual(2);
          expect(lancamento.linhas.length).toBeLessThanOrEqual(4);
          expect(lancamento.linhas.some((l) => l.lado === 'D')).toBe(true);
          expect(lancamento.linhas.some((l) => l.lado === 'C')).toBe(true);
          for (const linha of lancamento.linhas) {
            expect(linha.valor).toBeGreaterThan(0);
            expect(linha.conta).toMatch(/^\d{3,6}$/);
          }
        }
      }),
    );
  });

  it('o diário e o número do documento têm a forma "BCO 2026/15" e o descritivo não é vazio', () => {
    for (const lancamento of gerarLancamentos(criarAleatorio(3), { quantidade: 30 })) {
      expect(lancamento.numeroDocumento).toMatch(/^[A-Z]{3} 2026\/\d+$/);
      expect(lancamento.numeroDocumento.startsWith(`${lancamento.diario} `)).toBe(true);
      expect(lancamento.descricao).not.toBe('');
    }
  });

  it('por omissão, dá entre 5 e 15 lançamentos dentro de um só mês de 2026', () => {
    fc.assert(
      fc.property(semente, (s) => {
        const lancamentos = gerarLancamentos(criarAleatorio(s));
        expect(lancamentos.length).toBeGreaterThanOrEqual(5);
        expect(lancamentos.length).toBeLessThanOrEqual(15);
        const meses = new Set(lancamentos.map((l) => `${l.data.ano}-${l.data.mes}`));
        expect(meses.size).toBe(1);
        expect(lancamentos[0]?.data.ano).toBe(2026);
      }),
    );
  });

  it('respeita o período e a quantidade pedidos, por ordem de data', () => {
    const inicio = data(2026, 5, 10);
    const fim = data(2026, 5, 20);
    const lancamentos = gerarLancamentos(criarAleatorio(4), { inicio, fim, quantidade: 40 });
    expect(lancamentos).toHaveLength(40);
    for (const [i, l] of lancamentos.entries()) {
      expect(compararDatas(l.data, inicio)).toBeGreaterThanOrEqual(0);
      expect(compararDatas(l.data, fim)).toBeLessThanOrEqual(0);
      if (i > 0) expect(compararDatas(lancamentos[i - 1]!.data, l.data)).toBeLessThanOrEqual(0);
    }
  });

  it('só com o início, cobre o resto desse mês', () => {
    const lancamentos = gerarLancamentos(criarAleatorio(4), {
      inicio: data(2026, 2, 15),
      quantidade: 30,
    });
    for (const l of lancamentos) {
      expect(l.data.mes).toBe(2);
      expect(l.data.dia).toBeGreaterThanOrEqual(15);
    }
  });

  it('recusa um período invertido e uma quantidade inválida', () => {
    const aleatorio = criarAleatorio(1);
    expect(() =>
      gerarLancamentos(aleatorio, { inicio: data(2026, 3, 10), fim: data(2026, 3, 1) }),
    ).toThrow(RangeError);
    expect(() => gerarLancamentos(aleatorio, { quantidade: -1 })).toThrow(RangeError);
    expect(() => gerarLancamentos(aleatorio, { quantidade: 1.5 })).toThrow(RangeError);
    expect(gerarLancamentos(aleatorio, { quantidade: 0 })).toEqual([]);
  });

  it('a mesma semente dá os mesmos lançamentos, congelados', () => {
    const a = gerarLancamentos(criarAleatorio(9));
    const b = gerarLancamentos(criarAleatorio(9));
    expect(a).toEqual(b);
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a[0])).toBe(true);
    expect(Object.isFrozen(a[0]?.linhas)).toBe(true);
    expect(Object.isFrozen(a[0]?.linhas[0])).toBe(true);
  });
});

describe('espelharExtrato', () => {
  it('R5: sem desvios, o débito menos o crédito na conta 12 é o valor do movimento', () => {
    fc.assert(
      fc.property(semente, extratoArbitrario, (s, extrato) => {
        const { lancamentos, desvios } = espelharExtrato(criarAleatorio(s), extrato);
        expect(desvios).toEqual([]);
        expect(lancamentos).toHaveLength(extrato.movimentos.length);
        for (const [i, movimento] of extrato.movimentos.entries()) {
          const lancamento = lancamentos[i]!;
          expect(liquidoNaConta(lancamento, conta.contaContabilistica)).toBe(movimento.valor);
          expect(lancamento.data).toEqual(movimento.dataLancamento);
          expect(lancamento.movimento).toBe(i);
        }
      }),
    );
  });

  it('R5: o dinheiro que entra é um débito na conta 12 e o que sai é um crédito', () => {
    const { lancamentos } = espelharExtrato(
      criarAleatorio(1),
      extratoAMao([
        { valor: 12_345, tipo: 'transferencia-recebida', mes: 3, dia: 2 },
        { valor: -500, tipo: 'comissao', mes: 3, dia: 3 },
      ]),
    );
    expect(lancamentos[0]?.linhas.find((l) => l.conta === conta.contaContabilistica)).toMatchObject(
      { lado: 'D', valor: 12_345 },
    );
    expect(lancamentos[1]?.linhas.find((l) => l.conta === conta.contaContabilistica)).toMatchObject(
      { lado: 'C', valor: 500 },
    );
  });

  it('R9: os lançamentos do espelho estão equilibrados, com e sem desvios', () => {
    const desviosArbitrarios = fc.array(
      fc.option(fc.constantFrom(...DESVIOS), { nil: undefined }),
      {
        maxLength: 15,
      },
    );
    fc.assert(
      fc.property(semente, extratoArbitrario, desviosArbitrarios, (s, extrato, escolhas) => {
        const desvios = escolhas
          .slice(0, extrato.movimentos.length)
          .flatMap((desvio, movimento) => (desvio ? [{ movimento, desvio }] : []));
        for (const opcoes of [{}, { desvios }]) {
          const { lancamentos } = espelharExtrato(criarAleatorio(s), extrato, opcoes);
          for (const lancamento of lancamentos) {
            expect(equilibrado(lancamento)).toBe(true);
            for (const linha of lancamento.linhas) expect(linha.valor).toBeGreaterThan(0);
          }
        }
      }),
    );
  });

  it('com desvios, só os movimentos desviados se afastam, cada um da forma pedida', () => {
    const desviosArbitrarios = fc.array(
      fc.option(fc.constantFrom(...DESVIOS), { nil: undefined }),
      {
        maxLength: 15,
      },
    );
    fc.assert(
      fc.property(semente, extratoArbitrario, desviosArbitrarios, (s, extrato, escolhas) => {
        const pedidos: DesvioAplicado[] = escolhas
          .slice(0, extrato.movimentos.length)
          .flatMap((desvio, movimento) => (desvio ? [{ movimento, desvio }] : []));
        const resultado = espelharExtrato(criarAleatorio(s), extrato, { desvios: pedidos });
        expect(resultado.desvios).toEqual(pedidos);
        for (const [i, movimento] of extrato.movimentos.entries()) {
          const desvio = pedidos.find((d) => d.movimento === i)?.desvio;
          const lancamento = resultado.lancamentos.find((l) => l.movimento === i);
          if (desvio === 'em-falta') {
            expect(lancamento).toBeUndefined();
            continue;
          }
          const liquido = liquidoNaConta(lancamento!, conta.contaContabilistica);
          const mesmoMes = lancamento!.data.mes === movimento.dataLancamento.mes;
          switch (desvio) {
            case undefined:
              expect(liquido).toBe(movimento.valor);
              expect(lancamento!.data).toEqual(movimento.dataLancamento);
              break;
            case 'outro-mes':
              expect(liquido).toBe(movimento.valor);
              expect(mesmoMes).toBe(false);
              break;
            case 'valor-diferente':
              expect(Math.sign(liquido)).toBe(Math.sign(movimento.valor));
              expect(liquido).not.toBe(movimento.valor);
              break;
            case 'sinal-trocado':
              expect(liquido).toBe(0 - movimento.valor);
              break;
          }
        }
        expect(resultado.lancamentos).toHaveLength(
          extrato.movimentos.length - pedidos.filter((d) => d.desvio === 'em-falta').length,
        );
      }),
    );
  });

  it('o desvio "outro-mes" passa para o mês seguinte, ajustando o dia e o ano', () => {
    const extrato = extratoAMao([
      { valor: 100, tipo: 'deposito', mes: 1, dia: 28 },
      { valor: 100, tipo: 'deposito', mes: 12, dia: 15 },
    ]);
    const { lancamentos } = espelharExtrato(criarAleatorio(1), extrato, {
      desvios: [
        { movimento: 0, desvio: 'outro-mes' },
        { movimento: 1, desvio: 'outro-mes' },
      ],
    });
    expect(lancamentos[0]?.data).toEqual(data(2026, 2, 28));
    expect(lancamentos[1]?.data).toEqual(data(2027, 1, 15));
  });

  it('o desvio "outro-mes" ajusta o dia ao fim do mês seguinte', () => {
    const base = extratoAMao([{ valor: 100, tipo: 'deposito', mes: 1, dia: 28 }]);
    const extrato: ExtratoFicticio = {
      ...base,
      movimentos: [
        {
          ...base.movimentos[0]!,
          dataLancamento: data(2026, 1, 31),
          dataValor: data(2026, 1, 31),
        },
      ],
    };
    const { lancamentos } = espelharExtrato(criarAleatorio(1), extrato, {
      desvios: [{ movimento: 0, desvio: 'outro-mes' }],
    });
    expect(lancamentos[0]?.data).toEqual(data(2026, 2, 28));
  });

  it('a contrapartida depende do tipo do movimento', () => {
    const contrapartida = (tipo: TipoMovimento, valor: number): string => {
      const { lancamentos } = espelharExtrato(
        criarAleatorio(1),
        extratoAMao([{ valor, tipo, mes: 3, dia: 1 }]),
      );
      return lancamentos[0]!.linhas.find((l) => l.conta !== conta.contaContabilistica)!.conta;
    };
    expect(contrapartida('comissao', -100)).toMatch(/^62/);
    expect(contrapartida('imposto-selo', -100)).toMatch(/^63/);
    expect(contrapartida('transferencia-recebida', 100)).toMatch(/^211/);
    expect(contrapartida('transferencia-emitida', -100)).toMatch(/^221/);
    expect(contrapartida('debito-direto', -100)).toMatch(/^(221|62)/);
    expect(contrapartida('pagamento-servicos', -100)).toMatch(/^(221|62)/);
    expect(contrapartida('deposito', 100)).toBe('111');
    expect(contrapartida('levantamento', -100)).toBe('111');
  });

  it('o diário e o número do documento seguem o movimento', () => {
    const { lancamentos } = espelharExtrato(
      criarAleatorio(1),
      extratoAMao([
        { valor: 100, tipo: 'deposito', mes: 3, dia: 1 },
        { valor: -100, tipo: 'comissao', mes: 3, dia: 2 },
      ]),
    );
    expect(lancamentos.map((l) => l.numeroDocumento)).toEqual(['BCO 2026/1', 'BCO 2026/2']);
    expect(lancamentos.every((l) => l.diario === 'BCO')).toBe(true);
  });

  it('recusa um desvio para um movimento que não existe', () => {
    const extrato = extratoAMao([{ valor: 100, tipo: 'deposito', mes: 3, dia: 1 }]);
    for (const movimento of [1, -1, 0.5]) {
      expect(() =>
        espelharExtrato(criarAleatorio(1), extrato, {
          desvios: [{ movimento, desvio: 'em-falta' }],
        }),
      ).toThrow(RangeError);
    }
  });

  it('recusa dois desvios para o mesmo movimento', () => {
    const extrato = extratoAMao([{ valor: 100, tipo: 'deposito', mes: 3, dia: 1 }]);
    expect(() =>
      espelharExtrato(criarAleatorio(1), extrato, {
        desvios: [
          { movimento: 0, desvio: 'em-falta' },
          { movimento: 0, desvio: 'outro-mes' },
        ],
      }),
    ).toThrow(/mesmo movimento/);
  });

  it('a mesma semente dá o mesmo espelho, congelado', () => {
    const extrato = extratoAMao([
      { valor: 100, tipo: 'debito-direto', mes: 3, dia: 1 },
      { valor: -250, tipo: 'pagamento-servicos', mes: 3, dia: 2 },
    ]);
    const opcoes = { desvios: [{ movimento: 1, desvio: 'valor-diferente' as const }] };
    const a = espelharExtrato(criarAleatorio(5), extrato, opcoes);
    expect(a).toEqual(espelharExtrato(criarAleatorio(5), extrato, opcoes));
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a.lancamentos)).toBe(true);
    expect(Object.isFrozen(a.desvios)).toBe(true);
    expect(Object.isFrozen(a.lancamentos[0])).toBe(true);
    expect(Object.isFrozen(a.lancamentos[0]?.linhas[0])).toBe(true);
  });
});

describe('casos do review do #123', () => {
  it('o IVA dos lançamentos é 23 % da base (com arredondamento ao cêntimo)', () => {
    fc.assert(
      fc.property(semente, (s) => {
        for (const lancamento of gerarLancamentos(criarAleatorio(s), { quantidade: 30 })) {
          const iva = lancamento.linhas.filter((l) => /^243[23]$/.test(l.conta));
          if (iva.length === 0) continue;
          // A base são as linhas de gastos ou de rendimentos (contas 6 e 7), do mesmo lado do IVA.
          const base = lancamento.linhas.filter((l) => /^[67]/.test(l.conta));
          const somaIva = somar(iva.map((l) => l.valor));
          const somaBase = somar(base.map((l) => l.valor));
          expect(iva[0]?.lado).toBe(base[0]?.lado);
          expect(Math.abs(somaIva * 100 - somaBase * 23)).toBeLessThanOrEqual(100);
        }
      }),
    );
  });

  it('valor-diferente com o valor no máximo dos Cents continua a dar um espelho válido', () => {
    const extrato = extratoAMao([
      { valor: Number.MAX_SAFE_INTEGER, tipo: 'deposito', mes: 3, dia: 1 },
    ]);
    const { lancamentos } = espelharExtrato(criarAleatorio(1), extrato, {
      desvios: [{ movimento: 0, desvio: 'valor-diferente' }],
    });
    const linhas = lancamentos[0]?.linhas ?? [];
    expect(linhas).toHaveLength(2);
    expect(linhas[0]?.valor).toBe(linhas[1]?.valor);
    expect(linhas[0]?.valor).not.toBe(Number.MAX_SAFE_INTEGER);
    expect(linhas[0]?.valor).toBeGreaterThan(0);
  });
});
