import { cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { criarAleatorio } from './aleatorio.ts';
import { data } from './datas.ts';
import type { ExtratoFicticio, MovimentoFicticio } from './extratos.ts';
import { gerarGabinetes } from './gabinetes.ts';
import { BANCOS } from './identificadores.ts';
import { desenhoDe, TITULO_SEM_BANCO } from './paginas-layouts.ts';
import {
  LARGURA_PAGINA,
  LAYOUTS_EXTRATO,
  MAXIMO_MONTANTE_NA_PAGINA,
  paginasDoExtrato,
  type LayoutExtrato,
  type PaginaFicticia,
  type PalavraFicticia,
} from './paginas.ts';

const LAYOUTS = LAYOUTS_EXTRATO;

/** Os layouts com os títulos e a ordem das colunas dos extratos dos bancos (#184), sem o banco. */
const DOS_BANCOS = LAYOUTS.filter((layout) => !desenhoDe(layout).comBanco);

/** A primeira linha de cada página: o banco, nos layouts do #63; nos do #184, sem o nome dele. */
const primeiraLinha = (layout: LayoutExtrato): string =>
  desenhoDe(layout).comBanco ? conta.banco.nome : TITULO_SEM_BANCO;

const conta = gerarGabinetes(criarAleatorio(7))[0]!.empresas[0]!.contas[0]!;

/** Monta um extrato coerente à mão: o saldo de cada movimento é o anterior mais o valor. */
function extratoDe(saldoInicial: number, valores: readonly number[]): ExtratoFicticio {
  let saldo = saldoInicial;
  const movimentos: MovimentoFicticio[] = valores.map((valor, i) => {
    saldo += valor;
    return {
      dataLancamento: data(2026, 3, 1 + (i % 28)),
      dataValor: data(2026, 3, 1 + (i % 28)),
      valor: cents(valor),
      descritivo: valor < 0 ? `PAGAMENTO SERVICOS ${i}` : `TRANSFERENCIA RECEBIDA ${i}`,
      tipo: valor < 0 ? 'pagamento-servicos' : 'transferencia-recebida',
      saldo: cents(saldo),
    };
  });
  return {
    conta,
    inicio: data(2026, 3, 1),
    fim: data(2026, 3, 31),
    saldoInicial: cents(saldoInicial),
    saldoFinal: cents(saldo),
    movimentos,
  };
}

const VALORES = [-1234, 500_000, -123_456_78, 5, -99, 1_234_567, -250_000, 7];
const extrato = extratoDe(100_050, VALORES);

/** A leitura: agrupa as palavras em linhas pela caixa (mesmo y0), da esquerda para a direita. */
function linhasDe(pagina: PaginaFicticia): PalavraFicticia[][] {
  const porY = new Map<number, PalavraFicticia[]>();
  for (const palavra of pagina.palavras) {
    porY.set(palavra.caixa.y0, [...(porY.get(palavra.caixa.y0) ?? []), palavra]);
  }
  return [...porY.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, palavras]) => palavras.toSorted((a, b) => a.caixa.x0 - b.caixa.x0));
}

const texto = (linha: readonly PalavraFicticia[]): string => linha.map((p) => p.texto).join(' ');

/** Os montantes à portuguesa, lidos como cêntimos (só texto e inteiros). */
function lerMontante(t: string): number {
  const m = /^(-)?(\d{1,3}(?:\.\d{3})*),(\d{2})$/.exec(t);
  if (!m) throw new Error(`Montante mal formado: ${t}`);
  const valor = Number.parseInt(`${m[2]!.replaceAll('.', '')}${m[3]!}`, 10);
  return m[1] ? -valor : valor;
}

const ehData = (t: string): boolean => /^\d{2}-\d{2}(-\d{4})?$/.test(t);

function linhasDeMovimento(paginas: readonly PaginaFicticia[]): PalavraFicticia[][] {
  return paginas.flatMap(linhasDe).filter((l) => ehData(l[0]!.texto) && l.length > 3);
}

function linhaCom(pagina: PaginaFicticia, primeira: string): PalavraFicticia[] {
  const linha = linhasDe(pagina).find((l) => texto(l).startsWith(primeira));
  if (!linha) throw new Error(`Sem linha «${primeira}»`);
  return linha;
}

/** A linha dos títulos das colunas: a primeira que começa por «Data». */
function titulosDe(pagina: PaginaFicticia): string {
  const linha = linhasDe(pagina)
    .map(texto)
    .find((l) => l.startsWith('Data'));
  if (!linha) throw new Error('Sem a linha dos títulos');
  return linha;
}

/** O x1 direito de uma coluna, lido do título (como um leitor o faria). */
function direitaDoTitulo(pagina: PaginaFicticia, titulo: string): number {
  const palavra = pagina.palavras.find((p) => p.texto === titulo);
  if (!palavra) throw new Error(`Sem título ${titulo}`);
  return palavra.caixa.x1;
}

const valorDaPalavra = (p: PalavraFicticia | undefined): number =>
  p ? lerMontante(p.texto) : Number.NaN;

describe('paginasDoExtrato: cabeçalho e rodapé', () => {
  it.each(LAYOUTS)('layout %s: banco, IBAN, período, saldo anterior e saldo final', (layout) => {
    const paginas = paginasDoExtrato(criarAleatorio(1), extrato, { layout });
    expect(paginas).toHaveLength(1);
    const linhas = linhasDe(paginas[0]!).map(texto);
    expect(linhas[0]).toBe(primeiraLinha(layout));
    expect(linhas).toContain(`IBAN ${conta.iban}`);
    expect(linhas.some((l) => l.startsWith('Período 01-03-2026 a 31-03-2026'))).toBe(true);
    expect(linhas.some((l) => l.startsWith('SALDO ANTERIOR 1.000,50'))).toBe(true);
    const ultima = linhasDe(paginas[0]!).at(-1)!;
    expect(texto(ultima.slice(0, 2))).toBe('SALDO FINAL');
    expect(valorDaPalavra(ultima.at(-1))).toBe(extrato.saldoFinal);
  });

  it('a linha de títulos depende do layout', () => {
    const duas = paginasDoExtrato(criarAleatorio(1), extrato, { layout: 'debito-credito' });
    const uma = paginasDoExtrato(criarAleatorio(1), extrato, { layout: 'coluna-com-sinal' });
    const titulos = (p: PaginaFicticia) =>
      linhasDe(p)
        .map(texto)
        .find((l) => l.startsWith('Data'));
    expect(titulos(duas[0]!)).toBe('Data Mov. Data Valor Descritivo Débito Crédito Saldo');
    expect(titulos(uma[0]!)).toBe('Data Mov. Data Valor Descritivo Montante Saldo');
  });

  it('um extrato sem movimentos dá uma página com o saldo anterior e o final', () => {
    const vazio = extratoDe(4200, []);
    const [pagina] = paginasDoExtrato(criarAleatorio(1), vazio, { layout: 'sufixo-dc' });
    expect(linhasDe(pagina!).map(texto)).toContain('SALDO FINAL 42,00');
  });
});

describe('paginasDoExtrato: montantes por layout', () => {
  it('debito-credito: saídas no Débito, entradas no Crédito, cada uma à direita da sua coluna', () => {
    const [pagina] = paginasDoExtrato(criarAleatorio(1), extrato, { layout: 'debito-credito' });
    const debito = direitaDoTitulo(pagina!, 'Débito');
    const credito = direitaDoTitulo(pagina!, 'Crédito');
    const saldo = direitaDoTitulo(pagina!, 'Saldo');
    const linhas = linhasDeMovimento([pagina!]);
    expect(linhas).toHaveLength(VALORES.length);
    linhas.forEach((linha, i) => {
      const valor = VALORES[i]!;
      const montante = linha.at(-2)!;
      expect(montante.caixa.x1).toBe(valor < 0 ? debito : credito);
      expect(lerMontante(montante.texto)).toBe(Math.abs(valor));
      expect(linha.at(-1)!.caixa.x1).toBe(saldo);
      expect(lerMontante(linha.at(-1)!.texto)).toBe(extrato.movimentos[i]!.saldo);
    });
  });

  it('coluna-com-sinal: «-12,34» nas saídas e sem sinal nas entradas', () => {
    const [pagina] = paginasDoExtrato(criarAleatorio(1), extrato, { layout: 'coluna-com-sinal' });
    const coluna = direitaDoTitulo(pagina!, 'Montante');
    linhasDeMovimento([pagina!]).forEach((linha, i) => {
      const montante = linha.at(-2)!;
      expect(montante.caixa.x1).toBe(coluna);
      expect(lerMontante(montante.texto)).toBe(VALORES[i]);
      expect(montante.texto.startsWith('-')).toBe(VALORES[i]! < 0);
    });
  });

  it('sufixo-dc: «12,34 D» sai e «12,34 C» entra, alinhado à direita', () => {
    const [pagina] = paginasDoExtrato(criarAleatorio(1), extrato, { layout: 'sufixo-dc' });
    const coluna = direitaDoTitulo(pagina!, 'Montante');
    linhasDeMovimento([pagina!]).forEach((linha, i) => {
      const [valor, letra] = linha.slice(-3, -1);
      expect(letra!.caixa.x1).toBe(coluna);
      expect(letra!.texto).toBe(VALORES[i]! < 0 ? 'D' : 'C');
      expect(lerMontante(valor!.texto)).toBe(Math.abs(VALORES[i]!));
    });
  });

  it('formata os milhares com ponto e as centenas de cêntimos com zeros à esquerda', () => {
    const [pagina] = paginasDoExtrato(criarAleatorio(1), extrato, { layout: 'coluna-com-sinal' });
    const montantes = linhasDeMovimento([pagina!]).map((l) => l.at(-2)!.texto);
    expect(montantes).toEqual([
      '-12,34',
      '5.000,00',
      '-123.456,78',
      '0,05',
      '-0,99',
      '12.345,67',
      '-2.500,00',
      '0,07',
    ]);
  });

  it('saldos negativos levam «-»', () => {
    const negativo = extratoDe(1000, [-5000, 300]);
    const [pagina] = paginasDoExtrato(criarAleatorio(1), negativo, { layout: 'debito-credito' });
    const saldos = linhasDeMovimento([pagina!]).map((l) => l.at(-1)!.texto);
    expect(saldos).toEqual(['-40,00', '-37,00']);
  });

  it('datas-curtas: nenhuma data dos movimentos tem ano; nos outros, todas têm', () => {
    const curtas = paginasDoExtrato(criarAleatorio(1), extrato, { layout: 'datas-curtas' });
    for (const linha of linhasDeMovimento(curtas)) {
      expect(linha[0]!.texto).toMatch(/^\d{2}-\d{2}$/);
      expect(linha[1]!.texto).toMatch(/^\d{2}-\d{2}$/);
    }
    const [longas] = paginasDoExtrato(criarAleatorio(1), extrato, { layout: 'debito-credito' });
    expect(
      linhasDeMovimento([longas!])[0]!
        .slice(0, 2)
        .map((p) => p.texto),
    ).toEqual(['01-03-2026', '01-03-2026']);
  });

  it('o descritivo fica entre as datas e os montantes, palavra a palavra', () => {
    const [pagina] = paginasDoExtrato(criarAleatorio(1), extrato, { layout: 'debito-credito' });
    const linha = linhasDeMovimento([pagina!])[0]!;
    expect(texto(linha.slice(2, -2))).toBe('PAGAMENTO SERVICOS 0');
  });
});

/** A última palavra `titulo` da linha dos títulos («Valor» pode estar também em «Data Valor»). */
function ultimoTitulo(pagina: PaginaFicticia, titulo: string): PalavraFicticia {
  const linha = linhasDe(pagina).find((l) => l[0]?.texto === 'Data');
  const palavra = linha?.findLast((p) => p.texto === titulo);
  if (!palavra) throw new Error(`Sem título ${titulo}`);
  return palavra;
}

describe('paginasDoExtrato: os títulos e a ordem das colunas dos bancos (#184)', () => {
  it.each<[LayoutExtrato, string]>([
    ['debito-credito', 'Data Mov. Data Valor Descritivo Débito Crédito Saldo'],
    ['moeda-valor-saldo', 'Data Data Descrição do movimento Moeda Valor Saldo'],
    ['valor-saldo-contabilistico', 'Data Mov. Data Valor Descrição Valor Saldo Contabilístico'],
    ['montante-saldo-moeda', 'Data Data Valor Descrição Montante Saldo Moeda'],
    ['montante-saldo-texto', 'Data Data Valor Descrição Montante Saldo Observações'],
    ['debito-credito-valor', 'Data Mov. Descritivo Débito Crédito Valor'],
  ])('%s: «%s»', (layout, titulos) => {
    const paginas = paginasDoExtrato(criarAleatorio(1), extrato, {
      layout,
      movimentosPorPagina: 3,
    });
    expect(paginas.length).toBeGreaterThan(1);
    for (const pagina of paginas) expect(titulosDe(pagina)).toBe(titulos);
  });

  it.each(DOS_BANCOS)('%s: sem o nome de nenhum banco na página', (layout) => {
    const paginas = paginasDoExtrato(criarAleatorio(1), extrato, {
      layout,
      movimentosPorPagina: 3,
    });
    const tudo = paginas.flatMap((p) => p.palavras.map((w) => w.texto)).join(' ');
    for (const banco of BANCOS) expect(tudo).not.toContain(banco.nome);
  });

  it('moeda-valor-saldo: «EUR» na Moeda, o valor com sinal no Valor e o saldo no Saldo', () => {
    const [pagina] = paginasDoExtrato(criarAleatorio(1), extrato, { layout: 'moeda-valor-saldo' });
    const linhas = linhasDeMovimento([pagina!]);
    expect(linhas).toHaveLength(VALORES.length);
    linhas.forEach((linha, i) => {
      const [moeda, valor, saldo] = linha.slice(-3);
      expect(moeda!.texto).toBe('EUR');
      expect(moeda!.caixa.x0).toBe(ultimoTitulo(pagina!, 'Moeda').caixa.x0);
      expect(valor!.caixa.x1).toBe(ultimoTitulo(pagina!, 'Valor').caixa.x1);
      expect(lerMontante(valor!.texto)).toBe(VALORES[i]);
      expect(saldo!.caixa.x1).toBe(ultimoTitulo(pagina!, 'Saldo').caixa.x1);
      expect(lerMontante(saldo!.texto)).toBe(extrato.movimentos[i]!.saldo);
    });
  });

  it('valor-saldo-contabilistico: o valor com sinal e o saldo debaixo de «Saldo Contabilístico»', () => {
    const [pagina] = paginasDoExtrato(criarAleatorio(1), extrato, {
      layout: 'valor-saldo-contabilistico',
    });
    linhasDeMovimento([pagina!]).forEach((linha, i) => {
      const [valor, saldo] = linha.slice(-2);
      expect(valor!.caixa.x1).toBe(ultimoTitulo(pagina!, 'Valor').caixa.x1);
      expect(lerMontante(valor!.texto)).toBe(VALORES[i]);
      expect(saldo!.caixa.x1).toBe(ultimoTitulo(pagina!, 'Contabilístico').caixa.x1);
      expect(lerMontante(saldo!.texto)).toBe(extrato.movimentos[i]!.saldo);
    });
  });

  it('montante-saldo-moeda: o montante com sinal, o saldo e, à direita, «EUR»', () => {
    const [pagina] = paginasDoExtrato(criarAleatorio(1), extrato, {
      layout: 'montante-saldo-moeda',
    });
    linhasDeMovimento([pagina!]).forEach((linha, i) => {
      const [montante, saldo, moeda] = linha.slice(-3);
      expect(montante!.caixa.x1).toBe(ultimoTitulo(pagina!, 'Montante').caixa.x1);
      expect(lerMontante(montante!.texto)).toBe(VALORES[i]);
      expect(saldo!.caixa.x1).toBe(ultimoTitulo(pagina!, 'Saldo').caixa.x1);
      expect(lerMontante(saldo!.texto)).toBe(extrato.movimentos[i]!.saldo);
      expect(moeda!.texto).toBe('EUR');
      expect(moeda!.caixa.x0).toBe(ultimoTitulo(pagina!, 'Moeda').caixa.x0);
    });
  });

  it('montante-saldo-texto: o montante, o saldo e um texto sem algarismos nas Observações', () => {
    const [pagina] = paginasDoExtrato(criarAleatorio(1), extrato, {
      layout: 'montante-saldo-texto',
    });
    const observacoes = ultimoTitulo(pagina!, 'Observações').caixa.x0;
    linhasDeMovimento([pagina!]).forEach((linha, i) => {
      const inicio = linha.findIndex((p) => p.caixa.x0 >= observacoes);
      expect(inicio).toBeGreaterThan(0);
      expect(linha[inicio]!.caixa.x0).toBe(observacoes);
      expect(texto(linha.slice(inicio))).toMatch(/^\D+$/);
      const [montante, saldo] = linha.slice(inicio - 2, inicio);
      expect(montante!.caixa.x1).toBe(ultimoTitulo(pagina!, 'Montante').caixa.x1);
      expect(lerMontante(montante!.texto)).toBe(VALORES[i]);
      expect(saldo!.caixa.x1).toBe(ultimoTitulo(pagina!, 'Saldo').caixa.x1);
      expect(lerMontante(saldo!.texto)).toBe(extrato.movimentos[i]!.saldo);
    });
  });

  it('debito-credito-valor: uma só data, o montante no Débito ou no Crédito e o saldo no Valor', () => {
    const [pagina] = paginasDoExtrato(criarAleatorio(1), extrato, {
      layout: 'debito-credito-valor',
    });
    linhasDeMovimento([pagina!]).forEach((linha, i) => {
      const valor = VALORES[i]!;
      expect(linha[0]!.texto).toBe(`${String(1 + i).padStart(2, '0')}-03-2026`);
      expect(ehData(linha[1]!.texto)).toBe(false);
      expect(linha[1]!.caixa.x0).toBe(ultimoTitulo(pagina!, 'Descritivo').caixa.x0);
      const [montante, saldo] = linha.slice(-2);
      const coluna = ultimoTitulo(pagina!, valor < 0 ? 'Débito' : 'Crédito');
      expect(montante!.caixa.x1).toBe(coluna.caixa.x1);
      expect(lerMontante(montante!.texto)).toBe(Math.abs(valor));
      expect(saldo!.caixa.x1).toBe(ultimoTitulo(pagina!, 'Valor').caixa.x1);
      expect(lerMontante(saldo!.texto)).toBe(extrato.movimentos[i]!.saldo);
    });
  });

  it.each(LAYOUTS)('%s: com os maiores montantes, há um espaço entre cada palavra', (layout) => {
    const maior = -MAXIMO_MONTANTE_NA_PAGINA;
    const [pagina] = paginasDoExtrato(criarAleatorio(1), extratoDe(0, [maior]), { layout });
    for (const linha of linhasDe(pagina!)) {
      for (const [i, palavra] of linha.entries()) {
        if (i === 0) continue;
        // Um carácter de largura: com menos, um leitor (ou o OCR) junta as duas palavras.
        expect(palavra.caixa.x0 - linha[i - 1]!.caixa.x1).toBeGreaterThanOrEqual(14);
      }
    }
  });

  it.each(LAYOUTS)('%s: os saldos do cabeçalho e do rodapé ficam na coluna do saldo', (layout) => {
    const [pagina] = paginasDoExtrato(criarAleatorio(1), extrato, { layout });
    const saldo = linhasDeMovimento([pagina!])[0]!.findLast((p) => /\d,\d{2}$/.test(p.texto))!;
    expect(linhaCom(pagina!, 'SALDO ANTERIOR').at(-1)!.caixa.x1).toBe(saldo.caixa.x1);
    expect(linhaCom(pagina!, 'SALDO FINAL').at(-1)!.caixa.x1).toBe(saldo.caixa.x1);
  });
});

describe('paginasDoExtrato: várias páginas e transporte de saldo', () => {
  const longo = extratoDe(
    0,
    Array.from({ length: 11 }, (_, i) => (i % 2 === 0 ? 1000 + i : -(300 + i))),
  );

  it.each(LAYOUTS)(
    'layout %s: A TRANSPORTAR e TRANSPORTE são iguais e são o saldo certo',
    (layout) => {
      const paginas = paginasDoExtrato(criarAleatorio(2), longo, {
        layout,
        movimentosPorPagina: 4,
      });
      expect(paginas.map((p) => p.numero)).toEqual([1, 2, 3]);
      const movimentosPorPagina = paginas.map((p) => linhasDeMovimento([p]).length);
      expect(movimentosPorPagina).toEqual([4, 4, 3]);

      let indice = 0;
      paginas.forEach((pagina, p) => {
        indice += movimentosPorPagina[p]!;
        const ultimo = paginas.length - 1;
        if (p < ultimo) {
          const aTransportar = linhaCom(pagina, 'A TRANSPORTAR');
          expect(valorDaPalavra(aTransportar.at(-1))).toBe(longo.movimentos[indice - 1]!.saldo);
          const transporte = linhaCom(paginas[p + 1]!, 'TRANSPORTE');
          expect(valorDaPalavra(transporte.at(-1))).toBe(valorDaPalavra(aTransportar.at(-1)));
          expect(() => linhaCom(pagina, 'SALDO FINAL')).toThrow();
        } else {
          expect(valorDaPalavra(linhaCom(pagina, 'SALDO FINAL').at(-1))).toBe(longo.saldoFinal);
        }
        if (p > 0) {
          expect(texto(linhasDe(pagina)[0]!)).toBe(primeiraLinha(layout));
          expect(linhasDe(pagina).map(texto)).toContain(titulosDe(paginas[0]!));
        }
      });
      expect(() => linhaCom(paginas[0]!, 'TRANSPORTE')).toThrow();
      expect(() => linhaCom(paginas[1]!, 'SALDO ANTERIOR')).toThrow();
    },
  );

  it('o último saldo da última página é o saldoFinal e o primeiro, o saldo inicial', () => {
    const paginas = paginasDoExtrato(criarAleatorio(2), longo, {
      layout: 'debito-credito',
      movimentosPorPagina: 5,
    });
    expect(valorDaPalavra(linhaCom(paginas[0]!, 'SALDO ANTERIOR').at(-1))).toBe(longo.saldoInicial);
    const ultimas = linhasDeMovimento([paginas.at(-1)!]).at(-1)!;
    expect(valorDaPalavra(ultimas.at(-1))).toBe(longo.saldoFinal);
  });

  it('limita o número de movimentos por página ao que cabe na altura', () => {
    const muitos = extratoDe(
      0,
      Array.from({ length: 120 }, () => 10),
    );
    const paginas = paginasDoExtrato(criarAleatorio(2), muitos, {
      layout: 'sufixo-dc',
      movimentosPorPagina: 1000,
    });
    expect(paginas.length).toBeGreaterThan(1);
    for (const pagina of paginas) {
      for (const palavra of pagina.palavras)
        expect(palavra.caixa.y1).toBeLessThanOrEqual(pagina.altura);
    }
    expect(() =>
      paginasDoExtrato(criarAleatorio(2), muitos, { layout: 'sufixo-dc', movimentosPorPagina: 0 }),
    ).toThrow(RangeError);
  });
});

describe('paginasDoExtrato: caixas e confiança', () => {
  const valores = fc.array(
    fc.integer({ min: -9_999_999_99, max: 9_999_999_99 }).filter((v) => v !== 0),
    {
      maxLength: 30,
    },
  );

  it('todas as caixas estão dentro da página e as palavras vêm pela ordem de leitura', () => {
    fc.assert(
      fc.property(
        fc.integer(),
        fc.constantFrom(...LAYOUTS),
        fc.integer({ min: -9_999_999_99, max: 9_999_999_99 }),
        valores,
        fc.integer({ min: 1, max: 12 }),
        (semente, layout, inicial, lista, porPagina) => {
          const gerado = extratoDe(inicial, lista);
          const paginas = paginasDoExtrato(criarAleatorio(semente), gerado, {
            layout,
            movimentosPorPagina: porPagina,
          });
          for (const pagina of paginas) {
            expect(pagina.largura).toBe(LARGURA_PAGINA);
            let anterior: PalavraFicticia | undefined;
            for (const { caixa, confianca, texto: t } of pagina.palavras) {
              expect(t).not.toMatch(/\s/);
              expect(t).not.toBe('');
              expect(caixa.x0).toBeGreaterThanOrEqual(0);
              expect(caixa.x0).toBeLessThan(caixa.x1);
              expect(caixa.x1).toBeLessThanOrEqual(LARGURA_PAGINA);
              expect(caixa.y0).toBeGreaterThanOrEqual(0);
              expect(caixa.y0).toBeLessThan(caixa.y1);
              expect(caixa.y1).toBeLessThanOrEqual(pagina.altura);
              expect(confianca).toBeGreaterThanOrEqual(0.9);
              expect(confianca).toBeLessThanOrEqual(1);
              if (anterior) {
                const mesmaLinha = anterior.caixa.y0 === caixa.y0;
                expect(
                  mesmaLinha ? caixa.x0 >= anterior.caixa.x1 : caixa.y0 > anterior.caixa.y0,
                ).toBe(true);
              }
              anterior = { texto: t, caixa, confianca };
            }
          }
        },
      ),
    );
  });

  it('o último saldo lido é sempre o saldoFinal, com qualquer divisão em páginas', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...LAYOUTS),
        valores,
        fc.integer({ min: 1, max: 12 }),
        (layout, lista, porPagina) => {
          const gerado = extratoDe(0, lista);
          const paginas = paginasDoExtrato(criarAleatorio(3), gerado, {
            layout,
            movimentosPorPagina: porPagina,
          });
          const ultima = linhasDe(paginas.at(-1)!).at(-1)!;
          expect(texto(ultima.slice(0, 2))).toBe('SALDO FINAL');
          expect(valorDaPalavra(ultima.at(-1))).toBe(gerado.saldoFinal);
          expect(linhasDeMovimento(paginas)).toHaveLength(lista.length);
        },
      ),
    );
  });

  it('é determinista pela semente e as palavras estão congeladas', () => {
    const a = paginasDoExtrato(criarAleatorio(5), extrato, { layout: 'sufixo-dc' });
    const b = paginasDoExtrato(criarAleatorio(5), extrato, { layout: 'sufixo-dc' });
    expect(a).toEqual(b);
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a[0])).toBe(true);
    expect(Object.isFrozen(a[0]!.palavras)).toBe(true);
    expect(Object.isFrozen(a[0]!.palavras[0])).toBe(true);
    expect(Object.isFrozen(a[0]!.palavras[0]!.caixa)).toBe(true);
  });

  it('o descritivo muito comprido é cortado e não sai da sua coluna', () => {
    const comprido = {
      ...extrato,
      movimentos: [{ ...extrato.movimentos[0]!, descritivo: 'X'.repeat(90) }],
    };
    const [pagina] = paginasDoExtrato(criarAleatorio(1), comprido, { layout: 'debito-credito' });
    const linha = linhasDeMovimento([pagina!])[0]!;
    const descritivo = linha[2]!;
    const debito = linha.at(-2)!;
    expect(descritivo.caixa.x1).toBeLessThan(debito.caixa.x0);
  });
});

describe('descritivos com espaços a mais', () => {
  it('não dão palavras vazias nem caixas sem largura, e o espaço a mais conta na posição', () => {
    const base = extratoDe(10_000, [-500]);
    const [movimento] = base.movimentos;
    const comEspacos: ExtratoFicticio = {
      ...base,
      movimentos: [{ ...movimento!, descritivo: ' PAG  SERV   AGUA ' }],
    };
    const palavras = paginasDoExtrato(criarAleatorio(1), comEspacos, {
      layout: 'debito-credito',
    }).flatMap((p) => p.palavras);
    expect(palavras.every((p) => p.texto !== '' && p.caixa.x1 > p.caixa.x0)).toBe(true);
    const pag = palavras.find((p) => p.texto === 'PAG')!;
    const serv = palavras.find((p) => p.texto === 'SERV')!;
    const agua = palavras.find((p) => p.texto === 'AGUA')!;
    const larguraCaracter = (pag.caixa.x1 - pag.caixa.x0) / 3;
    expect(serv.caixa.x0 - pag.caixa.x1).toBe(2 * larguraCaracter);
    expect(agua.caixa.x0 - serv.caixa.x1).toBe(3 * larguraCaracter);
  });
});

describe('montantes grandes (review do #123)', () => {
  it('com o maior saldo que a página aceita, o montante não toca no saldo', () => {
    const grande = extratoDe(MAXIMO_MONTANTE_NA_PAGINA - 100, [100]);
    for (const layout of LAYOUTS) {
      const [pagina] = paginasDoExtrato(criarAleatorio(1), grande, { layout });
      const linha = linhasDe(pagina!).find((l) => l.some((p) => /^1,00/.test(p.texto)))!;
      const montante = linha.find((p) => /^1,00/.test(p.texto))!;
      const saldo = linha.at(-1)!;
      expect(montante.caixa.x1).toBeLessThan(saldo.caixa.x0);
    }
  });

  it('recusa um saldo ou um movimento que não cabe nas colunas da página', () => {
    expect(() =>
      paginasDoExtrato(criarAleatorio(1), extratoDe(MAXIMO_MONTANTE_NA_PAGINA, [100]), {
        layout: 'debito-credito',
      }),
    ).toThrow(RangeError);
    expect(() =>
      paginasDoExtrato(criarAleatorio(1), extratoDe(0, [-(MAXIMO_MONTANTE_NA_PAGINA + 1)]), {
        layout: 'coluna-com-sinal',
      }),
    ).toThrow(RangeError);
  });
});
