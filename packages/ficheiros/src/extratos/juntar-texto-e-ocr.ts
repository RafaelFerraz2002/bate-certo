// Portado da app Gabinete 1.10.30: app/template.html (extract, a junção do texto com o OCR, no fim).
// Mudanças: uma função pura, que não altera o extrato do texto (devolve um novo, ou o do OCR quando
// fica o OCR), em vez de escrever nele; os campos são os do `ExtratoLido` (#73): as datas, a data
// preenchida e a posição de cada linha, e os metadados (o IBAN e se é válido, o banco, o BIC e o
// n.º do extrato; o período, só os dois juntos);
// sem o `pagesFrom` (as posições passam a ser as do OCR); o OCR sem movimentos (`null`; a leitura
// dá um erro, #81) conta como um OCR sem linhas, como na app; dois saldos em falta não contam
// como um saldo que coincide (na app, sim: um erro); a posição do OCR, só nas linhas em que o
// montante ou o saldo coincidem (na app, em todas: um erro, a linha do OCR podia ser outra).
//
// Quando o texto do PDF é bom mas tem caracteres em falta, o OCR completa-o (#83): os montantes do
// texto são exatos, as datas e o IBAN podem vir melhor do OCR.

import type { MetadadosExtrato, MovimentoLido } from '@bate-certo/dominio';

import type { ExtratoLidoDoPdf } from './ler-extrato.ts';

/** De onde veio o extrato lido de um PDF. */
export type ModoDaLeitura = 'texto' | 'ocr' | 'texto-e-ocr';

export interface LeituraDoPdf {
  readonly extrato: ExtratoLidoDoPdf;
  readonly modo: ModoDaLeitura;
}

/** ⚠️ Os metadados que o OCR preenche quando faltam no texto (como a app; o n.º de conta não). */
const METADADOS_DO_OCR = Object.freeze([
  'iban',
  'ibanValido',
  'banco',
  'bic',
  'numeroExtrato',
] as const satisfies readonly (keyof MetadadosExtrato)[]);

/** O saldo final do extrato bate com o saldo da última linha. */
function acabaCerto({ movimentos, saldoFinal }: ExtratoLidoDoPdf): boolean {
  const ultima = movimentos.at(-1);
  return ultima !== undefined && saldoFinal !== undefined && ultima.saldoLido === saldoFinal.valor;
}

/** A linha sem a posição na página. */
function semPosicao(linha: MovimentoLido): MovimentoLido {
  const copia: { -readonly [K in keyof MovimentoLido]: MovimentoLido[K] } = { ...linha };
  delete copia.posicao;
  return copia;
}

/**
 * A linha do texto com as datas e a posição do OCR, se o montante ou o saldo coincidirem (sem isso,
 * a linha do OCR pode ser outra, e a linha fica sem posição).
 */
function linhaJunta(doTexto: MovimentoLido, doOcr: MovimentoLido): MovimentoLido {
  // Dois saldos em falta não coincidem (a app comparava `null === null`).
  const coincide =
    doOcr.valor === doTexto.valor ||
    (doTexto.saldoLido !== undefined && doOcr.saldoLido === doTexto.saldoLido);
  return {
    ...semPosicao(doTexto),
    ...(coincide && {
      dataLancamento: doOcr.dataLancamento,
      dataValor: doOcr.dataValor,
      dataPreenchida: doOcr.dataPreenchida,
      ...(doOcr.posicao && { posicao: doOcr.posicao }),
    }),
  };
}

/** Os metadados do texto, com os que faltam vindos do OCR, e o IBAN do OCR se só esse for válido. */
function metadadosJuntos(texto: MetadadosExtrato, ocr: MetadadosExtrato): MetadadosExtrato {
  const juntos: Record<string, unknown> = { ...texto };
  for (const campo of METADADOS_DO_OCR) {
    if (!texto[campo] && ocr[campo] !== undefined) juntos[campo] = ocr[campo];
  }
  // O `ibanValido` do OCR já veio no ciclo (o do texto não era verdadeiro).
  if (!texto.ibanValido && ocr.ibanValido) juntos.iban = ocr.iban;
  return juntos;
}

/**
 * ⚠️ Junta a leitura do texto (com caracteres em falta) com a do OCR, como a app:
 * - com o mesmo n.º de movimentos, fica o texto (os montantes e os saldos são exatos), com as datas
 *   e a posição do OCR nas linhas em que o montante ou o saldo coincidem (nas outras, sem posição), os
 *   metadados em falta do OCR e o IBAN do OCR se só esse for válido (`texto-e-ocr`);
 * - com um n.º diferente, fica o texto, sem as posições, se só o saldo final do texto bater com a
 *   última linha; senão, o OCR.
 *
 * O OCR sem movimentos é `null`: fica o texto se o saldo final dele bater; senão, `null` (não há
 * leitura, como a app, que ficava com o OCR sem linhas).
 */
export function juntarTextoEOcr(
  texto: ExtratoLidoDoPdf,
  ocr: ExtratoLidoDoPdf | null,
): LeituraDoPdf | null {
  if (ocr && ocr.movimentos.length === texto.movimentos.length) {
    const periodo = texto.periodo ?? ocr.periodo;
    return {
      extrato: {
        ...texto,
        metadados: metadadosJuntos(texto.metadados, ocr.metadados),
        ...(periodo && { periodo }),
        movimentos: texto.movimentos.map((m, i) => {
          const doOcr = ocr.movimentos[i];
          return doOcr ? linhaJunta(m, doOcr) : m;
        }),
      },
      modo: 'texto-e-ocr',
    };
  }
  if (!(ocr && acabaCerto(ocr)) && acabaCerto(texto)) {
    const movimentos = texto.movimentos.map(semPosicao);
    return { extrato: { ...texto, movimentos }, modo: 'texto' };
  }
  return ocr && { extrato: ocr, modo: 'ocr' };
}
