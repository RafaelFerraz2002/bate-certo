import {
  criarGerador,
  LARGURA_PAGINA,
  type ExtratoFicticio,
  type LayoutExtrato,
  type PaginaFicticia,
  type PalavraFicticia,
} from '@bate-certo/dados-ficticios';
import { cents, formatar, type Cents } from '@bate-certo/dinheiro';
import type { LadoMovimento } from '@bate-certo/dominio';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { geometriasDoExtrato } from './geometria.ts';
import { agruparEmLinhas, limparLinhas, type ItemDeTexto, type PaginaLida } from './linhas.ts';
import type { ModoMontante } from './montantes.ts';
import {
  lerLinhasDoExtrato,
  type LinhasDoExtrato,
  type MovimentoBruto,
  type RotuloDeSaldo,
} from './movimentos.ts';
import {
  parecido,
  PESOS_RECONCILIACAO,
  RECONCILIACAO_LEITURA,
  reconciliarLeitura,
  type LeituraReconciliada,
  type PesosReconciliacao,
} from './reconciliacao.ts';
import { SALDOS_DO_EXTRATO } from './saldos.ts';

// Movimentos, rótulos e páginas inventados: feitos à mão ou pelo gerador (#63). Os montantes estão
// em cêntimos: 3000 é 30,00 €.

const c = (valor: number): Cents => cents(valor);

/** Um movimento lido: o montante, o lado e o saldo (cada um pode faltar), com a confiança dada. */
function lido(
  montante: number | null,
  lado: LadoMovimento | null,
  saldo: number | null,
  confianca: { montante?: number; saldo?: number; qualidade?: number } = {},
): MovimentoBruto {
  const qualidade = confianca.qualidade ?? 1;
  return {
    datas: [],
    descritivo: 'MOVIMENTO',
    montante:
      montante === null
        ? null
        : { valor: c(montante), confianca: confianca.montante ?? 1, qualidade },
    lado,
    saldo: saldo === null ? null : { valor: c(saldo), confianca: confianca.saldo ?? 1, qualidade },
    posicao: { pagina: 1, topo: 0, fundo: 0 },
    textoBruto: '',
    semData: false,
  };
}

const rotulo = (texto: string, valor: number, movimentosAntes: number): RotuloDeSaldo => ({
  texto,
  valor: c(valor),
  depoisDeMovimentos: movimentosAntes > 0,
  movimentosAntes,
  confianca: 1,
});

/** Os movimentos com o «SALDO ANTERIOR» dado e, se vier, o «SALDO FINAL» depois deles. */
function linhasCom(
  movimentos: readonly MovimentoBruto[],
  anterior: number | null,
  final: number | null = null,
  outros: readonly RotuloDeSaldo[] = [],
): LinhasDoExtrato {
  return {
    movimentos,
    rotulos: [
      ...(anterior === null ? [] : [rotulo('SALDO ANTERIOR', anterior, 0)]),
      ...outros,
      ...(final === null ? [] : [rotulo('SALDO FINAL', final, movimentos.length)]),
    ],
    totais: null,
    estatisticas: { linhasComNumeros: movimentos.length, linhasComLixoNasDatas: 0 },
  };
}

const reconciliar = (
  linhas: LinhasDoExtrato,
  paginas: readonly PaginaLida[] = [],
  pesos?: PesosReconciliacao,
): LeituraReconciliada =>
  reconciliarLeitura({ paginas, linhas }, { modo: 'banco', ...(pesos && { pesos }) });

const resumo = (leitura: LeituraReconciliada): [number, LadoMovimento, number, string][] =>
  leitura.movimentos.map((m) => [m.valor, m.lado, m.saldo, m.estado]);

// Páginas feitas à mão: palavras de 14 px por carácter e 30 px de altura.
const em = (texto: string, x: number, y: number): ItemDeTexto => ({
  texto,
  x,
  y: y + 30,
  altura: 30,
  largura: texto.length * 14,
});
const pagina = (linhas: readonly (readonly string[])[]): PaginaLida =>
  limparLinhas({
    largura: LARGURA_PAGINA,
    numero: 1,
    linhas: agruparEmLinhas(
      linhas.flatMap((palavras, i) => palavras.map((p, j) => em(p, 100 + j * 300, i * 60))),
    ),
  });

describe('PESOS_RECONCILIACAO', () => {
  it('⚠️ são os pesos da app Gabinete 1.10.30 (app/parser.js, K e reconcile), congelados', () => {
    expect(Object.isFrozen(PESOS_RECONCILIACAO)).toBe(true);
    expect(PESOS_RECONCILIACAO).toEqual({
      saldo: 2,
      montante: 1.8,
      qualidade: 0.3,
      saldoParecido: 0.8,
      montanteParecido: 0.4,
      sentidoContrario: -0.6,
      montanteZero: -2,
      pontoDeControlo: 4,
      saldoFinal: 6,
      larguraDoFeixe: 12,
    });
  });

  it('⚠️ os limites das aparições, do texto com perdas e da qualidade, congelados', () => {
    expect(Object.isFrozen(RECONCILIACAO_LEITURA)).toBe(true);
    expect(RECONCILIACAO_LEITURA).toMatchObject({
      confiancaDasAparicoes: 0.6,
      aparicoesSempre: 3,
      aparicoesComCadeiaCerta: 2,
      fracaoComLixo: 0.3,
      pesoDasLinhasOk: 0.7,
      pesoDoSaldoFinal: 0.3,
      avisoSemSaldoInicial: 'Saldo inicial não encontrado.',
    });
  });
});

describe('parecido (o erro típico do OCR)', () => {
  it.each([
    [123_456, 123_456, true],
    [123_456, 123_457, true],
    [123_456, 129_457, true],
    [123_456, 929_457, false],
    [123_456, 12_346, true],
    [12_346, 123_456, true],
    [123_456, 1_234_567, true],
    [123_456, 1_234, false],
    [123_456, 1_234_578, false],
    [-123_456, 123_457, true],
    [0, 0, true],
    [0, 5, true],
    [0, 50, true],
    [0, 55, false],
    [0, 555, false],
  ])('%i e %i → %s', (a, b, esperado) => {
    expect(parecido(c(a), c(b))).toBe(esperado);
  });

  it('dois valores nos extremos dos inteiros exatos', () => {
    expect(parecido(c(Number.MAX_SAFE_INTEGER), c(-Number.MAX_SAFE_INTEGER))).toBe(true);
    expect(parecido(c(Number.MAX_SAFE_INTEGER), c(1))).toBe(false);
  });
});

describe('reconciliarLeitura: a cadeia de saldos', () => {
  it('lido sem erros: todas as linhas ok, com o montante, o lado e o saldo lidos', () => {
    const leitura = reconciliar(
      linhasCom([lido(3000, 'D', 7000), lido(5000, 'C', 12_000)], 10_000, 12_000),
    );
    expect(resumo(leitura)).toEqual([
      [3000, 'D', 7000, 'ok'],
      [5000, 'C', 12_000, 'ok'],
    ]);
    expect(leitura.saldoInicial).toEqual({ valor: 10_000, origem: 'lido' });
    expect(leitura.saldoFinal).toEqual({ valor: 12_000, origem: 'lido' });
    expect(leitura.saldoFinalCalculado).toBe(12_000);
    expect(leitura.avisos).toEqual([]);
    expect(leitura.qualidade).toBe(1);
    expect(leitura.movimentos[0]?.lido.descritivo).toBe('MOVIMENTO');
  });

  it('um montante mal lido (um algarismo trocado) com os saldos certos: corrigido, `auto`', () => {
    const leitura = reconciliar(
      linhasCom([lido(3800, 'D', 7000), lido(5000, 'C', 12_000)], 10_000, 12_000),
    );
    expect(resumo(leitura)).toEqual([
      [3000, 'D', 7000, 'auto'],
      [5000, 'C', 12_000, 'ok'],
    ]);
  });

  it('um saldo mal lido com os montantes certos: corrigido, `auto`', () => {
    const leitura = reconciliar(
      linhasCom([lido(3000, 'D', 7600), lido(5000, 'C', 12_000)], 10_000, 12_000),
    );
    expect(resumo(leitura)).toEqual([
      [3000, 'D', 7000, 'auto'],
      [5000, 'C', 12_000, 'ok'],
    ]);
  });

  it('o lado em falta deduz-se dos saldos', () => {
    const leitura = reconciliar(
      linhasCom([lido(3000, null, 7000), lido(5000, null, 12_000)], 10_000, 12_000),
    );
    expect(resumo(leitura)).toEqual([
      [3000, 'D', 7000, 'ok'],
      [5000, 'C', 12_000, 'ok'],
    ]);
  });

  it('um lado lido ao contrário corrige-se pelos saldos e a linha fica ok', () => {
    const leitura = reconciliar(linhasCom([lido(3000, 'C', 7000)], 10_000, 7000));
    expect(resumo(leitura)).toEqual([[3000, 'D', 7000, 'ok']]);
  });

  it('sem o saldo lido, um montante que bate fica `auto` (nunca `ok`)', () => {
    const leitura = reconciliar(linhasCom([lido(3000, 'D', null)], 10_000, 7000));
    expect(resumo(leitura)).toEqual([[3000, 'D', 7000, 'auto']]);
  });

  it('um movimento só com o saldo: o montante e o lado saem dos saldos, `auto`', () => {
    const leitura = reconciliar(linhasCom([lido(null, null, 7000)], 10_000));
    expect(resumo(leitura)).toEqual([[3000, 'D', 7000, 'auto']]);
  });

  it('um movimento sem montante nem saldo fica no saldo anterior, a rever', () => {
    const leitura = reconciliar(linhasCom([lido(null, null, null), lido(3000, 'D', 7000)], 10_000));
    expect(resumo(leitura)).toEqual([
      [0, 'C', 10_000, 'rever'],
      [3000, 'D', 7000, 'ok'],
    ]);
  });

  it('um montante e um saldo que não batem nem são parecidos: `rever`', () => {
    // O montante bate (10 000 − 9 999 = 1), mas o saldo lido (1 234,56 €) nem é parecido com 1.
    const leitura = reconciliar(linhasCom([lido(9999, 'D', 123_456)], 10_000, 7000));
    expect(resumo(leitura)).toEqual([[9999, 'D', 1, 'rever']]);
    expect(leitura.saldoFinal).toEqual({ valor: 7000, origem: 'lido' });
    expect(leitura.qualidade).toBe(0);
  });

  it('um movimento de montante zero fica `rever`', () => {
    const leitura = reconciliar(linhasCom([lido(0, 'D', 10_000)], 10_000, 10_000));
    expect(resumo(leitura)).toEqual([[0, 'C', 10_000, 'rever']]);
  });

  it('movimentos repetidos (o mesmo montante e saldo seguido) ficam os dois', () => {
    const leitura = reconciliar(
      linhasCom([lido(1000, 'D', 9000), lido(1000, 'D', 8000), lido(1000, 'D', 7000)], 10_000),
    );
    expect(resumo(leitura)).toEqual([
      [1000, 'D', 9000, 'ok'],
      [1000, 'D', 8000, 'ok'],
      [1000, 'D', 7000, 'ok'],
    ]);
  });

  it('um ponto de controlo (o transporte a meio) puxa o caminho certo', () => {
    // Sem saldos nem lados, os dois caminhos empatam e fica o débito (o primeiro candidato).
    const movimentos = [lido(1000, null, null), lido(500, null, null)];
    expect(resumo(reconciliar(linhasCom(movimentos, 10_000)))).toEqual([
      [1000, 'D', 9000, 'auto'],
      [500, 'D', 8500, 'auto'],
    ]);
    const transporte = [rotulo('A TRANSPORTAR', 11_000, 1)];
    expect(resumo(reconciliar(linhasCom(movimentos, 10_000, null, transporte)))).toEqual([
      [1000, 'C', 11_000, 'auto'],
      [500, 'D', 10_500, 'auto'],
    ]);
  });

  it('um saldo disponível a meio não puxa o caminho (desvio à app, #80)', () => {
    // Na app, o «SALDO DISPONIVEL» de 130,00 € a meio dava +4 ao caminho que lá passava e trocava o
    // sentido da 1.ª linha. Aqui não é ponto de controlo: ganha o saldo lido da linha seguinte.
    const movimentos = [lido(3000, null, null), lido(5000, 'C', 12_000)];
    const disponivel = [rotulo('SALDO DISPONIVEL', 13_000, 1)];
    expect(resumo(reconciliar(linhasCom(movimentos, 10_000, null, disponivel)))).toEqual([
      [3000, 'D', 7000, 'auto'],
      [5000, 'C', 12_000, 'ok'],
    ]);
  });

  it('o saldo final lido puxa o fim do caminho', () => {
    const movimentos = [lido(1000, null, null), lido(500, null, null)];
    expect(resumo(reconciliar(linhasCom(movimentos, 10_000, 11_500)))).toEqual([
      [1000, 'C', 11_000, 'auto'],
      [500, 'C', 11_500, 'auto'],
    ]);
  });

  it('o saldo da linha seguinte também dá candidatos (com o lado da linha seguinte)', () => {
    // O saldo da 1.ª linha não se leu e o montante tem confiança baixa; o saldo da 2.ª, menos o
    // montante dela, dá o saldo certo. Sem saldo lido e sem o montante a bater, a 1.ª fica a rever.
    const fraco = lido(3800, 'D', null, { montante: 0.4 });
    const leitura = reconciliar(linhasCom([fraco, lido(5000, 'C', 12_000)], 10_000));
    expect(resumo(leitura)).toEqual([
      [3000, 'D', 7000, 'rever'],
      [5000, 'C', 12_000, 'ok'],
    ]);
  });

  it('os pesos vêm por parâmetro', () => {
    // O saldo lido (80,00 €) e o montante lido (30,00 €) não batem entre si: com os pesos da app,
    // ganha o montante (1,8 + 0,8 do saldo parecido contra 2 + 0,4); com o montante a pesar 1, o saldo.
    const linhas = linhasCom([lido(3000, 'D', 8000)], 10_000);
    expect(reconciliar(linhas).movimentos[0]?.saldo).toBe(7000);
    const montanteFraco = { ...PESOS_RECONCILIACAO, montante: 1 };
    expect(reconciliar(linhas, [], montanteFraco).movimentos[0]?.saldo).toBe(8000);
  });

  it('a confiança e a qualidade do OCR pesam: com 2 leituras que não batem, ganha a mais segura', () => {
    const confiaNoSaldo = lido(3000, 'D', 8000, { montante: 0 });
    expect(reconciliar(linhasCom([confiaNoSaldo], 10_000)).movimentos[0]?.saldo).toBe(8000);
    const confiaNoMontante = lido(3000, 'D', 8000, { saldo: 0 });
    expect(reconciliar(linhasCom([confiaNoMontante], 10_000)).movimentos[0]?.saldo).toBe(7000);
    // Montante com qualidade 0: 1,8 × 0,7 + 0,8 = 2,06 contra 2 + 0,4 = 2,4 pelo saldo.
    const montanteMau = {
      ...lido(3000, 'D', 8000),
      montante: { valor: c(3000), confianca: 1, qualidade: 0 },
    };
    expect(reconciliar(linhasCom([montanteMau], 10_000)).movimentos[0]?.saldo).toBe(8000);
  });

  it('uma confiança ou qualidade que não é um número finito conta como a app (0 e 1)', () => {
    const naoFinito = lido(3000, 'D', 7000, { montante: Number.NaN, saldo: Number.NaN });
    const comQualidade = {
      ...naoFinito,
      saldo: { valor: c(7000), confianca: 1, qualidade: Number.POSITIVE_INFINITY },
    };
    expect(resumo(reconciliar(linhasCom([naoFinito], 10_000)))).toEqual([[3000, 'D', 7000, 'ok']]);
    expect(resumo(reconciliar(linhasCom([comQualidade], 10_000)))).toEqual([
      [3000, 'D', 7000, 'ok'],
    ]);
  });

  it('saldos nos extremos dos inteiros exatos: um candidato fora deles não conta', () => {
    const maximo = Number.MAX_SAFE_INTEGER;
    const leitura = reconciliar(linhasCom([lido(maximo, 'C', -maximo)], maximo));
    expect(leitura.movimentos.every((m) => Number.isSafeInteger(m.saldo))).toBe(true);
    expect(leitura.movimentos.every((m) => Number.isSafeInteger(m.valor))).toBe(true);
    expect(leitura.movimentos[0]?.estado).toBe('rever');
  });
});

describe('reconciliarLeitura: saldos inicial e final', () => {
  it('sem movimentos: o saldo final calculado é o inicial, e a qualidade é 0', () => {
    const leitura = reconciliar(linhasCom([], 10_000));
    expect(leitura.movimentos).toEqual([]);
    expect(leitura.saldoFinalCalculado).toBe(10_000);
    expect(leitura.qualidade).toBe(0);
    expect(leitura.avisos).toEqual([]);
  });

  it('sem saldo inicial: parte do zero, com o aviso «Saldo inicial não encontrado.»', () => {
    const leitura = reconciliar(linhasCom([], null));
    expect(leitura.saldoInicial).toBeUndefined();
    expect(leitura.saldoFinalCalculado).toBe(0);
    expect(leitura.avisos).toEqual([RECONCILIACAO_LEITURA.avisoSemSaldoInicial]);
  });

  it('saldo inicial deduzido do 1.º movimento: `origem: deduzido` e o aviso', () => {
    const leitura = reconciliar(linhasCom([lido(3000, 'D', 7000)], null, 7000));
    expect(leitura.saldoInicial).toEqual({ valor: 10_000, origem: 'deduzido' });
    expect(leitura.avisos).toEqual([SALDOS_DO_EXTRATO.avisoSaldoInicialDeduzido]);
    expect(resumo(leitura)).toEqual([[3000, 'D', 7000, 'ok']]);
  });

  it('sem saldo para deduzir, só sai o aviso «Saldo inicial não encontrado.» e parte do zero (desvio à app, #80)', () => {
    const leitura = reconciliar(linhasCom([lido(3000, 'C', null)], null));
    expect(leitura.saldoInicial).toBeUndefined();
    expect(leitura.avisos).toEqual([RECONCILIACAO_LEITURA.avisoSemSaldoInicial]);
    expect(resumo(leitura)).toEqual([[3000, 'C', 3000, 'auto']]);
  });

  it('saldo final pelos totais: `origem: totais`', () => {
    const linhas = {
      ...linhasCom([lido(3000, 'D', 7000)], 10_000),
      totais: { debito: c(3000), credito: c(0) },
    };
    const leitura = reconciliar(linhas);
    expect(leitura.saldoFinal).toEqual({ valor: 7000, origem: 'totais' });
    expect(leitura.qualidade).toBe(1);
  });
});

describe('reconciliarLeitura: R2, o saldo final calculado só se sugere', () => {
  // A cadeia dá 12 000; o «SALDO FINAL» lido é 13 000.
  const movimentos = [lido(3000, 'D', 7000), lido(5000, 'C', 12_000)];
  const vezes = (n: number): PaginaLida =>
    pagina(Array.from({ length: n }, () => ['RESUMO', '120,00']));

  it('R2: o calculado aparece 3 vezes e difere do lido: o saldo final não muda; sai a sugestão', () => {
    const leitura = reconciliar(linhasCom(movimentos, 10_000, 13_000), [vezes(3)]);
    expect(leitura.saldoFinal).toEqual({ valor: 13_000, origem: 'lido' });
    expect(leitura.saldoFinalCalculado).toBe(12_000);
    expect(leitura.sugestaoSaldoFinal).toEqual({
      lido: { valor: 13_000, origem: 'lido' },
      calculado: 12_000,
      aparicoes: 3,
    });
    expect(leitura.avisos).toEqual([
      `O saldo final lido (${formatar(c(13_000))}) difere do calculado (${formatar(c(12_000))}), que aparece 3 vezes no documento.`,
    ]);
    // A qualidade conta com o saldo lido, que não bate: só os 70 % das linhas.
    expect(leitura.qualidade).toBeCloseTo(0.7, 10);
  });

  it('R2: com 2 aparições, só se sugere se a cadeia estiver toda certa (sem `rever`)', () => {
    expect(
      reconciliar(linhasCom(movimentos, 10_000, 13_000), [vezes(2)]).sugestaoSaldoFinal,
    ).toMatchObject({ aparicoes: 2 });
    const comRever = [...movimentos, lido(0, 'D', 12_000)];
    expect(
      reconciliar(linhasCom(comRever, 10_000, 13_000), [vezes(2)]).sugestaoSaldoFinal,
    ).toBeUndefined();
  });

  it('R2: sem saldo final, 2 aparições chegam (mesmo com `rever`), com outro aviso', () => {
    const comRever = [...movimentos, lido(0, 'D', 12_000)];
    const leitura = reconciliar(linhasCom(comRever, 10_000), [vezes(2)]);
    expect(leitura.saldoFinal).toBeUndefined();
    expect(leitura.sugestaoSaldoFinal).toEqual({ calculado: 12_000, aparicoes: 2 });
    expect(leitura.avisos).toEqual([
      `O extrato não indica o saldo final; o calculado (${formatar(c(12_000))}) aparece 2 vezes no documento.`,
    ]);
  });

  it('R2: com o saldo final pelos totais, o aviso diz que é o dos totais', () => {
    const linhas = {
      ...linhasCom(movimentos, 10_000),
      totais: { debito: c(3000), credito: c(6000) },
    };
    const leitura = reconciliar(linhas, [vezes(3)]);
    expect(leitura.sugestaoSaldoFinal?.lido).toEqual({ valor: 13_000, origem: 'totais' });
    expect(leitura.avisos).toEqual([
      `O saldo final pelos totais (${formatar(c(13_000))}) difere do calculado (${formatar(c(12_000))}), que aparece 3 vezes no documento.`,
    ]);
  });

  it('R2: com 1 aparição, ou com o calculado igual ao lido, não há sugestão', () => {
    expect(
      reconciliar(linhasCom(movimentos, 10_000, 13_000), [vezes(1)]).sugestaoSaldoFinal,
    ).toBeUndefined();
    expect(
      reconciliar(linhasCom(movimentos, 10_000, 12_000), [vezes(3)]).sugestaoSaldoFinal,
    ).toBeUndefined();
  });

  it('as aparições contam o valor sem sinal, com confiança 0,6 ou mais, em todas as páginas', () => {
    const negativo = [lido(15_000, 'D', -5000)];
    const paginas = [pagina([['-50,00'], ['50,00'], ['5000']]), pagina([['50/00'], ['5.000,00']])];
    // «5000» lê-se sem separador (confiança 0,4) e não conta; «50/00» tem confiança 0,6 e conta.
    expect(reconciliar(linhasCom(negativo, 10_000, 1), paginas).sugestaoSaldoFinal).toMatchObject({
      aparicoes: 3,
    });
  });

  it('com o calculado em zero, os traços das colunas vazias não contam como aparições (desvio à app, #80)', () => {
    // A cadeia dá 0; o «SALDO FINAL» lido é 50,00 €. Os 3 traços são zeros de colunas vazias, não
    // o saldo escrito: não há sugestão.
    const paraZero = [lido(10_000, 'D', 0)];
    const tracos = pagina([['-'], ['-'], ['-']]);
    expect(
      reconciliar(linhasCom(paraZero, 10_000, 5000), [tracos]).sugestaoSaldoFinal,
    ).toBeUndefined();
  });

  it('com o calculado em zero, um zero escrito conta como aparição (os traços na mesma linha não)', () => {
    const paraZero = [lido(10_000, 'D', 0)];
    const zeros = pagina([['0,00', '-'], ['0,00', '-'], ['0,00']]);
    expect(reconciliar(linhasCom(paraZero, 10_000, 5000), [zeros]).sugestaoSaldoFinal).toEqual({
      lido: { valor: 5000, origem: 'lido' },
      calculado: 0,
      aparicoes: 3,
    });
  });

  it('sem movimentos, nunca há sugestão', () => {
    expect(reconciliar(linhasCom([], 10_000, 13_000), [vezes(3)]).sugestaoSaldoFinal).toBe(
      undefined,
    );
  });
});

describe('reconciliarLeitura: texto com perdas e qualidade', () => {
  const comLixo = (linhasComNumeros: number, linhasComLixoNasDatas: number): LinhasDoExtrato => ({
    ...linhasCom([lido(3000, 'D', 7000)], 10_000),
    estatisticas: { linhasComNumeros, linhasComLixoNasDatas },
  });

  it('mais de 30 % das linhas com números têm lixo na zona das datas', () => {
    expect(reconciliar(comLixo(10, 4)).textoComPerdas).toBe(true);
    expect(reconciliar(comLixo(10, 3)).textoComPerdas).toBe(false);
    expect(reconciliar(comLixo(0, 0)).textoComPerdas).toBe(false);
  });

  it('«IBAN» no texto sem IBAN lido', () => {
    const linhas = comLixo(1, 0);
    expect(reconciliar(linhas, [pagina([['Iban:', 'por', 'ler']])]).textoComPerdas).toBe(true);
    expect(reconciliar(linhas, [pagina([['IBANS']])]).textoComPerdas).toBe(false);
    const comIban = pagina([['IBAN', 'PT50', '0002', '0123', '1234', '5678', '9015', '4']]);
    expect(reconciliar(linhas, [comIban]).textoComPerdas).toBe(false);
  });

  it('páginas vazias não mudam nada', () => {
    const linhas = linhasCom([lido(3000, 'D', 7000)], 10_000, 7000);
    const semPaginas = reconciliar(linhas);
    expect(reconciliar(linhas, [pagina([]), pagina([])])).toEqual(semPaginas);
    expect(semPaginas.textoComPerdas).toBe(false);
  });

  it('qualidade: 0,7 × linhas ok / linhas + 0,3 se o saldo final calculado for o lido', () => {
    const movimentos = [lido(3000, 'D', 7000), lido(3800, 'D', 4000)];
    expect(reconciliar(linhasCom(movimentos, 10_000, 4000)).qualidade).toBeCloseTo(0.65, 10);
    expect(reconciliar(linhasCom(movimentos, 10_000)).qualidade).toBeCloseTo(0.35, 10);
  });
});

describe('reconciliarLeitura: modo conta corrente', () => {
  it('o lado final sai dos saldos, como no banco; os totais trocam de sinal', () => {
    const linhas = {
      ...linhasCom([lido(3000, 'C', 13_000)], 10_000),
      totais: { debito: c(3000), credito: c(0) },
    };
    const leitura = reconciliarLeitura({ paginas: [], linhas }, { modo: 'contaCorrente' });
    expect(resumo(leitura)).toEqual([[3000, 'C', 13_000, 'ok']]);
    expect(leitura.saldoFinal).toEqual({ valor: 13_000, origem: 'totais' });
  });

  it('não altera a entrada', () => {
    const linhas = linhasCom([lido(3000, 'D', 7600)], 10_000, 7000);
    const copia = structuredClone(linhas);
    reconciliar(linhas);
    expect(linhas).toEqual(copia);
  });
});

describe('reconciliarLeitura, com as páginas do gerador', () => {
  const itemDe = (p: PalavraFicticia): ItemDeTexto => ({
    texto: p.texto,
    x: p.caixa.x0,
    y: p.caixa.y1,
    altura: p.caixa.y1 - p.caixa.y0,
    largura: p.caixa.x1 - p.caixa.x0,
    confianca: p.confianca * 100,
  });

  /** A semente do `movimentos.test.ts`: cada página tem créditos bastantes para a coluna C existir. */
  const SEMENTE_COM_CREDITOS = 16;
  const gerador = criarGerador(SEMENTE_COM_CREDITOS);
  const [conta] = gerador.gabinetes()[0]?.empresas[0]?.contas ?? [];
  if (!conta) throw new Error('O gerador devia dar uma conta.');
  const extrato = gerador.extrato(conta, { movimentos: 24 });
  const paginasDe = (layout: LayoutExtrato): readonly PaginaFicticia[] =>
    gerador.paginas(extrato, { layout, movimentosPorPagina: 8 });

  function lerPaginas(
    paginas: readonly PaginaFicticia[],
    modo: ModoMontante = 'banco',
  ): LeituraReconciliada {
    const lidas = paginas.map((p) =>
      limparLinhas({
        largura: p.largura,
        numero: p.numero,
        linhas: agruparEmLinhas(p.palavras.map(itemDe)),
      }),
    );
    const linhas = lerLinhasDoExtrato(lidas, geometriasDoExtrato(lidas), { modo });
    return reconciliarLeitura({ paginas: lidas, linhas }, { modo });
  }

  const verdade = (e: ExtratoFicticio): [number, LadoMovimento, number][] =>
    e.movimentos.map((m) => [Math.abs(m.valor), m.valor < 0 ? 'D' : 'C', m.saldo]);

  it.each<LayoutExtrato>(['debito-credito', 'coluna-com-sinal', 'sufixo-dc', 'datas-curtas'])(
    '%s: todas as linhas ok, com o lado deduzido onde falta, e o saldo final certo',
    (layout) => {
      const leitura = lerPaginas(paginasDe(layout));
      expect(leitura.movimentos.map((m) => [m.valor, m.lado, m.saldo])).toEqual(verdade(extrato));
      expect(leitura.movimentos.every((m) => m.estado === 'ok')).toBe(true);
      // ⚠️ O «SALDO ANTERIOR» colado aos títulos perde-se (#79): o inicial deduz-se, com o aviso.
      expect(leitura.saldoInicial).toEqual({ valor: extrato.saldoInicial, origem: 'deduzido' });
      expect(leitura.saldoFinal).toEqual({ valor: extrato.saldoFinal, origem: 'lido' });
      expect(leitura.saldoFinalCalculado).toBe(extrato.saldoFinal);
      expect(leitura.avisos).toEqual([SALDOS_DO_EXTRATO.avisoSaldoInicialDeduzido]);
      expect(leitura.qualidade).toBe(1);
      expect(leitura.textoComPerdas).toBe(false);
    },
  );

  it('com ruído de OCR (algarismos trocados, semente fixa): corrige-se e o saldo final mantém-se', () => {
    const { paginas, alteracoes } = criarGerador(SEMENTE_COM_CREDITOS).comRuido(
      paginasDe('debito-credito'),
      { tipos: ['algarismo-trocado'], probabilidade: 0.08 },
    );
    expect(alteracoes).toHaveLength(3);
    const leitura = lerPaginas(paginas);
    expect(leitura.movimentos.map((m) => [m.valor, m.lado, m.saldo])).toEqual(verdade(extrato));
    expect(leitura.saldoFinalCalculado).toBe(extrato.saldoFinal);
    // Com esta semente, o ruído troca um algarismo em 3 números de movimentos (1 saldo e 2
    // montantes): essas linhas ficam `auto`, corrigidas, e as outras `ok`.
    const estados = leitura.movimentos.map((m) => m.estado);
    expect(estados.filter((e) => e === 'auto')).toHaveLength(alteracoes.length);
    expect(estados.filter((e) => e === 'rever')).toEqual([]);
  });
});

describe('reconciliarLeitura: R4, a cadeia de saldos (fast-check)', () => {
  type Erro = 'nenhum' | 'montante' | 'saldo';

  /** Troca o algarismo na posição dada (contada a partir da direita) por outro. */
  function trocarAlgarismo(valor: Cents, posicao: number, mais: number): Cents {
    const algarismos = [...Math.abs(valor).toString()];
    const i = Math.max(0, algarismos.length - 1 - (posicao % algarismos.length));
    algarismos[i] = String((Number.parseInt(algarismos[i] ?? '0', 10) + mais) % 10);
    const novo = Number.parseInt(algarismos.join(''), 10);
    return c(valor < 0 ? -novo : novo);
  }

  const casoAleatorio = fc.record({
    semente: fc.integer({ min: 1, max: 1_000_000 }),
    movimentos: fc.integer({ min: 1, max: 30 }),
    comLado: fc.boolean(),
    erros: fc.array(
      fc.record({
        tipo: fc.constantFrom<Erro>('nenhum', 'montante', 'saldo'),
        posicao: fc.nat(8),
        mais: fc.integer({ min: 1, max: 9 }),
      }),
      { minLength: 30, maxLength: 30 },
    ),
  });

  function extratoDe(semente: number, movimentos: number): ExtratoFicticio {
    const g = criarGerador(semente);
    const [primeira] = g.gabinetes()[0]?.empresas[0]?.contas ?? [];
    if (!primeira) throw new Error('O gerador devia dar uma conta.');
    return g.extrato(primeira, { movimentos });
  }

  /** O extrato como o leitor o deixaria: com o «SALDO ANTERIOR» e o «SALDO FINAL». */
  function lidoDe(
    e: ExtratoFicticio,
    comLado: boolean,
    erros: readonly { tipo: Erro; posicao: number; mais: number }[],
  ): LinhasDoExtrato {
    const movimentos = e.movimentos.map((m, i) => {
      const erro = erros[i] ?? { tipo: 'nenhum', posicao: 0, mais: 1 };
      const montante = c(Math.abs(m.valor));
      const lado = comLado ? (m.valor < 0 ? 'D' : 'C') : null;
      return lido(
        erro.tipo === 'montante' ? trocarAlgarismo(montante, erro.posicao, erro.mais) : montante,
        lado,
        erro.tipo === 'saldo' ? trocarAlgarismo(m.saldo, erro.posicao, erro.mais) : m.saldo,
      );
    });
    return linhasCom(movimentos, e.saldoInicial, e.saldoFinal);
  }

  it('R4: lido sem erros, todas as linhas ficam ok e o inicial mais os movimentos dá o final', () => {
    fc.assert(
      fc.property(casoAleatorio, ({ semente, movimentos, comLado }) => {
        const e = extratoDe(semente, movimentos);
        const leitura = reconciliar(lidoDe(e, comLado, []));
        expect(leitura.movimentos.every((m) => m.estado === 'ok')).toBe(true);
        const soma = leitura.movimentos.reduce(
          (saldo, m) => saldo + m.valor * (m.lado === 'C' ? 1 : -1),
          e.saldoInicial as number,
        );
        expect(soma).toBe(e.saldoFinal);
        expect(leitura.saldoFinalCalculado).toBe(e.saldoFinal);
      }),
      { numRuns: 100 },
    );
  });

  it('R4: com até 1 erro de algarismo por linha, no montante ou no saldo, o saldo final mantém-se', () => {
    fc.assert(
      fc.property(casoAleatorio, ({ semente, movimentos, comLado, erros }) => {
        const e = extratoDe(semente, movimentos);
        const leitura = reconciliar(lidoDe(e, comLado, erros));
        expect(leitura.saldoFinalCalculado).toBe(e.saldoFinal);
      }),
      { numRuns: 200 },
    );
  });
});
