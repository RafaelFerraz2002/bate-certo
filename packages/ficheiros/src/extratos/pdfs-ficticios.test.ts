import {
  criarGerador,
  pdfComTexto,
  pdfDigitalizado,
  type DataFicticia,
  type ExtratoFicticio,
  type LayoutExtrato,
  type PaginaFicticia,
} from '@bate-certo/dados-ficticios';
import { verificarExtrato } from '@bate-certo/dominio';
import { describe, expect, it } from 'vitest';

import { lerExtratoDePaginas } from './ler-extrato.ts';
import { escolherModo, extrairTextoDoPdf, temTextoBastante } from './texto-do-pdf.ts';

// Os extratos fictícios em PDF do gerador (#184), nos layouts com os títulos e a ordem das colunas
// dos bancos, lidos pelo extrator do texto (#82) e pelo leitor (#81). O OCR dos digitalizados é do
// teste lento (#83, #185): aqui só se confirma que não têm texto.

/** A semente do `ler-extrato.test.ts`: cada página tem créditos bastantes para a coluna C existir. */
const SEMENTE_COM_CREDITOS = 16;

/** Os seis layouts da tabela do #184: o do #63 e os cinco novos. */
const LAYOUTS: readonly LayoutExtrato[] = [
  'debito-credito',
  'moeda-valor-saldo',
  'valor-saldo-contabilistico',
  'montante-saldo-moeda',
  'montante-saldo-texto',
  'debito-credito-valor',
];

/** Os layouts com uma só coluna de datas: a data-valor lida é a do movimento. */
const SO_COM_UMA_DATA: readonly LayoutExtrato[] = ['debito-credito-valor'];

interface Gerado {
  readonly extrato: ExtratoFicticio;
  readonly paginas: readonly PaginaFicticia[];
}

/**
 * Por omissão, 24 movimentos, 8 por página (como o `varias-paginas` do #81): com esta semente, cada
 * página tem débitos e créditos bastantes para as colunas deles existirem.
 */
function gerar(layout: LayoutExtrato, movimentos = 24, movimentosPorPagina = 8): Gerado {
  const gerador = criarGerador(SEMENTE_COM_CREDITOS);
  const [conta] = gerador.gabinetes()[0]?.empresas[0]?.contas ?? [];
  if (!conta) throw new Error('O gerador devia dar uma conta.');
  const extrato = gerador.extrato(conta, { movimentos });
  return { extrato, paginas: gerador.paginas(extrato, { layout, movimentosPorPagina }) };
}

const dia = ({ ano, mes, dia: d }: DataFicticia) => ({ ano, mes, dia: d });

/** O que o leitor devia dar de cada movimento do extrato gerado. */
function esperados(layout: LayoutExtrato, extrato: ExtratoFicticio) {
  const umaData = SO_COM_UMA_DATA.includes(layout);
  return extrato.movimentos.map((m) => ({
    dataLancamento: dia(m.dataLancamento),
    dataValor: dia(umaData ? m.dataLancamento : m.dataValor),
    valor: Math.abs(m.valor),
    lado: m.valor < 0 ? 'D' : 'C',
    descritivo: m.descritivo.slice(0, 36).trimEnd(),
    saldoLido: m.saldo,
    estado: 'ok',
  }));
}

describe('pdfComTexto, lido pelo extrator do #82 e pelo lerExtratoDePaginas (#184)', () => {
  it.each(LAYOUTS)('%s: dá o extrato gerado, e o extrato bate', async (layout) => {
    const { extrato, paginas } = gerar(layout);
    expect(paginas.length).toBeGreaterThan(1);
    const doPdf = await extrairTextoDoPdf(await pdfComTexto(paginas));
    expect(doPdf).toHaveLength(paginas.length);
    const lido = lerExtratoDePaginas(doPdf);

    expect(
      lido.movimentos.map(
        ({ dataLancamento, dataValor, valor, lado, descritivo, saldoLido, estado }) => ({
          dataLancamento: dia(dataLancamento),
          dataValor: dia(dataValor),
          valor,
          lado,
          descritivo,
          saldoLido,
          estado,
        }),
      ),
    ).toEqual(esperados(layout, extrato));
    expect(lido.saldoInicial?.valor).toBe(extrato.saldoInicial);
    expect(lido.saldoFinal?.valor).toBe(extrato.saldoFinal);
    expect(lido.metadados.iban).toBe(extrato.conta.iban);
    expect(lido.periodo).toEqual({ inicio: dia(extrato.inicio), fim: dia(extrato.fim) });

    const verificacao = verificarExtrato(lido);
    expect(verificacao.saldoFinalBate).toBe(true);
    expect(verificacao.linhasComErro).toEqual([]);
    expect(verificacao.estado).toBe('confere');
  });

  it.each(LAYOUTS)('%s: fica com o texto, sem OCR', async (layout) => {
    const doPdf = await extrairTextoDoPdf(await pdfComTexto(gerar(layout).paginas));
    expect(escolherModo(doPdf).modo).toBe('texto');
  });

  it('um extrato com um só movimento, numa página', async () => {
    const { extrato, paginas } = gerar('montante-saldo-moeda', 1);
    const lido = lerExtratoDePaginas(await extrairTextoDoPdf(await pdfComTexto(paginas)));
    expect(lido.movimentos).toHaveLength(1);
    expect(lido.saldoFinal?.valor).toBe(extrato.saldoFinal);
    expect(verificarExtrato(lido).saldoFinalBate).toBe(true);
  });
});

describe('pdfDigitalizado: só imagens (#184)', { timeout: 60_000 }, () => {
  it.each(LAYOUTS)('%s: o extrator do #82 não encontra texto nenhum', async (layout) => {
    const { paginas } = gerar(layout, 12, 6);
    const doPdf = await extrairTextoDoPdf(await pdfDigitalizado(paginas, { semente: 184 }));
    expect(doPdf).toHaveLength(paginas.length);
    for (const pagina of doPdf) {
      expect(pagina.caracteres).toBe(0);
      expect(pagina.linhas).toEqual([]);
    }
    expect(temTextoBastante(doPdf)).toBe(false);
    expect(escolherModo(doPdf)).toEqual({ modo: 'ocr' });
  });
});
