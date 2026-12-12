import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { cents } from '@bate-certo/dinheiro';
import { criarDataCivil, linhasDaConta, saldoContabilidadeEm } from '@bate-certo/dominio';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

// Pelo index.ts do pacote: confirma também que o leitor está exportado.
import {
  compararLinhasDeLancamento,
  ErroSaft,
  lerLancamentos,
  type Lancamento,
  type LinhaComLancamento,
  type OpcoesLancamentos,
} from '../index.ts';

// SAF-T de contabilidade fictícios, escritos ou gerados aqui (ADR-005, secção 7). Os NIF têm o
// dígito de controlo inválido.

const REFERENCIA = join(import.meta.dirname, 'referencia', 'saft-lancamentos-ficticio');
const NAMESPACE = 'urn:OECD:StandardAuditFile-Tax:PT_1.04_01';

async function* aosBocados(bytes: Uint8Array, tamanho = 16): AsyncGenerator<Uint8Array> {
  for (let i = 0; i < bytes.length; i += tamanho) {
    yield bytes.subarray(i, i + tamanho);
    await Promise.resolve();
  }
}

async function todos(lancamentos: AsyncIterable<Lancamento>): Promise<Lancamento[]> {
  const lidos: Lancamento[] = [];
  for await (const lancamento of lancamentos) lidos.push(lancamento);
  return lidos;
}

function ler(xml: string | Uint8Array, opcoes?: OpcoesLancamentos, tamanho?: number) {
  const bytes = typeof xml === 'string' ? new TextEncoder().encode(xml) : xml;
  return todos(lerLancamentos(aosBocados(bytes, tamanho), opcoes));
}

/** Um SAF-T de contabilidade mínimo, com os diários que cada teste quer. */
function saft(
  diarios: string,
  { cabecalho = '<TaxAccountingBasis>C</TaxAccountingBasis>', lancamentos = true } = {},
): string {
  const entradas = lancamentos ? `<GeneralLedgerEntries>${diarios}</GeneralLedgerEntries>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<AuditFile xmlns="${NAMESPACE}">
<Header><TaxRegistrationNumber>500000001</TaxRegistrationNumber>${cabecalho}</Header>
<MasterFiles><GeneralLedgerAccounts></GeneralLedgerAccounts></MasterFiles>
${entradas}
</AuditFile>`;
}

function diario(id: string, ...transacoes: string[]): string {
  return `<Journal><JournalID>${id}</JournalID><Description>Diário ${id}</Description>
${transacoes.join('\n')}
</Journal>`;
}

type Transacao = {
  id?: string;
  periodo?: string;
  data?: string;
  descricao?: string | null;
  documento?: string;
};

function transacao(
  {
    id = 'T 1',
    periodo = '3',
    data = '2025-03-10',
    descricao = 'Lançamento fictício',
    documento = 'DOC 1',
  }: Transacao,
  ...linhas: string[]
): string {
  const desc = descricao === null ? '' : `<Description>${descricao}</Description>`;
  return `<Transaction>
<TransactionID>${id}</TransactionID><Period>${periodo}</Period><TransactionDate>${data}</TransactionDate>
<SourceID>Exemplo</SourceID>${desc}<DocArchivalNumber>${documento}</DocArchivalNumber>
<Lines>
${linhas.join('\n')}
</Lines>
</Transaction>`;
}

type Linha = { descricao?: string; record?: string };

function linha(
  tipo: 'Debit' | 'Credit',
  conta: string,
  valor: string,
  { descricao, record = '1' }: Linha,
): string {
  const desc = descricao === undefined ? '' : `<Description>${descricao}</Description>`;
  return `<${tipo}Line><RecordID>${record}</RecordID><AccountID>${conta}</AccountID>${desc}<${tipo}Amount>${valor}</${tipo}Amount></${tipo}Line>`;
}

const debito = (conta: string, valor: string, extra: Linha = {}) =>
  linha('Debit', conta, valor, extra);
const credito = (conta: string, valor: string, extra: Linha = {}) =>
  linha('Credit', conta, valor, extra);

/** Um lançamento equilibrado simples, entre o banco e um cliente. */
const simples = (dados: Transacao = {}) =>
  transacao(
    dados,
    debito('1211', '10.00', { record: '1' }),
    credito('2111', '10.00', { record: '2' }),
  );

describe('lerLancamentos: ficheiro de referência', () => {
  it('o SAF-T fictício dá exatamente o JSON esperado', async () => {
    const esperado: unknown = JSON.parse(await readFile(`${REFERENCIA}.json`, 'utf8'));
    expect(await todos(lerLancamentos(createReadStream(`${REFERENCIA}.xml`)))).toStrictEqual(
      esperado,
    );
  });

  it('o resultado não depende do tamanho dos bocados', async () => {
    const esperado: unknown = JSON.parse(await readFile(`${REFERENCIA}.json`, 'utf8'));
    const bytes = await readFile(`${REFERENCIA}.xml`);
    for (const tamanho of [1, 3, 200, 4096]) {
      expect(await ler(bytes, {}, tamanho)).toStrictEqual(esperado);
    }
  });
});

describe('lerLancamentos: cada lançamento', () => {
  it('lê o diário, o id, o período, a data, o documento, a descrição e as linhas', async () => {
    const [lancamento] = await ler(
      saft(
        diario(
          'BAN',
          transacao(
            {
              id: '2025-03-10 BAN 7',
              periodo: '3',
              data: '2025-03-10',
              descricao: 'Pagamento fictício',
              documento: 'BAN 7',
            },
            debito('2211', '1234.5', { record: '1', descricao: 'Fornecedor fictício' }),
            credito('1211', '1234.50', { record: '2', descricao: 'Transferência fictícia' }),
          ),
        ),
      ),
    );
    expect(lancamento).toStrictEqual({
      diario: 'BAN',
      id: '2025-03-10 BAN 7',
      periodo: 3,
      data: criarDataCivil(2025, 3, 10),
      dataEscrita: criarDataCivil(2025, 3, 10),
      numeroDocumento: 'BAN 7',
      descricao: 'Pagamento fictício',
      apuramento: false,
      linhas: [
        {
          conta: '2211',
          lado: 'D',
          valor: cents(123450),
          descricao: 'Fornecedor fictício',
          recordId: '1',
          abertura: false,
        },
        {
          conta: '1211',
          lado: 'C',
          valor: cents(123450),
          descricao: 'Transferência fictícia',
          recordId: '2',
          abertura: false,
        },
      ],
    });
  });

  it('cada lançamento fica com o JournalID do seu diário', async () => {
    const lidos = await ler(
      saft(
        diario('A', simples({ id: 'A1' })) +
          diario('B', simples({ id: 'B1' }), simples({ id: 'B2' })),
      ),
    );
    expect(lidos.map((l) => [l.diario, l.id])).toStrictEqual([
      ['A', 'A1'],
      ['B', 'B1'],
      ['B', 'B2'],
    ]);
  });

  it('os lançamentos saem pela ordem do ficheiro, e as linhas de cada um pela sua ordem', async () => {
    const lidos = await ler(
      saft(
        diario(
          'X',
          simples({ id: 'Z', data: '2025-05-01', periodo: '5' }),
          transacao(
            { id: 'A', data: '2025-01-02', periodo: '1' },
            credito('2111', '1.00', { record: '9' }),
            debito('1211', '1.00', { record: '3' }),
          ),
        ),
      ),
    );
    expect(lidos.map((l) => l.id)).toStrictEqual(['Z', 'A']);
    expect(lidos[1]?.linhas.map((l) => l.recordId)).toStrictEqual(['9', '3']);
  });

  it('os valores passam do texto para cêntimos, sem números com casas decimais', async () => {
    const [lancamento] = await ler(
      saft(
        diario(
          'X',
          transacao(
            {},
            debito('1211', '0.07'),
            debito('1212', '.5'),
            debito('1213', '3000000.10'),
            credito('2111', '3000000.67'),
          ),
        ),
      ),
    );
    expect(lancamento?.linhas.map((l) => l.valor)).toStrictEqual([7, 50, 300000010, 300000067]);
  });

  it('aceita prefixos de namespace, as entidades e o CDATA', async () => {
    const xml = `<?xml version="1.0"?>
<s:AuditFile xmlns:s="${NAMESPACE}"><s:Header><s:TaxAccountingBasis>C</s:TaxAccountingBasis></s:Header>
<s:GeneralLedgerEntries><s:Journal><s:JournalID>D&amp;1</s:JournalID><s:Transaction>
<s:TransactionID>T1</s:TransactionID><s:Period>2</s:Period><s:TransactionDate>2025-02-01</s:TransactionDate>
<s:Description><![CDATA[Caf&eacute; <fictício>]]></s:Description><s:DocArchivalNumber>D 1</s:DocArchivalNumber>
<s:Lines><s:DebitLine><s:RecordID>1</s:RecordID><s:AccountID>1211</s:AccountID>
<s:Description>Ma&#231;&#227;</s:Description><s:DebitAmount>1.00</s:DebitAmount></s:DebitLine>
<s:CreditLine><s:RecordID>2</s:RecordID><s:AccountID>2111</s:AccountID><s:CreditAmount>1.00</s:CreditAmount></s:CreditLine>
</s:Lines></s:Transaction></s:Journal></s:GeneralLedgerEntries></s:AuditFile>`;
    const [lancamento] = await ler(xml);
    expect(lancamento?.diario).toBe('D&1');
    expect(lancamento?.descricao).toBe('Caf&eacute; <fictício>');
    expect(lancamento?.linhas.map((l) => l.descricao)).toStrictEqual([
      'Maçã',
      'Caf&eacute; <fictício>',
    ]);
  });

  it('sem nenhum lançamento, não sai nada', async () => {
    expect(await ler(saft(''))).toStrictEqual([]);
    expect(await ler(saft(diario('X')))).toStrictEqual([]);
  });
});

describe('lerLancamentos: descrição das linhas', () => {
  it('a linha sem descrição (em falta, vazia ou só com espaços) herda a do lançamento', async () => {
    const [lancamento] = await ler(
      saft(
        diario(
          'X',
          transacao(
            { descricao: 'Do lançamento' },
            debito('1211', '3.00'),
            credito('2111', '1.00', { descricao: '' }),
            credito('2112', '1.00', { descricao: '   ' }),
            credito('2113', '1.00', { descricao: 'Da linha' }),
          ),
        ),
      ),
    );
    expect(lancamento?.linhas.map((l) => l.descricao)).toStrictEqual([
      'Do lançamento',
      'Do lançamento',
      'Do lançamento',
      'Da linha',
    ]);
  });

  it('sem descrição no lançamento nem na linha, fica vazia', async () => {
    const [lancamento] = await ler(saft(diario('X', simples({ descricao: null }))));
    expect(lancamento?.descricao).toBe('');
    expect(lancamento?.linhas.map((l) => l.descricao)).toStrictEqual(['', '']);
  });
});

describe('⚠️ lerLancamentos: períodos de apuramento (13 a 16)', () => {
  it.each(['13', '14', '15', '16'])(
    'período %s → a data passa a 31/12 e guarda-se o período original',
    async (periodo) => {
      const [lancamento] = await ler(saft(diario('X', simples({ periodo, data: '2025-12-20' }))));
      expect(lancamento?.data).toStrictEqual(criarDataCivil(2025, 12, 31));
      expect(lancamento?.periodo).toBe(Number.parseInt(periodo, 10));
    },
  );

  it('a data escrita fica à parte, como vem no ficheiro (as verificações de integridade usam-na, #72)', async () => {
    const [lancamento] = await ler(
      saft(diario('X', simples({ periodo: '13', data: '2026-06-30' }))),
    );
    expect(lancamento?.data).toStrictEqual(criarDataCivil(2026, 12, 31));
    expect(lancamento?.dataEscrita).toStrictEqual(criarDataCivil(2026, 6, 30));
  });

  it('período 12 → a data fica como está', async () => {
    const [lancamento] = await ler(
      saft(diario('X', simples({ periodo: '12', data: '2025-12-20' }))),
    );
    expect(lancamento?.data).toStrictEqual(criarDataCivil(2025, 12, 20));
    expect(lancamento?.periodo).toBe(12);
  });

  it('lê a data como o Primavera a escreve (#64): o mês 13 da data também passa a 31/12', async () => {
    const [lancamento] = await ler(
      saft(diario('X', simples({ periodo: '12', data: '2025-13-01' }))),
    );
    expect(lancamento?.data).toStrictEqual(criarDataCivil(2025, 12, 31));
  });
});

describe('⚠️ lerLancamentos: apuramento (contas 811 e 818)', () => {
  it.each(['811', '8111', '818', '8181'])(
    'uma linha na conta %s marca o lançamento',
    async (conta) => {
      const [lancamento] = await ler(
        saft(diario('X', transacao({}, debito('72', '5.00'), credito(conta, '5.00')))),
      );
      expect(lancamento?.apuramento).toBe(true);
    },
  );

  it('sem linhas nas 811 ou 818, não é apuramento', async () => {
    const [lancamento] = await ler(
      saft(diario('X', transacao({}, debito('81', '5.00'), credito('812', '5.00')))),
    );
    expect(lancamento?.apuramento).toBe(false);
  });

  it('conta também com as linhas que o filtro tira', async () => {
    const [lancamento] = await ler(
      saft(diario('X', transacao({}, debito('1211', '5.00'), credito('818', '5.00')))),
      { prefixos: ['12'] },
    );
    expect(lancamento?.apuramento).toBe(true);
    expect(lancamento?.linhas.map((l) => l.conta)).toStrictEqual(['1211']);
  });
});

describe('⚠️ lerLancamentos: linhas de abertura', () => {
  it('com o Period 0, todas as linhas são de abertura', async () => {
    const [lancamento] = await ler(
      saft(diario('X', simples({ periodo: '0', data: '2025-01-01' }))),
    );
    expect(lancamento?.linhas.map((l) => l.abertura)).toStrictEqual([true, true]);
  });

  it('com o mês 00 na data, todas as linhas são de abertura, e a data passa a 1 de janeiro', async () => {
    const [lancamento] = await ler(
      saft(diario('X', simples({ periodo: '1', data: '2025-00-01' }))),
    );
    expect(lancamento?.linhas.map((l) => l.abertura)).toStrictEqual([true, true]);
    expect(lancamento?.data).toStrictEqual(criarDataCivil(2025, 1, 1));
    expect(lancamento?.periodo).toBe(1);
  });

  it('pelo descritivo de cada linha (o herdado conta): «PASSAGEM DE ANO» ou «ABERTURA»', async () => {
    const [lancamento] = await ler(
      saft(
        diario(
          'X',
          transacao(
            { descricao: 'Passagem de ano fictícia' },
            debito('1211', '3.00'),
            credito('2111', '1.00', { descricao: 'Saldo de abertura' }),
            credito('2112', '2.00', { descricao: 'Outra coisa' }),
          ),
        ),
      ),
    );
    expect(lancamento?.linhas.map((l) => l.abertura)).toStrictEqual([true, true, false]);
  });

  it('as linhas de abertura ficam marcadas, sem se tirarem', async () => {
    const lidos = await ler(saft(diario('X', simples({ descricao: 'Abertura' }), simples())));
    expect(lidos.map((l) => l.linhas.map((x) => x.abertura))).toStrictEqual([
      [true, true],
      [false, false],
    ]);
  });
});

describe('lerLancamentos: filtro por prefixo de conta', () => {
  const xml = saft(
    diario(
      'X',
      transacao(
        { id: 'T1' },
        debito('1211', '3.00'),
        credito('2111', '1.00'),
        credito('1311', '2.00'),
      ),
      transacao({ id: 'T2' }, debito('6241', '1.00'), credito('2211', '1.00')),
      transacao({ id: 'T3' }, debito('2111', '1.00'), credito('121', '1.00')),
    ),
  );

  it('só devolve as linhas das contas pedidas', async () => {
    const lidos = await ler(xml, { prefixos: ['12'] });
    expect(lidos.map((l) => [l.id, l.linhas.map((x) => x.conta)])).toStrictEqual([
      ['T1', ['1211']],
      ['T3', ['121']],
    ]);
  });

  it('com vários prefixos, basta um', async () => {
    const lidos = await ler(xml, { prefixos: ['13', '62'] });
    expect(lidos.map((l) => [l.id, l.linhas.map((x) => x.conta)])).toStrictEqual([
      ['T1', ['1311']],
      ['T2', ['6241']],
    ]);
  });

  it('um lançamento sem linhas pedidas não sai', async () => {
    expect(await ler(xml, { prefixos: ['9'] })).toStrictEqual([]);
  });

  it('sem prefixos (ou com a lista vazia), saem todas as linhas', async () => {
    const semFiltro = await ler(xml);
    expect(semFiltro.map((l) => l.linhas.length)).toStrictEqual([3, 2, 2]);
    expect(await ler(xml, { prefixos: [] })).toStrictEqual(semFiltro);
  });
});

describe('compararLinhasDeLancamento: a ordem da app', () => {
  const chave = (
    [ano, mes, dia]: [number, number, number],
    periodo: number,
    id: string,
    recordId: string,
  ): LinhaComLancamento => ({
    lancamento: { data: criarDataCivil(ano, mes, dia), periodo, id },
    linha: { recordId },
  });

  it('ordena pela data, depois o período, o TransactionID (como texto) e o RecordID (como número)', () => {
    const ordenadas = [
      chave([2025, 1, 1], 0, 'A', '1'),
      chave([2025, 1, 1], 1, 'A', '1'),
      chave([2025, 1, 1], 1, 'B10', '1'),
      chave([2025, 1, 1], 1, 'B9', '2'),
      chave([2025, 1, 1], 1, 'B9', '10'),
      chave([2025, 1, 2], 1, 'A', '1'),
      chave([2025, 12, 31], 12, 'Z', '1'),
      chave([2025, 12, 31], 13, 'A', '1'),
    ];
    const baralhadas = [4, 7, 0, 3, 6, 1, 5, 2].flatMap((i) => ordenadas[i] ?? []);
    expect(baralhadas.sort(compararLinhasDeLancamento)).toStrictEqual(ordenadas);
  });

  it('o RecordID que não é um número conta como 0, como na app', () => {
    const a = chave([2025, 1, 1], 1, 'A', 'x');
    expect(compararLinhasDeLancamento(a, chave([2025, 1, 1], 1, 'A', '1'))).toBeLessThan(0);
    expect(compararLinhasDeLancamento(a, chave([2025, 1, 1], 1, 'A', ''))).toBe(0);
  });

  it('ordena as linhas lidas de um SAF-T, juntando os lançamentos', async () => {
    const lidos = await ler(
      saft(
        diario(
          'X',
          transacao(
            { id: 'T2', data: '2025-01-05', periodo: '1' },
            debito('1211', '1.00', { record: '2' }),
            credito('2111', '1.00', { record: '1' }),
          ),
          transacao(
            { id: 'T1', data: '2025-01-05', periodo: '1' },
            debito('1211', '2.00', { record: '1' }),
            credito('2111', '2.00', { record: '2' }),
          ),
        ),
      ),
      { prefixos: ['12'] },
    );
    const linhas = lidos
      .flatMap((lancamento) => lancamento.linhas.map((l) => ({ lancamento, linha: l })))
      .sort(compararLinhasDeLancamento);
    expect(linhas.map((x) => [x.lancamento.id, x.linha.valor])).toStrictEqual([
      ['T1', 200],
      ['T2', 100],
    ]);
  });
});

describe('lerLancamentos: erros', () => {
  const linhaDe = (xml: string, texto: string) =>
    xml.split('\n').findIndex((l) => l.includes(texto)) + 1;

  it('um valor que não é um valor dá erro, com o campo, a conta e a linha, sem o valor', async () => {
    const xml = saft(diario('X', transacao({}, debito('1211', '12,34'), credito('2111', '12.34'))));
    const erro: unknown = await ler(xml).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroSaft);
    expect((erro as Error).message).toBe(
      `O SAF-T tem um valor inválido em DebitAmount (conta 1211, linha ${linhaDe(xml, '<DebitLine>')}).`,
    );
    expect((erro as Error).message).not.toContain('12,34');
  });

  it.each(['', 'três', '1.5', '-1'])(
    'um Period que não é um número inteiro («%s») dá erro, com a linha do lançamento',
    async (periodo) => {
      const xml = saft(diario('X', simples({ periodo })));
      await expect(ler(xml)).rejects.toThrow(
        new ErroSaft(
          `O SAF-T tem um valor inválido em Period (lançamento da linha ${linhaDe(xml, '<Transaction>')}).`,
        ),
      );
    },
  );

  it.each(['', 'ontem', '2025-02-30', '2025-16-01'])(
    'uma TransactionDate que não é uma data («%s») dá erro, com a linha do lançamento',
    async (data) => {
      const xml = saft(diario('X', simples({ data })));
      await expect(ler(xml)).rejects.toThrow(
        new ErroSaft(
          `O SAF-T tem um valor inválido em TransactionDate (lançamento da linha ${linhaDe(xml, '<Transaction>')}).`,
        ),
      );
    },
  );

  it('o erro de uma data impossível não leva o valor lido, nem na causa', async () => {
    const erro: unknown = await ler(saft(diario('X', simples({ data: '2025-02-30' })))).catch(
      (e: unknown) => e,
    );
    expect(erro).toBeInstanceOf(ErroSaft);
    expect((erro as Error).cause).toBeUndefined();
    expect((erro as Error).message).not.toContain('2025');
  });

  it('recusa o SAF-T de faturação, antes de devolver lançamentos', async () => {
    const lidos: Lancamento[] = [];
    const xml = saft(diario('X', simples()), {
      cabecalho: '<TaxAccountingBasis>F</TaxAccountingBasis>',
    });
    await expect(async () => {
      for await (const l of lerLancamentos(aosBocados(new TextEncoder().encode(xml)))) {
        lidos.push(l);
      }
    }).rejects.toThrow(new ErroSaft('É preciso o SAF-T de contabilidade, não o de faturação.'));
    expect(lidos).toStrictEqual([]);
  });

  it('sem TaxAccountingBasis, recusa o SAF-T sem GeneralLedgerEntries', async () => {
    await expect(ler(saft('', { cabecalho: '', lancamentos: false }))).rejects.toThrow(
      new ErroSaft('É preciso o SAF-T de contabilidade, não o de faturação.'),
    );
    expect(await ler(saft(diario('X', simples()), { cabecalho: '' }))).toHaveLength(1);
  });

  it('com TaxAccountingBasis C, aceita o SAF-T sem GeneralLedgerEntries', async () => {
    expect(await ler(saft('', { lancamentos: false }))).toStrictEqual([]);
  });

  it('um XML mal formado dá erro em português, com a linha', async () => {
    await expect(ler(saft(diario('X', simples())).replace('</Lines>', ''))).rejects.toThrow(
      /^O ficheiro não é um XML válido \(linha \d+\)\.$/,
    );
  });

  it('o erro de XML mal formado não leva o que veio do ficheiro, nem na causa', async () => {
    // Um descritivo com um «<» por escapar passa a ser lido como um elemento com esse nome.
    const xml = saft(diario('X', simples({ descricao: 'Pago a <Inventada Lda' })));
    const erro: unknown = await ler(xml).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroSaft);
    expect((erro as Error).cause).toBeUndefined();
    expect((erro as Error).message).not.toContain('Inventada');
  });

  it('recusa um ficheiro UTF-8 com bytes que não são UTF-8', async () => {
    const [antes, depois] = saft(diario('X', simples({ descricao: 'Caf#' }))).split('#');
    const encoder = new TextEncoder();
    const bytes = new Uint8Array([
      ...encoder.encode(antes ?? ''),
      0xe9,
      ...encoder.encode(depois ?? ''),
    ]);
    await expect(ler(bytes)).rejects.toBeInstanceOf(ErroSaft);
  });
});

describe('lerLancamentos: aos bocados', () => {
  it('devolve cada lançamento logo que acaba, sem esperar pelo fim do ficheiro', async () => {
    const xml = saft(diario('X', simples({ id: 'T1' }), simples({ id: 'T2' })));
    const corte = xml.indexOf('</Transaction>') + '</Transaction>'.length;
    const erro = new Error('disco');
    async function* fonte(): AsyncGenerator<Uint8Array> {
      yield new TextEncoder().encode(xml.slice(0, corte));
      await Promise.resolve();
      throw erro;
    }
    const lidos: string[] = [];
    await expect(async () => {
      for await (const lancamento of lerLancamentos(fonte())) lidos.push(lancamento.id);
    }).rejects.toBe(erro);
    expect(lidos).toStrictEqual(['T1']);
  });

  // Uma fonte que entrega o ficheiro inteiro num só Uint8Array (por exemplo, um readFile).
  async function* numSoBloco(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
    await Promise.resolve();
    yield bytes;
  }

  /** Um SAF-T com muitos lançamentos (mais de 1 MB), para passar de vários bocados do parser. */
  const muitos = (descricao = 'Lançamento fictício') =>
    saft(
      diario('X', ...Array.from({ length: 2000 }, (_, i) => simples({ id: `T${i}`, descricao }))),
    );

  it('com o ficheiro inteiro num só bloco, o primeiro lançamento sai antes de se ler o fim', async () => {
    // O fim está mal formado: só se dá pelo erro depois de ler o ficheiro todo. Se o bloco fosse
    // todo de uma vez para o parser, os 2000 lançamentos ficavam juntos e o erro saía antes deles.
    const xml = muitos().replace(/<\/Journal>(?![\s\S]*<\/Journal>)/, '</Jornal>');
    const lidos: string[] = [];
    await expect(async () => {
      for await (const lancamento of lerLancamentos(numSoBloco(new TextEncoder().encode(xml)))) {
        lidos.push(lancamento.id);
      }
    }).rejects.toBeInstanceOf(ErroSaft);
    expect(lidos[0]).toBe('T0');
    expect(lidos.length).toBeLessThan(2000);
  });

  it('num só bloco, os caracteres de vários bytes cortados entre bocados leem-se bem', async () => {
    // Mais de metade dos bytes são de emojis (4 bytes, um par de surrogates no texto): a maior parte
    // dos cortes entre bocados cai a meio de um carácter.
    const descricao = `Café ação ${'😀'.repeat(200)}`;
    const xml = muitos(descricao);
    const bytes = new TextEncoder().encode(xml);
    const lidos = await todos(lerLancamentos(numSoBloco(bytes)));
    expect(lidos).toHaveLength(2000);
    expect(lidos).toStrictEqual(await ler(bytes, {}, 4096));
    expect(new Set(lidos.map((l) => l.descricao))).toStrictEqual(new Set([descricao]));
  });
});

describe('R9: em cada lançamento, débito = crédito', () => {
  /** Cêntimos escritos como no SAF-T, com ou sem os zeros dos cêntimos. */
  function texto(valor: number, forma: 'normal' | 'curta' | 'longa'): string {
    const euros = Math.trunc(valor / 100);
    const centimos = String(valor % 100).padStart(2, '0');
    if (forma === 'longa') return `${euros}.${centimos}0`;
    if (forma === 'curta') return `${euros}.${centimos.replace(/0+$/, '')}`;
    return `${euros}.${centimos}`;
  }

  const lancamentoGerado = fc.record({
    debitos: fc.array(fc.integer({ min: 0, max: 1_000_000_000 }), { minLength: 1, maxLength: 5 }),
    // Os créditos são os débitos ao contrário, ou um só crédito com o total.
    juntarCreditos: fc.boolean(),
    creditosPrimeiro: fc.boolean(),
    forma: fc.constantFrom('normal' as const, 'curta' as const, 'longa' as const),
  });

  it('R9: num SAF-T gerado equilibrado, cada lançamento lido tem Σ débitos = Σ créditos', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(lancamentoGerado, { minLength: 1, maxLength: 6 }),
        fc.integer({ min: 1, max: 64 }),
        async (gerados, tamanho) => {
          const transacoes = gerados.map((gerado, i) => {
            const { debitos, juntarCreditos, creditosPrimeiro, forma } = gerado;
            const total = debitos.reduce((a, b) => a + b, 0);
            const creditos = juntarCreditos ? [total] : [...debitos].reverse();
            const d = debitos.map((v, j) => debito(`12${j}`, texto(v, forma), { record: `${j}` }));
            const c = creditos.map((v, j) =>
              credito(`21${j}`, texto(v, forma), { record: `${50 + j}` }),
            );
            return transacao({ id: `T${i}` }, ...(creditosPrimeiro ? [...c, ...d] : [...d, ...c]));
          });
          const lidos = await ler(saft(diario('X', ...transacoes)), {}, tamanho);
          expect(lidos).toHaveLength(gerados.length);
          for (const [i, lancamento] of lidos.entries()) {
            const soma = (lado: 'D' | 'C') =>
              lancamento.linhas.filter((l) => l.lado === lado).reduce((a, l) => a + l.valor, 0);
            expect(soma('D')).toBe(soma('C'));
            expect(soma('D')).toBe(gerados[i]?.debitos.reduce((a, b) => a + b, 0));
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe('lerLancamentos: ficheiros grandes', () => {
  // Corre num processo à parte com pouca memória (32 MB para os objetos do JavaScript): o SAF-T
  // gerado tem mais de 100 MB e dá 100 000 lançamentos, que juntos não cabem nessa memória. Só passa
  // se o ficheiro for lido aos bocados e cada lançamento sair antes do seguinte. Guarda-se um
  // lançamento em cada 50, como quem junta as linhas de uma conta: os textos guardados não podem
  // prender os bocados do ficheiro de onde vieram. É gerado enquanto se lê, sem ficar inteiro na
  // memória nem no disco.
  const GERAR_E_LER = `
    const { lerLancamentos } = await import(process.argv[1]);
    const LANCAMENTOS = 100000;
    const enchimento = 'x'.repeat(300);
    async function* gerar() {
      const codificador = new TextEncoder();
      yield codificador.encode('<?xml version="1.0" encoding="UTF-8"?>\\n<AuditFile xmlns="${NAMESPACE}">\\n<Header>\\n<TaxAccountingBasis>C</TaxAccountingBasis>\\n</Header>\\n<GeneralLedgerEntries>\\n<Journal>\\n<JournalID>X</JournalID>\\n');
      for (let i = 0; i < LANCAMENTOS; i += 100) {
        let texto = '';
        for (let j = i; j < i + 100; j++) {
          texto += '<Transaction>\\n<TransactionID>T ' + j + '</TransactionID>\\n<Period>1</Period>\\n<TransactionDate>2025-01-15</TransactionDate>\\n<Description>L ' + j + ' ' + enchimento + '</Description>\\n<DocArchivalNumber>D ' + j + '</DocArchivalNumber>\\n<Lines>\\n<DebitLine>\\n<RecordID>1</RecordID>\\n<AccountID>1211</AccountID>\\n<Description>D ' + j + ' ' + enchimento + '</Description>\\n<DebitAmount>' + j + '.01</DebitAmount>\\n</DebitLine>\\n<CreditLine>\\n<RecordID>2</RecordID>\\n<AccountID>2111</AccountID>\\n<Description>C ' + j + ' ' + enchimento + '</Description>\\n<CreditAmount>' + j + '.01</CreditAmount>\\n</CreditLine>\\n</Lines>\\n</Transaction>\\n';
        }
        yield codificador.encode(texto);
      }
      yield codificador.encode('</Journal>\\n</GeneralLedgerEntries>\\n</AuditFile>\\n');
    }
    let lancamentos = 0;
    let soma = 0;
    const guardados = [];
    for await (const lancamento of lerLancamentos(gerar())) {
      if (lancamentos % 50 === 0) guardados.push(lancamento);
      lancamentos += 1;
      soma += lancamento.linhas[0].valor;
    }
    console.log(JSON.stringify({ lancamentos, soma, guardados: guardados.length }));
  `;

  it('lê 100 000 lançamentos de um SAF-T gerado sem os juntar na memória', async () => {
    const modulo = pathToFileURL(join(import.meta.dirname, 'ler-lancamentos.ts')).href;
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--max-old-space-size=32', '--input-type=module', '--eval', GERAR_E_LER, modulo],
      { cwd: import.meta.dirname },
    );
    // Soma dos débitos: j + 0,01 € para j de 0 a 99 999, em cêntimos.
    const soma = ((99_999 * 100_000) / 2) * 100 + 100_000;
    expect(JSON.parse(stdout)).toStrictEqual({ lancamentos: 100_000, soma, guardados: 2000 });
  }, 60_000);
});

describe('os lançamentos lidos servem ao domínio (#89)', () => {
  it('as linhas e o saldo da conta 12 calculam-se a partir do que o leitor devolve', async () => {
    const lidos = await ler(
      saft(
        diario(
          'BCO',
          transacao(
            { id: 'T0', data: '2025-01-01', periodo: '0', descricao: 'Abertura' },
            debito('1211', '50.00', { record: '1' }),
            credito('2111', '50.00', { record: '2' }),
          ),
          transacao(
            { id: 'T2', data: '2025-01-09', periodo: '1', documento: 'DOC 2' },
            credito('1211', '3.00', { record: '1' }),
            debito('2211', '3.00', { record: '2' }),
          ),
          transacao(
            { id: 'T1', data: '2025-01-05', periodo: '1', documento: 'DOC 1' },
            debito('1211', '12.50', { record: '1' }),
            credito('2111', '12.50', { record: '2' }),
          ),
        ),
      ),
      { prefixos: ['12'] },
    );
    const ano = { inicio: criarDataCivil(2025, 1, 1), fim: criarDataCivil(2025, 12, 31) };
    expect(
      linhasDaConta(lidos, '1211', ano).map((l) => [l.lancamento, l.numeroDocumento, l.valor]),
    ).toStrictEqual([
      ['T1', 'DOC 1', 1250],
      ['T2', 'DOC 2', -300],
    ]);
    const conta = { id: '1211', saldoAbertura: cents(100) };
    expect(saldoContabilidadeEm(conta, lidos, criarDataCivil(2025, 1, 5))).toBe(cents(6350));
  });
});
