import {
  criarGerador,
  diasEntre as diasEntreFicticios,
  type DataFicticia,
  type ExtratoFicticio,
  type LancamentoFicticio,
} from '@bate-certo/dados-ficticios';
import { cents, somar } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  criarDataCivil,
  somarDias,
  type DataCivil,
  type LancamentoContabilistico,
  type Lado,
  type LinhaDeLancamento,
} from '../comum/index.ts';
import {
  avisosDaContabilidade,
  JANELA_DE_PROCURA,
  janelaDeProcura,
  LIMITES_AVISOS_CONTABILIDADE,
  linhasDaConta,
  saldoBancoEm,
  saldoContabilidadeEm,
} from './conta-12.ts';
import { juntarExtratos, type ExtratoDaConta } from './juntar-extratos.ts';

// Lançamentos e extratos inventados aqui, com valores pequenos, ou do gerador de dados fictícios
// (#63). As contas são do SNC (1201 é um banco; 2111, clientes; 2211, fornecedores).

const dia = (mes: number, d: number, ano = 2031): DataCivil => criarDataCivil(ano, mes, d);

const BANCO = '1201';

interface OpcoesLinha {
  readonly abertura?: boolean;
  readonly recordId?: string;
  readonly descricao?: string;
}

function linha(
  conta: string,
  lado: Lado,
  valor: number,
  { abertura = false, recordId = '1', descricao = 'Linha fictícia' }: OpcoesLinha = {},
): LinhaDeLancamento {
  return { conta, lado, valor: cents(valor), descricao, recordId, abertura };
}

interface OpcoesLancamento {
  readonly id?: string;
  readonly periodo?: number;
  readonly diario?: string;
  readonly numeroDocumento?: string;
}

function lancamento(
  data: DataCivil,
  linhas: readonly LinhaDeLancamento[],
  {
    id = 'T1',
    periodo = data.mes,
    diario = 'BCO',
    numeroDocumento = 'BCO 1',
  }: OpcoesLancamento = {},
): LancamentoContabilistico {
  return { diario, id, periodo, data, numeroDocumento, linhas };
}

/** Um lançamento com uma linha na conta do banco e a contrapartida. */
function noBanco(
  data: DataCivil,
  lado: Lado,
  valor: number,
  opcoes: OpcoesLancamento & OpcoesLinha = {},
): LancamentoContabilistico {
  const contrapartida: Lado = lado === 'D' ? 'C' : 'D';
  return lancamento(
    data,
    [linha(BANCO, lado, valor, opcoes), linha('2111', contrapartida, valor, opcoes)],
    opcoes,
  );
}

const TODO_O_ANO = { inicio: dia(1, 1), fim: dia(12, 31) };

describe('linhasDaConta: as linhas da conta 12 que se vão emparelhar', () => {
  it('R5: uma linha a débito na conta 12 é positiva (entra dinheiro) e uma a crédito é negativa (D − C)', () => {
    const linhas = linhasDaConta(
      [noBanco(dia(3, 2), 'D', 1500), noBanco(dia(3, 5), 'C', 700, { id: 'T2' })],
      BANCO,
      TODO_O_ANO,
    );
    expect(linhas.map((l) => l.valor)).toStrictEqual([cents(1500), cents(-700)]);
  });

  it('só as linhas da conta pedida, pelo número exato (nem as subcontas, nem a conta-mãe)', () => {
    const lancamentos = [
      lancamento(dia(3, 2), [
        linha('12', 'D', 100),
        linha(BANCO, 'D', 200),
        linha('12011', 'D', 300),
        linha('1202', 'D', 400),
        linha('2111', 'C', 1000),
      ]),
    ];
    expect(linhasDaConta(lancamentos, BANCO, TODO_O_ANO).map((l) => l.valor)).toStrictEqual([
      cents(200),
    ]);
  });

  it('tira as linhas de abertura', () => {
    const lancamentos = [
      noBanco(dia(1, 1), 'D', 5000, { abertura: true, periodo: 0 }),
      noBanco(dia(1, 3), 'D', 250, { id: 'T2' }),
    ];
    expect(linhasDaConta(lancamentos, BANCO, TODO_O_ANO).map((l) => l.valor)).toStrictEqual([
      cents(250),
    ]);
  });

  it('tira as linhas de valor zero', () => {
    const lancamentos = [noBanco(dia(2, 1), 'D', 0), noBanco(dia(2, 2), 'C', 10, { id: 'T2' })];
    expect(linhasDaConta(lancamentos, BANCO, TODO_O_ANO).map((l) => l.valor)).toStrictEqual([
      cents(-10),
    ]);
  });

  it('duas linhas da conta no mesmo lançamento dão duas linhas', () => {
    const lancamentos = [
      lancamento(dia(4, 1), [
        linha(BANCO, 'D', 300, { recordId: '1' }),
        linha(BANCO, 'C', 120, { recordId: '2' }),
        linha('2111', 'C', 180, { recordId: '3' }),
      ]),
    ];
    expect(linhasDaConta(lancamentos, BANCO, TODO_O_ANO).map((l) => l.valor)).toStrictEqual([
      cents(300),
      cents(-120),
    ]);
  });

  it('ordena como a app: a data, o período, o número do lançamento (como texto) e o da linha (como número)', () => {
    const ordem = (id: string, recordId: string, data: DataCivil, periodo = data.mes) =>
      lancamento(data, [linha(BANCO, 'D', 1, { recordId })], { id, periodo });
    const lancamentos = [
      ordem('T9', '10', dia(5, 3)),
      ordem('T1', '1', dia(12, 31), 13),
      ordem('T9', '2', dia(5, 3)),
      ordem('T10', '1', dia(5, 3)),
      ordem('T5', '1', dia(12, 31), 12),
      ordem('T1', '1', dia(5, 1)),
    ];
    const linhas = linhasDaConta(lancamentos, BANCO, TODO_O_ANO);
    expect(linhas.map((l) => `${l.lancamento}#${l.recordId}`)).toStrictEqual([
      'T1#1',
      'T10#1',
      'T9#2',
      'T9#10',
      'T5#1',
      'T1#1',
    ]);
  });

  it('cada linha leva a data, o descritivo, o diário, o lançamento e o documento', () => {
    const lancamentos = [
      noBanco(dia(6, 7), 'C', 4321, {
        id: 'T7',
        recordId: '3',
        descricao: 'Pagamento fictício',
        diario: 'BCO',
        numeroDocumento: 'BCO 7',
      }),
    ];
    expect(linhasDaConta(lancamentos, BANCO, TODO_O_ANO)).toStrictEqual([
      {
        data: dia(6, 7),
        valor: cents(-4321),
        descricao: 'Pagamento fictício',
        diario: 'BCO',
        lancamento: 'T7',
        numeroDocumento: 'BCO 7',
        recordId: '3',
      },
    ]);
  });

  it('a lista e as linhas não se podem alterar', () => {
    const linhas = linhasDaConta([noBanco(dia(6, 7), 'D', 1)], BANCO, TODO_O_ANO);
    expect(Object.isFrozen(linhas)).toBe(true);
    expect(linhas.every((l) => Object.isFrozen(l))).toBe(true);
  });

  it('sem lançamentos da conta, nenhuma linha', () => {
    expect(linhasDaConta([], BANCO, TODO_O_ANO)).toStrictEqual([]);
  });
});

describe('janelaDeProcura ⚠️: de 90 dias antes do início a 45 dias depois da data de referência', () => {
  const inicio = dia(4, 1);
  const referencia = dia(4, 30);

  it('as constantes são as da app', () => {
    expect(JANELA_DE_PROCURA).toStrictEqual({ diasAntesDoInicio: 90, diasDepoisDaReferencia: 45 });
    expect(Object.isFrozen(JANELA_DE_PROCURA)).toBe(true);
  });

  it('vai do início menos 90 dias à data de referência mais 45 dias', () => {
    expect(janelaDeProcura(inicio, referencia)).toStrictEqual({
      inicio: dia(1, 1),
      fim: dia(6, 14),
    });
  });

  it('R6: uma linha 90 dias antes do início entra; 91 dias antes fica de fora', () => {
    const lancamentos = [
      noBanco(somarDias(inicio, -91), 'D', 91, { id: 'T1' }),
      noBanco(somarDias(inicio, -90), 'D', 90, { id: 'T2' }),
    ];
    const linhas = linhasDaConta(lancamentos, BANCO, janelaDeProcura(inicio, referencia));
    expect(linhas.map((l) => l.valor)).toStrictEqual([cents(90)]);
  });

  it('R6: uma linha 45 dias depois da data de referência entra; 46 dias depois fica de fora', () => {
    const lancamentos = [
      noBanco(somarDias(referencia, 45), 'C', 45, { id: 'T1' }),
      noBanco(somarDias(referencia, 46), 'C', 46, { id: 'T2' }),
    ];
    const linhas = linhasDaConta(lancamentos, BANCO, janelaDeProcura(inicio, referencia));
    expect(linhas.map((l) => l.valor)).toStrictEqual([cents(-45)]);
  });

  it('R6: o próprio início e a própria data de referência estão dentro', () => {
    const lancamentos = [
      noBanco(inicio, 'D', 1, { id: 'T1' }),
      noBanco(referencia, 'D', 2, { id: 'T2' }),
    ];
    const linhas = linhasDaConta(lancamentos, BANCO, janelaDeProcura(inicio, referencia));
    expect(linhas.map((l) => l.valor)).toStrictEqual([cents(1), cents(2)]);
  });
});

// --- Extratos inventados à mão, com saldos certos.

function extrato(
  nome: string,
  inicio: DataCivil,
  fim: DataCivil,
  saldoInicial: number,
  movimentos: readonly (readonly [DataCivil, number])[] = [],
): ExtratoDaConta {
  const lista = movimentos.map(([data, valor]) => ({
    data,
    dataValor: data,
    valor: cents(valor),
    descritivo: 'MOVIMENTO FICTICIO',
  }));
  return {
    nome,
    periodo: { inicio, fim },
    saldoInicial: cents(saldoInicial),
    saldoFinal: somar([cents(saldoInicial), ...lista.map((m) => m.valor)]),
    movimentos: lista,
  };
}

describe('saldoBancoEm: o saldo do banco numa data', () => {
  const marco = extrato('marco.pdf', dia(3, 1), dia(3, 31), 1000, [
    [dia(3, 5), 200],
    [dia(3, 5), -50],
    [dia(3, 20), -300],
  ]);
  const sequencia = juntarExtratos([marco]);

  it('no próprio dia de um movimento, conta o saldo depois do último movimento desse dia', () => {
    expect(saldoBancoEm(sequencia, dia(3, 5))).toBe(cents(1150));
  });

  it('entre dois movimentos, é o saldo do último movimento até à data', () => {
    expect(saldoBancoEm(sequencia, dia(3, 19))).toBe(cents(1150));
    expect(saldoBancoEm(sequencia, dia(3, 20))).toBe(cents(850));
  });

  it('antes do primeiro movimento, é o saldo inicial do extrato em curso', () => {
    expect(saldoBancoEm(sequencia, dia(3, 1))).toBe(cents(1000));
    expect(saldoBancoEm(sequencia, dia(3, 4))).toBe(cents(1000));
  });

  it('no dia antes do primeiro extrato não há saldo', () => {
    expect(saldoBancoEm(sequencia, dia(2, 28))).toBeUndefined();
  });

  it('depois do fim do último extrato, fica o saldo do último movimento', () => {
    expect(saldoBancoEm(sequencia, dia(6, 1))).toBe(cents(850));
  });

  it('um extrato sem movimentos dá o seu saldo inicial', () => {
    const vazio = juntarExtratos([extrato('vazio.pdf', dia(3, 1), dia(3, 31), 400)]);
    expect(saldoBancoEm(vazio, dia(3, 31))).toBe(cents(400));
  });

  it('sem extratos não há saldo', () => {
    expect(saldoBancoEm(juntarExtratos([]), dia(3, 1))).toBeUndefined();
  });

  it('no extrato seguinte, antes do seu primeiro movimento, é o saldo inicial dele, se o anterior não tem movimentos', () => {
    const juntos = juntarExtratos([
      extrato('fevereiro.pdf', dia(2, 1), dia(2, 28), 100),
      extrato('marco.pdf', dia(3, 1), dia(3, 31), 900, [[dia(3, 10), 5]]),
    ]);
    expect(saldoBancoEm(juntos, dia(2, 28))).toBe(cents(100));
    expect(saldoBancoEm(juntos, dia(3, 1))).toBe(cents(900));
    expect(saldoBancoEm(juntos, dia(3, 10))).toBe(cents(905));
  });

  it('⚠️ como a app: um movimento de um extrato anterior conta antes do saldo inicial do extrato seguinte', () => {
    // O saldo inicial de março não continua o de fevereiro (juntarExtratos avisa). Até ao primeiro
    // movimento de março, a app fica com o saldo do último movimento de fevereiro.
    const juntos = juntarExtratos([
      extrato('fevereiro.pdf', dia(2, 1), dia(2, 28), 100, [[dia(2, 10), 20]]),
      extrato('marco.pdf', dia(3, 1), dia(3, 31), 900, [[dia(3, 10), 5]]),
    ]);
    expect(saldoBancoEm(juntos, dia(3, 1))).toBe(cents(120));
    expect(saldoBancoEm(juntos, dia(3, 10))).toBe(cents(905));
  });

  it('R4 (não como a app): com um extrato contido noutro, conta o movimento de data mais recente, não o último pela ordem da sequência', () => {
    // O extrato contido vem depois do que o contém (juntarExtratos): o seu movimento de 14/01 fica
    // depois do de 18/01 do extrato grande. A app tomava esse e dava 107 a 20/01 (erro da app;
    // decisão do dono, 2026-12-11, no #89).
    const juntos = juntarExtratos([
      extrato('janeiro.pdf', dia(1, 1), dia(1, 31), 100, [
        [dia(1, 14), 7],
        [dia(1, 18), 30],
      ]),
      extrato('contido.pdf', dia(1, 10), dia(1, 15), 100, [[dia(1, 14), 7]]),
    ]);
    expect(saldoBancoEm(juntos, dia(1, 13))).toBe(cents(100));
    expect(saldoBancoEm(juntos, dia(1, 14))).toBe(cents(107));
    expect(saldoBancoEm(juntos, dia(1, 18))).toBe(cents(137));
    expect(saldoBancoEm(juntos, dia(1, 20))).toBe(cents(137));
  });

  it('R4: com extratos sobrepostos, no mesmo dia conta o último movimento pela ordem da sequência', () => {
    // Os dois extratos têm movimentos a 14/01; o de fevereiro vem depois na sequência (começa mais
    // tarde), por isso é o seu movimento desse dia que dá o saldo.
    const juntos = juntarExtratos([
      extrato('janeiro.pdf', dia(1, 1), dia(1, 31), 100, [
        [dia(1, 14), 7],
        [dia(1, 20), 1],
      ]),
      extrato('sobreposto.pdf', dia(1, 10), dia(2, 10), 200, [
        [dia(1, 12), 3],
        [dia(1, 14), 4],
      ]),
    ]);
    expect(saldoBancoEm(juntos, dia(1, 12))).toBe(cents(203));
    expect(saldoBancoEm(juntos, dia(1, 14))).toBe(cents(207));
    expect(saldoBancoEm(juntos, dia(1, 19))).toBe(cents(207));
    expect(saldoBancoEm(juntos, dia(1, 20))).toBe(cents(108));
  });

  it('R4: com extratos sobrepostos, antes de qualquer movimento é o saldo inicial do último extrato que já começou', () => {
    const juntos = juntarExtratos([
      extrato('janeiro.pdf', dia(1, 1), dia(1, 31), 100, [[dia(1, 18), 30]]),
      extrato('sobreposto.pdf', dia(1, 10), dia(2, 10), 250, [[dia(1, 16), 5]]),
    ]);
    expect(saldoBancoEm(juntos, dia(1, 9))).toBe(cents(100));
    expect(saldoBancoEm(juntos, dia(1, 10))).toBe(cents(250));
    expect(saldoBancoEm(juntos, dia(1, 16))).toBe(cents(255));
    expect(saldoBancoEm(juntos, dia(1, 18))).toBe(cents(130));
  });
});

describe('saldoContabilidadeEm: o saldo da conta 12 numa data', () => {
  const conta = { id: BANCO, saldoAbertura: cents(1000) };

  it('é o saldo de abertura mais as linhas da conta até à data, incluindo as do próprio dia', () => {
    const lancamentos = [
      noBanco(dia(3, 5), 'D', 200, { id: 'T1' }),
      noBanco(dia(3, 5), 'C', 50, { id: 'T2' }),
      noBanco(dia(3, 6), 'C', 300, { id: 'T3' }),
    ];
    expect(saldoContabilidadeEm(conta, lancamentos, dia(3, 4))).toBe(cents(1000));
    expect(saldoContabilidadeEm(conta, lancamentos, dia(3, 5))).toBe(cents(1150));
    expect(saldoContabilidadeEm(conta, lancamentos, dia(3, 6))).toBe(cents(850));
  });

  it('as linhas de abertura contam sempre, mesmo com uma data depois', () => {
    const lancamentos = [noBanco(dia(1, 1), 'D', 500, { abertura: true, periodo: 0 })];
    expect(saldoContabilidadeEm(conta, lancamentos, dia(1, 1, 2030))).toBe(cents(1500));
  });

  it('⚠️ como a app: o saldo de abertura da conta e as linhas de abertura somam-se os dois', () => {
    // Se o SAF-T do Primavera trouxer a abertura nos dois sítios, conta duas vezes: por confirmar na
    // empresa de demonstração (docs/modelo-dominio.md, Lançamentos do SAF-T).
    const abertura = [noBanco(dia(1, 1), 'D', 1000, { abertura: true, periodo: 0 })];
    expect(saldoContabilidadeEm(conta, abertura, dia(1, 1))).toBe(cents(2000));
  });

  it('só conta a própria conta, pelo número exato', () => {
    const lancamentos = [
      lancamento(dia(3, 5), [
        linha('12011', 'D', 7),
        linha('1202', 'D', 11),
        linha(BANCO, 'D', 13),
        linha('2111', 'C', 31),
      ]),
    ];
    expect(saldoContabilidadeEm(conta, lancamentos, dia(3, 5))).toBe(cents(1013));
  });

  it('sem lançamentos, é o saldo de abertura (que pode ser negativo, a descoberto)', () => {
    expect(saldoContabilidadeEm({ id: BANCO, saldoAbertura: cents(-25) }, [], dia(3, 5))).toBe(
      cents(-25),
    );
  });
});

describe('avisosDaContabilidade ⚠️: a contabilidade da conta 12 não cobre o período', () => {
  const inicio = dia(3, 1);
  const referencia = dia(3, 31);
  const datas = { inicio, referencia };

  it('as constantes são as da app', () => {
    expect(LIMITES_AVISOS_CONTABILIDADE).toStrictEqual({
      diasAntesDaReferencia: 20,
      diasDepoisDoInicio: 31,
    });
    expect(Object.isFrozen(LIMITES_AVISOS_CONTABILIDADE)).toBe(true);
  });

  it('sem avisos quando os movimentos vão do início à data de referência', () => {
    const lancamentos = [noBanco(inicio, 'D', 1), noBanco(referencia, 'D', 1, { id: 'T2' })];
    expect(avisosDaContabilidade(lancamentos, BANCO, datas)).toStrictEqual([]);
  });

  it('o último movimento 20 dias antes da data de referência não avisa; 21 dias antes avisa que fica incompleta', () => {
    const ate = (dias: number) => [
      noBanco(inicio, 'D', 1),
      noBanco(somarDias(referencia, -dias), 'D', 1, { id: 'T2' }),
    ];
    expect(avisosDaContabilidade(ate(20), BANCO, datas)).toStrictEqual([]);
    expect(avisosDaContabilidade(ate(21), BANCO, datas)).toStrictEqual([
      {
        tipo: 'contabilidade-incompleta',
        ultimoMovimento: dia(3, 10),
        referencia,
        texto:
          'A contabilidade só tem movimentos até 10/03/2031: a reconciliação a 31/03/2031 ficará incompleta.',
      },
    ]);
  });

  it('o primeiro movimento 31 dias depois do início não avisa; 32 dias depois avisa', () => {
    // A data de referência é a do último movimento, para só se ver o aviso do início.
    const ultimo = dia(4, 30);
    const desde = (dias: number) => [
      noBanco(somarDias(inicio, dias), 'D', 1),
      noBanco(ultimo, 'D', 1, { id: 'T2' }),
    ];
    const periodo = { inicio, referencia: ultimo };
    expect(avisosDaContabilidade(desde(31), BANCO, periodo)).toStrictEqual([]);
    expect(avisosDaContabilidade(desde(32), BANCO, periodo)).toStrictEqual([
      {
        tipo: 'contabilidade-comeca-tarde',
        primeiroMovimento: dia(4, 2),
        inicio,
        texto: 'A contabilidade só começa em 02/04/2031.',
      },
    ]);
  });

  it('pode dar os dois avisos: primeiro o de incompleta, depois o do início', () => {
    const lancamentos = [noBanco(dia(4, 5), 'D', 1)];
    const avisos = avisosDaContabilidade(lancamentos, BANCO, { inicio, referencia: dia(5, 31) });
    expect(avisos.map((a) => a.tipo)).toStrictEqual([
      'contabilidade-incompleta',
      'contabilidade-comeca-tarde',
    ]);
  });

  it('sem movimentos na conta, só o aviso de que não há movimentos', () => {
    const outraConta = [lancamento(inicio, [linha('2111', 'D', 1), linha('711', 'C', 1)])];
    const soAbertura = [noBanco(inicio, 'D', 9, { abertura: true, periodo: 0 })];
    const esperado = [
      {
        tipo: 'contabilidade-sem-movimentos',
        conta: BANCO,
        texto: 'A conta 1201 não tem movimentos na contabilidade.',
      },
    ];
    expect(avisosDaContabilidade([], BANCO, datas)).toStrictEqual(esperado);
    expect(avisosDaContabilidade(outraConta, BANCO, datas)).toStrictEqual(esperado);
    expect(avisosDaContabilidade(soAbertura, BANCO, datas)).toStrictEqual(esperado);
  });

  it('como a app, uma linha de valor zero conta como movimento para as datas', () => {
    const lancamentos = [noBanco(inicio, 'D', 0), noBanco(referencia, 'D', 0, { id: 'T2' })];
    expect(avisosDaContabilidade(lancamentos, BANCO, datas)).toStrictEqual([]);
  });

  it('olha para todos os movimentos da conta, mesmo fora da janela de procura', () => {
    const lancamentos = [
      noBanco(dia(1, 1, 2020), 'D', 1),
      noBanco(referencia, 'D', 1, { id: 'T2' }),
    ];
    expect(avisosDaContabilidade(lancamentos, BANCO, datas)).toStrictEqual([]);
  });

  it('a lista e os avisos não se podem alterar', () => {
    const avisos = avisosDaContabilidade([], BANCO, datas);
    expect(Object.isFrozen(avisos)).toBe(true);
    expect(avisos.every((a) => Object.isFrozen(a))).toBe(true);
  });
});

// --- Uma contabilidade gerada que espelha o banco (gerador de dados fictícios, #63).

const dataCivil = ({ ano, mes, dia: d }: DataFicticia): DataCivil => criarDataCivil(ano, mes, d);

function doGerador(extrato: ExtratoFicticio, nome: string): ExtratoDaConta {
  return {
    nome,
    periodo: { inicio: dataCivil(extrato.inicio), fim: dataCivil(extrato.fim) },
    saldoInicial: extrato.saldoInicial,
    saldoFinal: extrato.saldoFinal,
    movimentos: extrato.movimentos.map((m) => ({
      data: dataCivil(m.dataLancamento),
      dataValor: dataCivil(m.dataValor),
      valor: m.valor,
      descritivo: m.descritivo,
    })),
  };
}

function lancamentoDoGerador(l: LancamentoFicticio, id: string): LancamentoContabilistico {
  const data = dataCivil(l.data);
  return {
    diario: l.diario,
    id,
    periodo: data.mes,
    data,
    numeroDocumento: l.numeroDocumento,
    linhas: l.linhas.map((linhaFicticia, i) => ({
      ...linhaFicticia,
      recordId: String(i + 1),
      abertura: false,
    })),
  };
}

/** Extratos seguidos de uma conta e a contabilidade da conta 12 que os espelha, sem desvios. */
function espelho(semente: number, quantidade: number) {
  const gerador = criarGerador(semente);
  const contaBancaria = gerador.gabinetes()[0]?.empresas[0]?.contas[0];
  if (contaBancaria === undefined) throw new Error('O gerador não deu nenhuma conta.');
  const ficticios = gerador.extratosSeguidos(contaBancaria, { quantidade });
  const lancamentos = ficticios.flatMap((extrato, e) =>
    gerador
      .espelhoDoExtrato(extrato)
      .lancamentos.map((l, i) => lancamentoDoGerador(l, `E${e}-${i}`)),
  );
  const [primeiro] = ficticios;
  const ultimo = ficticios.at(-1);
  if (primeiro === undefined || ultimo === undefined) throw new Error('Sem extratos.');
  return {
    sequencia: juntarExtratos(ficticios.map((extrato, i) => doGerador(extrato, `e${i}.pdf`))),
    conta: { id: contaBancaria.contaContabilistica, saldoAbertura: primeiro.saldoInicial },
    lancamentos,
    inicio: dataCivil(primeiro.inicio),
    dias: diasEntreFicticios(primeiro.inicio, ultimo.fim),
  };
}

describe('R5: uma contabilidade que espelha o banco', () => {
  it('R5: o saldo da contabilidade é o saldo do banco em qualquer data, desde o primeiro extrato', () => {
    fc.assert(
      fc.property(
        fc.integer(),
        fc.integer({ min: 1, max: 3 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (semente, quantidade, fracao) => {
          const { sequencia, conta, lancamentos, inicio, dias } = espelho(semente, quantidade);
          // Do primeiro dia do primeiro extrato até 10 dias depois do fim do último.
          const data = somarDias(inicio, Math.floor(fracao * (dias + 10)));
          expect(saldoContabilidadeEm(conta, lancamentos, data)).toBe(
            saldoBancoEm(sequencia, data),
          );
        },
      ),
    );
  });

  it('R5: as linhas da conta 12 têm o valor e o sinal dos movimentos do banco (banco C ↔ contabilidade D)', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer({ min: 1, max: 3 }), (semente, quantidade) => {
        const { sequencia, conta, lancamentos, inicio, dias } = espelho(semente, quantidade);
        const linhas = linhasDaConta(lancamentos, conta.id, {
          inicio,
          fim: somarDias(inicio, dias),
        });
        const valores = (lista: readonly { readonly valor: number }[]) =>
          lista.map((x) => x.valor).sort((a, b) => a - b);
        expect(valores(linhas)).toStrictEqual(
          valores(sequencia.movimentos.map((m) => m.movimento)),
        );
      }),
    );
  });
});
