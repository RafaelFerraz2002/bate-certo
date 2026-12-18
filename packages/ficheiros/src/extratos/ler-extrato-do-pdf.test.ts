import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  criarGerador,
  type OpcoesExtrato,
  type PaginaFicticia,
  type PalavraFicticia,
} from '@bate-certo/dados-ficticios';
import { verificarExtrato, type MovimentoLido } from '@bate-certo/dominio';
import { describe, expect, it } from 'vitest';

import { escreverPdf, type PaginaNoPdf } from '../../testes/pdf-minimo.ts';
import { ErroDatasExtrato } from './datas.ts';
import { ErroExtratoSemMovimentos } from './ler-extrato.ts';
import { desenharPagina, lerExtratoDoPdf, PAGINAS_SEM_TEXTO } from './ler-extrato-do-pdf.ts';
import { agruparEmLinhas, type ItemDeTexto, type PaginaLida } from './linhas.ts';
import { OCR_EXTRATOS, type ImagemDaPagina, type Ocr } from './ocr.ts';
import { comPdf } from './texto-do-pdf.ts';

// PDFs fictícios escritos no teste (testes/pdf-minimo.ts) a partir das páginas do gerador (#63). O
// OCR é a fingir: devolve as páginas do gerador e regista as imagens que recebeu. O OCR a sério, com
// o modelo, está no ocr.lento.test.ts.

const REFERENCIA = join(import.meta.dirname, 'referencia');
const SEMENTE_COM_CREDITOS = 16;
const PAGINA = { largura: 1656, altura: 2339 } as const;

function paginasDoGerador(
  extrato: OpcoesExtrato = { movimentos: 12 },
  movimentosPorPagina?: number,
): readonly PaginaFicticia[] {
  const gerador = criarGerador(SEMENTE_COM_CREDITOS);
  const [conta] = gerador.gabinetes()[0]?.empresas[0]?.contas ?? [];
  if (!conta) throw new Error('O gerador devia dar uma conta.');
  return gerador.paginas(gerador.extrato(conta, extrato), {
    layout: 'debito-credito',
    ...(movimentosPorPagina && { movimentosPorPagina }),
  });
}

const itemDe = (p: PalavraFicticia): ItemDeTexto => ({
  texto: p.texto,
  x: p.caixa.x0,
  y: p.caixa.y1,
  altura: p.caixa.y1 - p.caixa.y0,
  largura: p.caixa.x1 - p.caixa.x0,
  confianca: p.confianca * 100,
});

/** As páginas do gerador como o OCR as daria. */
const comoOcr = (paginas: readonly PaginaFicticia[]): PaginaLida[] =>
  paginas.map((p) => ({
    largura: p.largura,
    numero: p.numero,
    linhas: agruparEmLinhas(p.palavras.map(itemDe)),
  }));

const comTexto = (paginas: readonly PaginaFicticia[]): PaginaNoPdf[] =>
  paginas.map((p) => ({
    ...PAGINA,
    palavras: p.palavras.map((w) => ({ texto: w.texto, ...w.caixa })),
  }));

/** Uma digitalização: só uma imagem cinzenta, sem texto. */
const DIGITALIZADA: PaginaNoPdf = {
  ...PAGINA,
  imagem: { cinzento: Uint8Array.from([255, 0, 0, 255]), largura: 2, altura: 2 },
};

/** O OCR a fingir: dá as páginas pedidas, pela ordem, e guarda as imagens recebidas. */
function ocrAFingir(paginas: readonly PaginaLida[]): Ocr & {
  readonly imagens: ImagemDaPagina[];
  readonly numeros: number[];
} {
  const imagens: ImagemDaPagina[] = [];
  const numeros: number[] = [];
  return {
    imagens,
    numeros,
    ocrDaPagina(imagem, numero = 1) {
      imagens.push(imagem);
      numeros.push(numero);
      const pagina = paginas[numero - 1] ?? { largura: imagem.largura, numero, linhas: [] };
      return Promise.resolve({ ...pagina, numero });
    },
    terminar: () => Promise.resolve(),
  };
}

const emJson = (valor: unknown): unknown => JSON.parse(JSON.stringify(valor));
const referencia = (nome: string): unknown =>
  JSON.parse(readFileSync(join(REFERENCIA, `${nome}.json`), 'utf8'));

const PNG = [0x89, 0x50, 0x4e, 0x47];

describe('desenharPagina: a página do PDF em imagem, com o @napi-rs/canvas', () => {
  it.each([1656, 2480])('com %i píxeis de largura, em PNG, na proporção da página', async (l) => {
    const bytes = escreverPdf([DIGITALIZADA]);
    const imagem = await comPdf(bytes, async (d) => desenharPagina(await d.getPage(1), l));
    expect(imagem.largura).toBe(l);
    expect(imagem.altura).toBe(Math.round((l * 2339) / 1656));
    expect([...imagem.png.subarray(0, 4)]).toEqual(PNG);
  });
});

describe('lerExtratoDoPdf: texto, OCR ou texto + OCR', () => {
  it('um PDF com texto bom: fica o texto, sem OCR', async () => {
    const ocr = ocrAFingir([]);
    const leitura = await lerExtratoDoPdf(escreverPdf(comTexto(paginasDoGerador())), { ocr });
    expect(leitura.modo).toBe('texto');
    expect(emJson(leitura.extrato)).toEqual(referencia('debito-credito'));
    expect(ocr.imagens).toEqual([]);
  });

  it('um PDF digitalizado: OCR de cada página, desenhada com 1656 píxeis', async () => {
    const paginas = paginasDoGerador({ movimentos: 24 }, 12);
    expect(paginas).toHaveLength(2);
    const ocr = ocrAFingir(comoOcr(paginas));
    const leitura = await lerExtratoDoPdf(escreverPdf([DIGITALIZADA, DIGITALIZADA]), { ocr });
    expect(leitura.modo).toBe('ocr');
    expect(ocr.numeros).toEqual([1, 2]);
    expect(ocr.imagens.map((i) => i.largura)).toEqual([1656, 1656]);
    // Os movimentos das duas páginas, todos.
    expect(leitura.extrato.movimentos).toHaveLength(24);
    expect(new Set(leitura.extrato.movimentos.map((m) => m.posicao?.pagina))).toEqual(
      new Set([1, 2]),
    );
  });

  it('o texto com perdas (o IBAN não se lê): OCR com 2480 píxeis, e o OCR completa o texto', async () => {
    const paginas = paginasDoGerador();
    // O IBAN do texto perde algarismos (como um PDF com caracteres que o pdf.js não mapeia).
    const semIban = paginas.map((p) => ({
      ...p,
      palavras: p.palavras.map((w) => (/^PT50/.test(w.texto) ? { ...w, texto: 'PT50' } : w)),
    }));
    const ocr = ocrAFingir(comoOcr(paginas));
    const leitura = await lerExtratoDoPdf(escreverPdf(comTexto(semIban)), { ocr });
    expect(leitura.modo).toBe('texto-e-ocr');
    expect(ocr.imagens.map((i) => i.largura)).toEqual([2480]);
    const doTexto = referencia('debito-credito') as { metadados: { iban: string } };
    expect(leitura.extrato.metadados.iban).toBe(doTexto.metadados.iban);
  });

  it('pouco texto numa página (até 50 caracteres): essa página desenha-se com 1656', async () => {
    const paginas = paginasDoGerador();
    const ocr = ocrAFingir(comoOcr(paginas));
    const poucoTexto: PaginaNoPdf = {
      ...DIGITALIZADA,
      palavras: [{ texto: 'x'.repeat(50), x0: 80, x1: 780, y0: 100, y1: 130 }],
    };
    const leitura = await lerExtratoDoPdf(escreverPdf([poucoTexto]), { ocr });
    expect(ocr.imagens.map((i) => i.largura)).toEqual([1656]);
    expect(leitura.modo).toBe('ocr');
  });

  it('sem movimentos no texto nem no OCR: dá o erro do leitor', async () => {
    const ocr = ocrAFingir([]);
    await expect(lerExtratoDoPdf(escreverPdf([DIGITALIZADA]), { ocr })).rejects.toThrow(
      ErroExtratoSemMovimentos,
    );
  });

  it('passa as opções da leitura (o ano por omissão) ao texto e ao OCR', async () => {
    // As datas sem o ano (DD-MM) e sem o período do cabeçalho.
    const semAno = paginasDoGerador().map((p) => ({
      ...p,
      palavras: p.palavras
        .map((w) => ({ ...w, texto: w.texto.replace(/^(\d\d-\d\d)-\d{4}$/, '$1') }))
        .filter((w) => !/\d{4}/.test(w.texto)),
    }));
    const ocr = ocrAFingir(comoOcr(semAno));
    const leitura = await lerExtratoDoPdf(escreverPdf([DIGITALIZADA]), {
      ocr,
      anoPorOmissao: 2026,
    });
    expect(leitura.extrato.movimentos.every((m) => m.dataLancamento.ano === 2026)).toBe(true);
    // Sem o ano por omissão, o erro das datas da leitura do OCR passa a quem chama.
    await expect(
      lerExtratoDoPdf(escreverPdf([DIGITALIZADA]), { ocr: ocrAFingir(comoOcr(semAno)) }),
    ).rejects.toThrow(ErroDatasExtrato);
  });
});

/** O que se compara entre duas leituras dos mesmos movimentos (a posição e a confiança mudam). */
const essencial = (m: MovimentoLido) => ({
  valor: m.valor,
  lado: m.lado,
  saldoLido: m.saldoLido,
  descritivo: m.descritivo,
});

/** Uma página que o OCR lê sem linhas (por exemplo, uma página em branco). */
const semLinhas = (numero: number): PaginaLida => ({ largura: PAGINA.largura, numero, linhas: [] });

/** Uma página digitalizada com `n` caracteres de texto (por exemplo, um rodapé em texto). */
const digitalizadaCom = (n: number): PaginaNoPdf => ({
  ...DIGITALIZADA,
  palavras: [{ texto: 'x'.repeat(n), x0: 80, x1: 80 + 14 * n, y0: 2200, y1: 2230 }],
});

describe('lerExtratoDoPdf: num PDF com texto, as páginas com menos de 50 caracteres vão para OCR (decisão do dono, 2026-12-16)', () => {
  const tresPaginas = (): readonly PaginaFicticia[] => {
    const paginas = paginasDoGerador({ movimentos: 36 }, 12);
    expect(paginas).toHaveLength(3);
    return paginas;
  };

  it('o limiar é o da resolução: 50 caracteres', () => {
    expect(PAGINAS_SEM_TEXTO.caracteres).toBe(OCR_EXTRATOS.caracteresParaMaisResolucao);
    expect(PAGINAS_SEM_TEXTO.caracteres).toBe(50);
  });

  it('texto, digitalizada, texto: só a do meio vai para OCR, e os movimentos ficam pela ordem das páginas', async () => {
    const paginas = tresPaginas();
    const [p1, p2, p3] = comTexto(paginas);
    if (!p1 || !p2 || !p3) throw new Error('O gerador devia dar três páginas.');
    const ocr = ocrAFingir(comoOcr(paginas));
    const leitura = await lerExtratoDoPdf(escreverPdf([p1, DIGITALIZADA, p3]), { ocr });
    expect(ocr.numeros).toEqual([2]);
    expect(ocr.imagens.map((i) => i.largura)).toEqual([1656]);
    expect(leitura.modo).toBe('texto-e-ocr');
    expect(leitura.extrato.movimentos.map((m) => m.posicao?.pagina)).toEqual([
      ...Array<number>(12).fill(1),
      ...Array<number>(12).fill(2),
      ...Array<number>(12).fill(3),
    ]);
    // Os mesmos movimentos do PDF todo em texto, pela mesma ordem; e o extrato bate.
    const todoEmTexto = await lerExtratoDoPdf(escreverPdf(comTexto(paginas)), {
      ocr: ocrAFingir([]),
    });
    expect(leitura.extrato.movimentos.map(essencial)).toEqual(
      todoEmTexto.extrato.movimentos.map(essencial),
    );
    expect(verificarExtrato(leitura.extrato).saldoFinalBate).toBe(true);
  });

  it('o OCR da página sem texto não dá movimentos: conta como branca, sem erro, e a verificação mostra a falha', async () => {
    const paginas = tresPaginas();
    const [p1, , p3] = comTexto(paginas);
    if (!p1 || !p3) throw new Error('O gerador devia dar três páginas.');
    const [o1, , o3] = comoOcr(paginas);
    if (!o1 || !o3) throw new Error('O gerador devia dar três páginas.');
    const ocr = ocrAFingir([o1, semLinhas(2), o3]);
    const leitura = await lerExtratoDoPdf(escreverPdf([p1, DIGITALIZADA, p3]), { ocr });
    expect(ocr.numeros).toEqual([2]);
    expect(leitura.modo).toBe('texto-e-ocr');
    // Só os movimentos das páginas 1 e 3: os da 2 perderam-se.
    expect(leitura.extrato.movimentos.map((m) => m.posicao?.pagina)).toEqual([
      ...Array<number>(12).fill(1),
      ...Array<number>(12).fill(3),
    ]);
    // A reconciliação da leitura (como a app) põe a diferença dos saldos numa só linha, em `rever`,
    // e o saldo final calculado bate: a verificação de sempre não a dá como `nao_confere`, mas deixa
    // essa linha por verificar, e o extrato não fica `confere` até uma pessoa a ver.
    const emRever = leitura.extrato.movimentos.flatMap((m, i) => (m.estado === 'rever' ? [i] : []));
    expect(emRever).toHaveLength(1);
    const verificacao = verificarExtrato(leitura.extrato);
    expect(verificacao.porVerificar).toEqual(emRever);
    expect(verificacao.estado).toBe('avisos');
  });

  it('a fronteira: uma página com 49 caracteres vai para OCR; com 50, fica o texto', async () => {
    const [p1] = comTexto(paginasDoGerador());
    if (!p1) throw new Error('O gerador devia dar uma página.');
    const limite = PAGINAS_SEM_TEXTO.caracteres;

    const com49 = ocrAFingir([]);
    const leitura49 = await lerExtratoDoPdf(escreverPdf([p1, digitalizadaCom(limite - 1)]), {
      ocr: com49,
    });
    expect(com49.numeros).toEqual([2]);
    expect(leitura49.modo).toBe('texto-e-ocr');

    const com50 = ocrAFingir([]);
    const leitura50 = await lerExtratoDoPdf(escreverPdf([p1, digitalizadaCom(limite)]), {
      ocr: com50,
    });
    expect(com50.numeros).toEqual([]);
    expect(leitura50.modo).toBe('texto');
    expect(leitura50.extrato.movimentos.map(essencial)).toEqual(
      leitura49.extrato.movimentos.map(essencial),
    );
  });

  it('um PDF todo com texto (50 caracteres ou mais em todas as páginas): nenhuma página vai para OCR', async () => {
    const ocr = ocrAFingir([]);
    const leitura = await lerExtratoDoPdf(escreverPdf(comTexto(tresPaginas())), { ocr });
    expect(ocr.numeros).toEqual([]);
    expect(leitura.modo).toBe('texto');
    expect(leitura.extrato.movimentos).toHaveLength(36);
  });

  it('com o texto com perdas, o OCR de todas as páginas não volta a ler a página sem texto', async () => {
    const paginas = tresPaginas();
    // O IBAN do texto perde algarismos: o texto (com a página 2 do OCR) precisa do OCR todo.
    const semIban = comTexto(paginas).map((p) => ({
      ...p,
      palavras: p.palavras?.map((w) => (/^PT50/.test(w.texto) ? { ...w, texto: 'PT50' } : w)),
    }));
    const [p1, , p3] = semIban;
    if (!p1 || !p3) throw new Error('O gerador devia dar três páginas.');
    const ocr = ocrAFingir(comoOcr(paginas));
    const leitura = await lerExtratoDoPdf(escreverPdf([p1, DIGITALIZADA, p3]), { ocr });
    expect(ocr.numeros).toEqual([2, 1, 3]);
    expect(leitura.modo).toBe('texto-e-ocr');
    expect(leitura.extrato.movimentos).toHaveLength(36);
  });

  describe('os metadados do texto da página que vai para OCR', () => {
    // Uma capa só com o período em texto (28 caracteres, vai para OCR) e uma página de movimentos
    // com as datas sem o ano (DD-MM), também as do período dela: o ano só pode vir da capa.
    const capa = (inicio: string, fim: string): PaginaNoPdf => ({
      ...PAGINA,
      palavras: ['PERIODO', inicio, 'A', fim].map((texto, i) => ({
        texto,
        x0: 80 + 200 * i,
        x1: 80 + 200 * i + 14 * texto.length,
        y0: 100,
        y1: 130,
      })),
    });
    const [doGerador] = comTexto(paginasDoGerador());
    const movimentos: PaginaNoPdf = {
      ...PAGINA,
      palavras: doGerador?.palavras?.map((w) => ({
        ...w,
        texto: w.texto.replace(/^(\d\d-\d\d)-\d{4}$/, '$1'),
      })),
    };
    const JUNHO = { inicio: { ano: 2026, mes: 6, dia: 1 }, fim: { ano: 2026, mes: 6, dia: 30 } };

    it('o OCR não lê a capa: o período do texto dela fica, e dá o ano às outras páginas', async () => {
      const ocr = ocrAFingir([]);
      const pdf = escreverPdf([capa('01-06-2026', '30-06-2026'), movimentos]);
      const leitura = await lerExtratoDoPdf(pdf, { ocr });
      expect(ocr.numeros).toEqual([1]);
      expect(leitura.modo).toBe('texto-e-ocr');
      expect(leitura.extrato.periodo).toEqual(JUNHO);
      expect(leitura.extrato.movimentos).toHaveLength(12);
      expect(leitura.extrato.movimentos.every((m) => m.dataLancamento.ano === 2026)).toBe(true);
    });

    it('o OCR lê outro período na capa: fica o do OCR, como antes (o texto só preenche o que falta)', async () => {
      const capaDoOcr = comoOcr([
        {
          largura: PAGINA.largura,
          altura: PAGINA.altura,
          numero: 1,
          palavras: (capa('01-06-2025', '30-06-2025').palavras ?? []).map(
            ({ texto, ...caixa }) => ({ texto, caixa, confianca: 0.9 }),
          ),
        },
      ]);
      const pdf = escreverPdf([capa('01-06-2026', '30-06-2026'), movimentos]);
      const leitura = await lerExtratoDoPdf(pdf, { ocr: ocrAFingir(capaDoOcr) });
      expect(leitura.extrato.periodo?.inicio).toEqual({ ano: 2025, mes: 6, dia: 1 });
    });
  });

  it('com o texto com perdas, o OCR integral também lê o período no texto da capa (sem o ano nas datas)', async () => {
    // A capa só com o período em texto (o OCR não a lê) e os movimentos com as datas sem o ano, com o
    // IBAN do texto a perder algarismos: a leitura do texto + capa pede o OCR de todas as páginas.
    const capa: PaginaNoPdf = {
      ...PAGINA,
      palavras: ['PERIODO', '01-06-2026', 'A', '30-06-2026'].map((texto, i) => ({
        texto,
        x0: 80 + 200 * i,
        x1: 80 + 200 * i + 14 * texto.length,
        y0: 100,
        y1: 130,
      })),
    };
    const [semAno] = paginasDoGerador().map((p) => ({
      ...p,
      numero: 2,
      palavras: p.palavras.map((w) => ({
        ...w,
        texto: w.texto.replace(/^(\d\d-\d\d)-\d{4}$/, '$1'),
      })),
    }));
    if (!semAno) throw new Error('O gerador devia dar uma página.');
    const [movimentos] = comTexto([semAno]).map((p) => ({
      ...p,
      palavras: p.palavras?.map((w) => (/^PT50/.test(w.texto) ? { ...w, texto: 'PT50' } : w)),
    }));
    if (!movimentos) throw new Error('O gerador devia dar uma página.');
    const [doOcr] = comoOcr([semAno]);
    if (!doOcr) throw new Error('O gerador devia dar uma página.');
    const ocr = ocrAFingir([semLinhas(1), doOcr]);
    const leitura = await lerExtratoDoPdf(escreverPdf([capa, movimentos]), { ocr });
    expect(ocr.numeros).toEqual([1, 2]);
    expect(leitura.modo).toBe('texto-e-ocr');
    expect(leitura.extrato.periodo?.inicio).toEqual({ ano: 2026, mes: 6, dia: 1 });
    expect(leitura.extrato.movimentos.every((m) => m.dataLancamento.ano === 2026)).toBe(true);
  });

  it('um PDF digitalizado (pouco texto em média): OCR de todas as páginas, como antes', async () => {
    const paginas = paginasDoGerador({ movimentos: 24 }, 12);
    const ocr = ocrAFingir(comoOcr(paginas));
    // Uma página com texto (mais de 50 caracteres) e outra sem: 51 / 2 por página, em média.
    const leitura = await lerExtratoDoPdf(
      escreverPdf([digitalizadaCom(PAGINAS_SEM_TEXTO.caracteres + 1), DIGITALIZADA]),
      { ocr },
    );
    expect(ocr.numeros).toEqual([1, 2]);
    expect(ocr.imagens.map((i) => i.largura)).toEqual([2480, 1656]);
    expect(leitura.modo).toBe('ocr');
    expect(leitura.extrato.movimentos).toHaveLength(24);
  });
});

describe('R21: o aviso das páginas sem texto cujo OCR não dá movimentos (decisão do dono, 2026-12-18)', () => {
  const tresPaginas = (): readonly PaginaFicticia[] => {
    const paginas = paginasDoGerador({ movimentos: 36 }, 12);
    expect(paginas).toHaveLength(3);
    return paginas;
  };

  /** Os avisos da R21 do extrato lido, pela ordem em que lá estão. */
  const avisosDasPaginas = (avisos: readonly string[]): string[] => {
    const daR21 = new Set(Array.from({ length: 10 }, (_, i) => PAGINAS_SEM_TEXTO.aviso(i + 1)));
    return avisos.filter((a) => daR21.has(a));
  };

  it('R21: o aviso diz o número da página e pede para a confirmar no PDF original', () => {
    expect(PAGINAS_SEM_TEXTO.aviso(7)).toMatch(/página 7\b/);
    expect(PAGINAS_SEM_TEXTO.aviso(7)).toMatch(/confirm.* no PDF original/);
  });

  it('R21: uma página sem texto cujo OCR não dá movimentos sai com o aviso dessa página, sem erro', async () => {
    const paginas = tresPaginas();
    const [p1, , p3] = comTexto(paginas);
    const [o1, , o3] = comoOcr(paginas);
    if (!p1 || !p3 || !o1 || !o3) throw new Error('O gerador devia dar três páginas.');
    const ocr = ocrAFingir([o1, semLinhas(2), o3]);
    const leitura = await lerExtratoDoPdf(escreverPdf([p1, DIGITALIZADA, p3]), { ocr });
    expect(leitura.modo).toBe('texto-e-ocr');
    expect(avisosDasPaginas(leitura.extrato.avisos)).toEqual([PAGINAS_SEM_TEXTO.aviso(2)]);
    // Os outros avisos da leitura ficam, antes deste.
    expect(leitura.extrato.avisos.at(-1)).toBe(PAGINAS_SEM_TEXTO.aviso(2));
  });

  it('R21: uma página sem texto cujo OCR dá movimentos não leva aviso', async () => {
    const paginas = tresPaginas();
    const [p1, , p3] = comTexto(paginas);
    if (!p1 || !p3) throw new Error('O gerador devia dar três páginas.');
    const leitura = await lerExtratoDoPdf(escreverPdf([p1, DIGITALIZADA, p3]), {
      ocr: ocrAFingir(comoOcr(paginas)),
    });
    expect(leitura.modo).toBe('texto-e-ocr');
    expect(avisosDasPaginas(leitura.extrato.avisos)).toEqual([]);
  });

  it('R21: duas páginas nessas condições dão dois avisos, pela ordem das páginas', async () => {
    const paginas = tresPaginas();
    const [p1, , p3] = comTexto(paginas);
    const [o1, , o3] = comoOcr(paginas);
    if (!p1 || !p3 || !o1 || !o3) throw new Error('O gerador devia dar três páginas.');
    // Uma página em branco antes de tudo (a 1), os movimentos da 1.ª (na 2), outra em branco (a 3)
    // e os da 3.ª (na 4).
    const ocr = ocrAFingir([
      semLinhas(1),
      { ...o1, numero: 2 },
      semLinhas(3),
      { ...o3, numero: 4 },
    ]);
    const pdf = escreverPdf([DIGITALIZADA, p1, DIGITALIZADA, p3]);
    const leitura = await lerExtratoDoPdf(pdf, { ocr });
    expect(ocr.numeros).toEqual([1, 3]);
    expect(avisosDasPaginas(leitura.extrato.avisos)).toEqual([
      PAGINAS_SEM_TEXTO.aviso(1),
      PAGINAS_SEM_TEXTO.aviso(3),
    ]);
  });

  it('R21: com o texto com perdas (OCR de todas as páginas), a página sem movimentos leva o aviso', async () => {
    const paginas = tresPaginas();
    const semIban = comTexto(paginas).map((p) => ({
      ...p,
      palavras: p.palavras?.map((w) => (/^PT50/.test(w.texto) ? { ...w, texto: 'PT50' } : w)),
    }));
    const [p1, , p3] = semIban;
    const [o1, , o3] = comoOcr(paginas);
    if (!p1 || !p3 || !o1 || !o3) throw new Error('O gerador devia dar três páginas.');
    const ocr = ocrAFingir([o1, semLinhas(2), o3]);
    const leitura = await lerExtratoDoPdf(escreverPdf([p1, DIGITALIZADA, p3]), { ocr });
    expect(ocr.numeros).toEqual([2, 1, 3]);
    expect(leitura.modo).toBe('texto-e-ocr');
    expect(avisosDasPaginas(leitura.extrato.avisos)).toEqual([PAGINAS_SEM_TEXTO.aviso(2)]);
  });

  it('R21: com o texto sem movimentos (fica o OCR de todas as páginas), a página sem texto e sem movimentos leva o aviso', async () => {
    const [o1] = comoOcr(paginasDoGerador());
    if (!o1) throw new Error('O gerador devia dar uma página.');
    // A 1.ª página tem texto (200 caracteres) que não dá movimentos; a 2.ª não tem texto.
    const ocr = ocrAFingir([o1, semLinhas(2)]);
    const leitura = await lerExtratoDoPdf(escreverPdf([digitalizadaCom(200), DIGITALIZADA]), {
      ocr,
    });
    expect(ocr.numeros).toEqual([2, 1]);
    expect(leitura.modo).toBe('ocr');
    expect(avisosDasPaginas(leitura.extrato.avisos)).toEqual([PAGINAS_SEM_TEXTO.aviso(2)]);
  });

  it('R21: um PDF todo com texto não leva este aviso', async () => {
    const leitura = await lerExtratoDoPdf(escreverPdf(comTexto(tresPaginas())), {
      ocr: ocrAFingir([]),
    });
    expect(leitura.modo).toBe('texto');
    expect(avisosDasPaginas(leitura.extrato.avisos)).toEqual([]);
  });

  it('R21: um PDF todo digitalizado não leva este aviso, mesmo com uma página sem movimentos', async () => {
    const [o1] = comoOcr(paginasDoGerador());
    if (!o1) throw new Error('O gerador devia dar uma página.');
    const ocr = ocrAFingir([o1, semLinhas(2)]);
    const leitura = await lerExtratoDoPdf(escreverPdf([DIGITALIZADA, DIGITALIZADA]), { ocr });
    expect(leitura.modo).toBe('ocr');
    expect(ocr.numeros).toEqual([1, 2]);
    expect(avisosDasPaginas(leitura.extrato.avisos)).toEqual([]);
  });
});
