// Os ficheiros de demonstração (#189, parte 4; apps/api/demonstracao/): leem-se com os leitores do
// Bate Certo e são coerentes entre si e com o guião do LEIA-ME.md. Os números aqui são os do guião:
// se o gerador mudar, o LEIA-ME e este teste mudam com ele.

import { existsSync, readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import {
  extrairTextoDoPdf,
  lerExtratoDoPdf,
  lerLancamentos,
  lerMt940,
  lerSaftContabilidade,
  type Lancamento,
  type Ocr,
} from '@bate-certo/ficheiros';
import { describe, expect, it } from 'vitest';

const PASTA = fileURLToPath(new URL('../demonstracao/', import.meta.url));
const ler = (nome: string): Buffer => readFileSync(PASTA + nome);
const CONTA = '12101';

/** Um OCR que não se pode usar: o PDF com texto tem de se ler só pelo texto. */
const semOcr: Ocr = {
  ocrDaPagina: () => Promise.reject(new Error('O OCR não devia ser preciso.')),
  terminar: () => Promise.resolve(),
};

const bytesDe = (nome: string): Readable => Readable.from([ler(nome)]);

async function lancamentos(): Promise<Lancamento[]> {
  const todos: Lancamento[] = [];
  for await (const lancamento of lerLancamentos(bytesDe('saft-2026.xml'))) todos.push(lancamento);
  return todos;
}

const data = (texto: string): { ano: number; mes: number; dia: number } => {
  const [ano, mes, dia] = texto.split('-').map(Number);
  return { ano: ano as number, mes: mes as number, dia: dia as number };
};
const ate = (a: Lancamento['data'], b: Lancamento['data']): boolean =>
  a.ano * 10_000 + a.mes * 100 + a.dia <= b.ano * 10_000 + b.mes * 100 + b.dia;

/** As linhas da conta 12101 com o valor do R5 (débito menos crédito) e a data do lançamento. */
function linhasDaConta(todos: readonly Lancamento[]): { data: string; valor: number }[] {
  return todos.flatMap((lancamento) =>
    lancamento.linhas
      .filter((linha) => linha.conta === CONTA)
      .map((linha) => ({
        data: `${lancamento.data.ano}-${String(lancamento.data.mes).padStart(2, '0')}-${String(lancamento.data.dia).padStart(2, '0')}`,
        valor: linha.lado === 'D' ? linha.valor : 0 - linha.valor,
      })),
  );
}

describe('ficheiros da demonstração', () => {
  it('o exemplo.json só lista ficheiros que existem, com o campo do pedido certo', () => {
    // A forma é a do exemplo.ts da API (#189, parte 1). Sem conta: o exemplo mostra a sugerida.
    const manifesto = JSON.parse(ler('exemplo.json').toString('utf8')) as {
      ficheiros: { nome: string; campo: string; descricao: string; usarNoExemplo: boolean }[];
      referencia: string;
      conta?: string;
    };
    for (const { nome, campo, descricao } of manifesto.ficheiros) {
      expect(existsSync(PASTA + nome), nome).toBe(true);
      expect(['saft', 'extratos']).toContain(campo);
      expect(descricao.trim()).not.toBe('');
    }
    const noExemplo = manifesto.ficheiros.filter((f) => f.usarNoExemplo).map((f) => f.nome);
    expect(noExemplo).toEqual(['saft-2026.xml', 'extrato-2026-11.pdf']);
    expect(manifesto.referencia).toBe('2026-11-30');
    expect(manifesto.conta).toBeUndefined();
  });

  it('o extrato de novembro diz o mesmo em MT940 e em PDF, e o PDF lê-se só pelo texto', async () => {
    const mt940 = lerMt940(ler('extrato-2026-11-mt940.txt').toString('ascii'));
    const { extrato: pdf, modo } = await lerExtratoDoPdf(
      new Uint8Array(ler('extrato-2026-11.pdf')),
      {
        ocr: semOcr,
      },
    );
    expect(modo).toBe('texto');
    const essencial = (movimentos: typeof mt940.movimentos) =>
      movimentos.map(({ dataLancamento, dataValor, lado, valor, descritivo }) => ({
        dataLancamento,
        dataValor,
        lado,
        valor,
        descritivo,
      }));
    expect(essencial(pdf.movimentos)).toEqual(essencial(mt940.movimentos));
    expect(pdf.movimentos).toHaveLength(17);
    expect(pdf.metadados.iban).toBe(mt940.metadados.iban);
    // O IBAN fictício tem o dígito certo (autorizado em scripts/dados-ficticios.txt): sem aviso.
    expect(mt940.metadados.ibanValido).toBe(true);
    expect(pdf.metadados.ibanValido).toBe(true);
    expect(pdf.periodo).toEqual({ inicio: data('2026-11-01'), fim: data('2026-11-30') });
    expect(mt940.periodo).toEqual(pdf.periodo);
    // Os saldos do guião: 28 778,83 € no início de novembro e 25 479,84 € no fim.
    expect(mt940.saldoInicial?.valor).toBe(2_877_883);
    expect(pdf.saldoInicial).toEqual({ valor: 2_877_883, origem: 'lido' });
    expect(mt940.saldoFinal?.valor).toBe(2_547_984);
    expect(pdf.saldoFinal?.valor).toBe(2_547_984);
    expect(pdf.avisos).toEqual([]);
  });

  it('o extrato de outubro é uma digitalização: não tem texto e precisa do OCR', async () => {
    const paginas = await extrairTextoDoPdf(
      new Uint8Array(ler('extrato-2026-10-digitalizado.pdf')),
    );
    expect(paginas).toHaveLength(1);
    expect(paginas[0]?.caracteres).toBe(0);
    await expect(
      lerExtratoDoPdf(new Uint8Array(ler('extrato-2026-10-digitalizado.pdf')), { ocr: semOcr }),
    ).rejects.toThrow('O OCR não devia ser preciso.');
  });

  it('o SAF-T é da mesma empresa e tem as duas contas bancárias', async () => {
    const saft = await lerSaftContabilidade(bytesDe('saft-2026.xml'));
    expect(saft.cabecalho.empresa).toBe('Sabores da Serra Exemplo, Lda');
    expect(saft.cabecalho.exercicio).toBe(2026);
    const contas = saft.contas.map((c) => c.id);
    expect(contas).toEqual(expect.arrayContaining([CONTA, '12102']));
    // O número da conta da descrição está no IBAN dos extratos (a sugestão da conta usa-o).
    const descricao = saft.contas.find((c) => c.id === CONTA)?.descricao ?? '';
    const iban = lerMt940(ler('extrato-2026-11-mt940.txt').toString('ascii')).metadados.iban ?? '';
    expect(iban).toContain(/\d{10}/.exec(descricao)?.[0]);
  });

  it('os saldos da conta 12101 batem com o guião: o cheque de outubro explica a abertura', async () => {
    const saft = await lerSaftContabilidade(bytesDe('saft-2026.xml'));
    const abertura = saft.contas.find((c) => c.id === CONTA)?.saldoAbertura ?? 0;
    const todos = await lancamentos();
    const saldoEm = (dia: string): number =>
      abertura +
      todos
        .filter((l) => ate(l.data, data(dia)))
        .flatMap((l) => l.linhas.filter((linha) => linha.conta === CONTA))
        .reduce((soma, linha) => soma + (linha.lado === 'D' ? linha.valor : 0 - linha.valor), 0);
    // A 30/09 não há pendentes: a contabilidade é igual ao saldo inicial de outubro do banco.
    expect(saldoEm('2026-09-30')).toBe(3_137_078);
    // A 31/10: o saldo inicial de novembro do banco menos o cheque de 850,00 € por descontar.
    expect(saldoEm('2026-10-31')).toBe(2_877_883 - 85_000);
    // A 30/11: o saldo da contabilidade do mapa do guião.
    expect(saldoEm('2026-11-30')).toBe(2_172_436);
  });

  it('a contabilidade tem os casos do guião, e não tem a comissão de novembro', async () => {
    const linhas = linhasDaConta(await lancamentos());
    const em = (dia: string): number[] => linhas.filter((l) => l.data === dia).map((l) => l.valor);
    expect(em('2026-10-28')).toContain(-85_000); // cheque de outubro, descontado a 06/11
    expect(em('2026-11-10')).toEqual(expect.arrayContaining([-123_000, -161_590, -62_450])); // lote
    expect(em('2026-11-13')).toContain(-124_580); // dígitos trocados (o banco tem 1 254,80)
    expect(em('2026-11-17')).toContain(-56_000); // sinal trocado (o banco tem +560,00)
    expect(em('2026-11-19')).toContain(-8_999); // débito direto…
    expect(em('2026-11-20')).toContain(-8_999); // … lançado duas vezes
    expect(em('2026-11-25')).toContain(-215_000); // cheque por descontar
    expect(em('2026-12-02')).toContain(41_260); // vendas TPA de 27/11, lançadas a 02/12
    const deNovembro = linhas.filter((l) => l.data.startsWith('2026-11'));
    expect(deNovembro.some((l) => l.valor === -780 || l.valor === -31)).toBe(false); // comissão
  });
});
