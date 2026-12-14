// Portado da app Gabinete 1.10.30: app/template.html (recalc, checkOf, blockMsg, os avisos de summary
// e da mensagem do estado, o "marcar todas como verificadas" e a verificação de uma linha depois
// de corrigida) e app/dash_ui.js (estadoExtrato). Mudanças: funções puras,
// fora da interface; as linhas do leitor não mudam (a app acrescentava-lhes ref, expect, err, status,
// checked e prevStatus): as correções da pessoa são um registo à parte (CorrecaoMovimento), e marcar
// uma linha como verificada é uma correção ao estado, que desfazerMarcacao desfaz; sem saldo
// inicial, a cadeia parte do zero, como a app, mas o extrato fica sem_saldo_inicial e não se
// exporta até uma pessoa o indicar (decisão do dono, #84); dinheiro em Cents, sem parseFloat; os
// avisos levam o tipo e as linhas a que se referem, além do texto; os movimentos repetidos comparam a data
// inteira, como o ticket define ("mesma data"); a contagem dos montantes corrigidos de summary, que
// era sempre zero, não se porta (código morto, #84).

import { cents, formatar, somar, type Cents } from '@bate-certo/dinheiro';

import { compararDatas } from '../comum/index.ts';
import {
  paraMovimento,
  type CorrecaoMovimento,
  type ExtratoLido,
  type MovimentoLido,
} from './extrato-lido.ts';

/**
 * ⚠️ Provisório (como a app, menos `sem_saldo_inicial`): o estado do extrato depois da revisão, por
 * esta ordem.
 * - `nao_confere`: há linhas com erro ou o saldo final calculado não é o do extrato;
 * - `sem_saldo_inicial` («a confirmar»): o extrato não tem saldo inicial, por isso a cadeia partiu
 *   do zero e não se confirma; não se exporta até uma pessoa indicar o saldo inicial (R4; decisão do
 *   dono, #84);
 * - `sem_saldo_final`: o extrato não tem saldo final, por isso a cadeia não se confirma (R4);
 * - `avisos`: a cadeia bate, mas há linhas por verificar;
 * - `confere`: tudo bate e todas as linhas estão verificadas.
 */
export type EstadoExtrato =
  'confere' | 'avisos' | 'sem_saldo_final' | 'sem_saldo_inicial' | 'nao_confere';

/** Uma linha onde o saldo anterior mais ou menos o montante não dá o saldo que o extrato mostra. */
export interface LinhaComErro {
  /** A posição do movimento em `ExtratoLido.movimentos`. */
  readonly movimento: number;
  /**
   * O saldo que o extrato mostra na linha anterior (o esperado, se ela não o mostra; o saldo inicial,
   * na primeira) mais ou menos o montante.
   */
  readonly saldoEsperado: Cents;
  /** O saldo desta linha, o `saldoLido` (num PDF, o que o leitor deixou; #81). */
  readonly saldoDoExtrato: Cents;
}

interface AvisoComTexto {
  /** ⚠️ Provisório: o texto para a pessoa, em português. */
  readonly texto: string;
}

interface AvisoDeLinhas extends AvisoComTexto {
  /** As posições dos movimentos em `ExtratoLido.movimentos`. */
  readonly movimentos: readonly number[];
}

/**
 * ⚠️ Provisório (como a app): o que a pessoa deve confirmar no extrato. Não muda o estado.
 * - `saldoInicialEmFalta`: o extrato não tem saldo inicial e a cadeia partiu do zero, por isso o
 *   saldo final calculado só bate com o do extrato se a conta começou a zero; o estado é
 *   `sem_saldo_inicial` (R4; não vem da app, #84);
 * - `saldoInicialDeduzido`: o saldo inicial não vem no extrato e foi calculado a partir do primeiro
 *   movimento;
 * - `saldoFinalEmFalta`: o extrato não tem saldo final, por isso a cadeia não se confirma (R4);
 * - `saldoFinalDiferente`: o saldo final calculado não é o saldo final do extrato;
 * - `ibanInvalido`: o dígito de controlo do IBAN lido não bate;
 * - `ibanEmFalta`: o extrato não tem IBAN (o número da conta não chega);
 * - `movimentosRepetidos`: movimentos com a mesma data de lançamento, lado, valor e descritivo (em
 *   maiúsculas) de um anterior; os `movimentos` são os que repetem um anterior. Não se tiram (R4: duas
 *   transferências de 10 € no mesmo dia continuam a ser duas);
 * - `datasPreenchidas`: datas de lançamento que não se leram e o leitor preencheu.
 */
export type AvisoExtrato =
  | (AvisoComTexto & { readonly tipo: 'saldoInicialEmFalta' })
  | (AvisoComTexto & { readonly tipo: 'saldoInicialDeduzido' })
  | (AvisoComTexto & { readonly tipo: 'saldoFinalEmFalta'; readonly saldoFinalCalculado: Cents })
  | (AvisoComTexto & {
      readonly tipo: 'saldoFinalDiferente';
      readonly saldoFinal: Cents;
      readonly saldoFinalCalculado: Cents;
      /** O calculado menos o do extrato. */
      readonly diferenca: Cents;
    })
  | (AvisoComTexto & { readonly tipo: 'ibanInvalido' })
  | (AvisoComTexto & { readonly tipo: 'ibanEmFalta' })
  | (AvisoDeLinhas & { readonly tipo: 'movimentosRepetidos' })
  | (AvisoDeLinhas & { readonly tipo: 'datasPreenchidas' });

/** O resultado de verificar um extrato revisto. */
export interface VerificacaoExtrato {
  readonly linhasComErro: readonly LinhaComErro[];
  /** As posições das linhas sem erro que nem o leitor deu como `ok` nem uma pessoa verificou. */
  readonly porVerificar: readonly number[];
  /** R4: o saldo inicial mais os movimentos (o saldo inicial conta como zero se faltar, como a app). */
  readonly saldoFinalCalculado: Cents;
  /** Se o saldo final calculado é o do extrato; `null` se o extrato não tem saldo final. */
  readonly saldoFinalBate: boolean | null;
  /**
   * ⚠️ Provisório (como a app): sem linhas com erro e com um saldo final que bate ou que não existe
   * (sem saldo final, exporta-se, mas o estado fica `sem_saldo_final`). Sem saldo inicial não se
   * exporta (decisão do dono, #84).
   */
  readonly exportavel: boolean;
  readonly estado: EstadoExtrato;
  readonly avisos: readonly AvisoExtrato[];
}

/** R4: a cadeia de saldos do extrato, linha a linha. */
function cadeiaDeSaldos(extrato: ExtratoLido): {
  readonly linhasComErro: readonly LinhaComErro[];
  readonly saldoFinalCalculado: Cents;
} {
  const inicial = extrato.saldoInicial?.valor ?? cents(0);
  // Os montantes com o sinal do R5; o paraMovimento também confirma que cada movimento é válido.
  const linhas = extrato.movimentos.map((movimento) => ({
    montante: paraMovimento(movimento).valor,
    doExtrato: movimento.saldoLido,
  }));
  const linhasComErro: LinhaComErro[] = [];
  // O saldo de cada linha continua do saldo que o extrato mostra na linha anterior; se ela não o
  // mostra, do esperado.
  let anterior = inicial;
  linhas.forEach(({ montante, doExtrato }, i) => {
    const esperado = somar([anterior, montante]);
    if (doExtrato !== undefined && doExtrato !== esperado) {
      linhasComErro.push({ movimento: i, saldoEsperado: esperado, saldoDoExtrato: doExtrato });
    }
    anterior = doExtrato ?? esperado;
  });
  return {
    linhasComErro,
    // Uma só soma exata, para a ordem das parcelas não mudar o resultado.
    saldoFinalCalculado: somar([inicial, ...linhas.map((linha) => linha.montante)]),
  };
}

/** A forma do plural de uma frase com um número. */
const plural = (n: number, um: string, varios: string): string => (n === 1 ? um : varios);

/** R4: o saldo final que falta ou que não bate com o calculado. */
function avisosDoSaldoFinal(extrato: ExtratoLido, saldoFinalCalculado: Cents): AvisoExtrato[] {
  const saldoFinal = extrato.saldoFinal?.valor;
  if (saldoFinal === undefined) {
    return [
      {
        tipo: 'saldoFinalEmFalta',
        saldoFinalCalculado,
        texto: `O extrato não tem saldo final, por isso a cadeia de saldos não se confirma (o saldo final calculado é ${formatar(saldoFinalCalculado)}). Se o souber, indique-o.`,
      },
    ];
  }
  if (saldoFinal === saldoFinalCalculado) return [];
  const diferenca = somar([saldoFinalCalculado, cents(0 - saldoFinal)]);
  return [
    {
      tipo: 'saldoFinalDiferente',
      saldoFinal,
      saldoFinalCalculado,
      diferenca,
      texto: `O saldo final calculado (${formatar(saldoFinalCalculado)}) não é o saldo final do extrato (${formatar(saldoFinal)}): a diferença é de ${formatar(diferenca)}.`,
    },
  ];
}

/** Os avisos sobre os saldos e o IBAN do extrato. */
function avisosDoCabecalho(extrato: ExtratoLido, saldoFinalCalculado: Cents): AvisoExtrato[] {
  const avisos: AvisoExtrato[] = [];
  if (extrato.saldoInicial === undefined) {
    avisos.push({
      tipo: 'saldoInicialEmFalta',
      texto:
        'O extrato não tem saldo inicial, por isso a cadeia de saldos partiu do zero e não se confirma: indique o saldo inicial para a verificar e poder exportar.',
    });
  } else if (extrato.saldoInicial.origem === 'deduzido') {
    avisos.push({
      tipo: 'saldoInicialDeduzido',
      texto:
        'O saldo inicial não vem no extrato e foi calculado a partir do primeiro movimento: confirme-o.',
    });
  }
  avisos.push(...avisosDoSaldoFinal(extrato, saldoFinalCalculado));
  const { iban, ibanValido } = extrato.metadados;
  if (iban === undefined || iban === '') {
    avisos.push({ tipo: 'ibanEmFalta', texto: 'O extrato não tem IBAN: indique-o.' });
  } else if (ibanValido === false) {
    avisos.push({
      tipo: 'ibanInvalido',
      texto: 'O dígito de controlo do IBAN lido não bate: confirme o IBAN.',
    });
  }
  return avisos;
}

function avisosDoExtrato(extrato: ExtratoLido, saldoFinalCalculado: Cents): AvisoExtrato[] {
  const avisos = avisosDoCabecalho(extrato, saldoFinalCalculado);

  return [
    ...avisos,
    ...avisoDeLinhas(
      'movimentosRepetidos',
      movimentosRepetidos(extrato.movimentos),
      '1 movimento tem a mesma data, lado, valor e descritivo de outro: confirme que não é uma linha repetida.',
      (n) =>
        `${n} movimentos têm a mesma data, lado, valor e descritivo de outro: confirme que não são linhas repetidas.`,
    ),
    ...avisoDeLinhas(
      'datasPreenchidas',
      extrato.movimentos.flatMap((m, i) => (m.dataPreenchida ? [i] : [])),
      '1 data não se leu e foi preenchida pelo leitor (por exemplo, com a do movimento anterior): confirme-a.',
      (n) =>
        `${n} datas não se leram e foram preenchidas pelo leitor (por exemplo, com a do movimento anterior): confirme-as.`,
    ),
  ];
}

/** Um aviso sobre algumas linhas, com o texto no singular ou no plural; nenhum, se não há linhas. */
function avisoDeLinhas(
  tipo: 'movimentosRepetidos' | 'datasPreenchidas',
  movimentos: readonly number[],
  umaLinha: string,
  variasLinhas: (n: number) => string,
): AvisoExtrato[] {
  if (movimentos.length === 0) return [];
  const texto = movimentos.length === 1 ? umaLinha : variasLinhas(movimentos.length);
  return [{ tipo, movimentos, texto }];
}

/** ⚠️ Provisório (como a app): as posições dos movimentos iguais a um anterior. */
function movimentosRepetidos(movimentos: readonly MovimentoLido[]): number[] {
  const vistos = new Set<string>();
  const repetidos: number[] = [];
  movimentos.forEach((m, i) => {
    const { ano, mes, dia } = m.dataLancamento;
    // Os campos separados, para duas datas nunca darem a mesma chave.
    // Só em maiúsculas, como a app (os acentos contam).
    const chave = JSON.stringify([ano, mes, dia, m.lado, m.valor, m.descritivo.toUpperCase()]);
    if (vistos.has(chave)) repetidos.push(i);
    else vistos.add(chave);
  });
  return repetidos;
}

/** As posições das linhas sem erro que nem o leitor deu como `ok` nem uma pessoa verificou. */
function linhasPorVerificar(
  extrato: ExtratoLido,
  linhasComErro: readonly LinhaComErro[],
): number[] {
  const comErro = new Set(linhasComErro.map((linha) => linha.movimento));
  return extrato.movimentos.flatMap((m, i) => (!comErro.has(i) && m.estado !== 'ok' ? [i] : []));
}

/**
 * Verifica um extrato depois da revisão (com as correções já aplicadas por `aplicarCorrecoes`): a
 * cadeia de saldos linha a linha, o saldo final, as linhas por verificar, o estado, se se pode
 * exportar e os avisos.
 */
export function verificarExtrato(extrato: ExtratoLido): VerificacaoExtrato {
  const { linhasComErro, saldoFinalCalculado } = cadeiaDeSaldos(extrato);
  const porVerificar = linhasPorVerificar(extrato, linhasComErro);
  const saldoFinalBate =
    extrato.saldoFinal === undefined ? null : extrato.saldoFinal.valor === saldoFinalCalculado;

  let estado: EstadoExtrato;
  if (linhasComErro.length > 0 || saldoFinalBate === false) estado = 'nao_confere';
  else if (extrato.saldoInicial === undefined) estado = 'sem_saldo_inicial';
  else if (saldoFinalBate === null) estado = 'sem_saldo_final';
  else estado = porVerificar.length > 0 ? 'avisos' : 'confere';

  return {
    linhasComErro,
    porVerificar,
    saldoFinalCalculado,
    saldoFinalBate,
    exportavel: estado !== 'nao_confere' && estado !== 'sem_saldo_inicial',
    estado,
    avisos: avisosDoExtrato(extrato, saldoFinalCalculado),
  };
}

/** ⚠️ Provisório (como a app): porque é que o extrato não se pode exportar; `null` se pode. */
export function motivoParaNaoExportar(verificacao: VerificacaoExtrato): string | null {
  if (verificacao.exportavel) return null;
  const n = verificacao.linhasComErro.length;
  if (n > 0) {
    return `Não se pode exportar: ${plural(n, '1 linha', `${n} linhas`)} onde o saldo anterior mais ou menos o montante não dá o saldo do extrato. Corrija o montante, o lado ou o saldo.`;
  }
  if (verificacao.estado === 'sem_saldo_inicial') {
    return 'Não se pode exportar: o extrato não tem saldo inicial. Indique-o para confirmar a cadeia de saldos.';
  }
  return `Não se pode exportar: o saldo final calculado (${formatar(verificacao.saldoFinalCalculado)}) não é o saldo final do extrato.`;
}

/** Se a correção traz o valor que o leitor leu neste campo (as datas comparam-se pelo dia). */
function valorLidoConfere(lido: MovimentoLido, correcao: CorrecaoMovimento): boolean {
  switch (correcao.campo) {
    case 'dataLancamento':
    case 'dataValor':
      return compararDatas(lido[correcao.campo], correcao.valorLido) === 0;
    default:
      return lido[correcao.campo] === correcao.valorLido;
  }
}

function corrigir(movimento: MovimentoLido, correcao: CorrecaoMovimento): MovimentoLido {
  switch (correcao.campo) {
    // Uma data corrigida por uma pessoa já não é uma data preenchida pelo leitor (como a app).
    case 'dataLancamento':
      return { ...movimento, dataLancamento: correcao.valorNovo, dataPreenchida: false };
    case 'dataValor':
      return { ...movimento, dataValor: correcao.valorNovo };
    case 'descritivo':
      return { ...movimento, descritivo: correcao.valorNovo };
    case 'valor':
      return { ...movimento, valor: correcao.valorNovo };
    case 'lado':
      return { ...movimento, lado: correcao.valorNovo };
    case 'saldoLido':
      return { ...movimento, saldoLido: correcao.valorNovo };
    case 'estado':
      return { ...movimento, estado: correcao.valorNovo };
  }
}

/** ⚠️ Provisório (como a app): os campos que, corrigidos, verificam a linha se a cadeia bater. */
const CAMPOS_QUE_VERIFICAM: ReadonlySet<CorrecaoMovimento['campo']> = new Set([
  'valor',
  'lado',
  'saldoLido',
]);

/**
 * Aplica as correções de uma pessoa a um extrato lido, pela ordem: num mesmo campo, conta a última.
 * Devolve um extrato novo e não altera o que recebe. Cada correção tem de trazer o valor lido do
 * extrato (o do leitor, antes de qualquer correção); se não traz, é de outro extrato e dá erro. Um
 * montante que não é positivo ou um lado que não é D nem C também dão erro. Como a app, uma correção
 * ao montante, ao lado ou ao saldo deixa a linha verificada (estado `ok`) se, depois dela, a cadeia
 * bater nessa linha; uma correção ao estado, mais à frente, desfaz-o.
 */
export function aplicarCorrecoes(
  extrato: ExtratoLido,
  correcoes: readonly CorrecaoMovimento[],
): ExtratoLido {
  const movimentos = [...extrato.movimentos];
  for (const correcao of correcoes) {
    const posicao = correcao.movimento;
    const lido = extrato.movimentos[posicao];
    const atual = movimentos[posicao];
    if (lido === undefined || atual === undefined) {
      throw new RangeError(
        `A correção refere o movimento ${posicao}, que não existe no extrato (tem ${extrato.movimentos.length} movimentos).`,
      );
    }
    if (!valorLidoConfere(lido, correcao)) {
      throw new RangeError(
        `O valor lido da correção ao campo «${correcao.campo}» do movimento ${posicao} não é o do extrato.`,
      );
    }
    const novo = corrigir(atual, correcao);
    // Um montante ou um lado inválido recusa-se já, e não só quando se verifica o extrato.
    paraMovimento(novo);
    movimentos[posicao] = novo;
    // Como a app: depois de uma pessoa corrigir o montante, o lado ou o saldo, a linha fica
    // verificada se a cadeia bater nela.
    if (CAMPOS_QUE_VERIFICAM.has(correcao.campo) && novo.estado !== 'ok') {
      const { linhasComErro } = cadeiaDeSaldos({ ...extrato, movimentos });
      if (!linhasComErro.some((linha) => linha.movimento === posicao)) {
        movimentos[posicao] = { ...novo, estado: 'ok' };
      }
    }
  }
  return { ...extrato, movimentos };
}

/** Uma correção ao estado de uma linha: marcá-la como verificada, ou desfazê-lo. */
export type CorrecaoEstado = Extract<CorrecaoMovimento, { readonly campo: 'estado' }>;

/**
 * "Marcar todas como verificadas" (como a app): uma correção do estado para `ok` por cada linha que,
 * com as correções feitas até aqui, não tem erro e está por verificar. Quem chama acrescenta-as ao
 * registo; desfazem-se tirando-as do registo ou com as correções de `desfazerMarcacao`. É uma pessoa
 * que o faz, em lote (R2).
 */
export function marcarTodasVerificadas(
  extrato: ExtratoLido,
  correcoes: readonly CorrecaoMovimento[],
): CorrecaoEstado[] {
  const corrigido = aplicarCorrecoes(extrato, correcoes);
  const porVerificar = new Set(
    linhasPorVerificar(corrigido, cadeiaDeSaldos(corrigido).linhasComErro),
  );
  return extrato.movimentos.flatMap((lido, movimento): CorrecaoEstado[] =>
    porVerificar.has(movimento)
      ? [{ movimento, campo: 'estado', valorLido: lido.estado, valorNovo: 'ok' }]
      : [],
  );
}

/**
 * Desfaz "marcar todas como verificadas": por cada correção de `marcadas`, uma correção do estado de
 * volta ao que a linha tinha antes de marcada, com as `anteriores` (as correções que já estavam no
 * registo quando se marcou). Esse estado pode não ser o lido: uma pessoa pode ter posto a rever uma
 * linha que o leitor deu como `ok`. Quem chama acrescenta-as ao registo.
 */
export function desfazerMarcacao(
  extrato: ExtratoLido,
  anteriores: readonly CorrecaoMovimento[],
  marcadas: readonly CorrecaoEstado[],
): CorrecaoEstado[] {
  const antes = aplicarCorrecoes(extrato, anteriores);
  return marcadas.map((marcada) => {
    const linha = antes.movimentos[marcada.movimento];
    if (linha === undefined) {
      throw new RangeError(
        `A correção refere o movimento ${marcada.movimento}, que não existe no extrato (tem ${extrato.movimentos.length} movimentos).`,
      );
    }
    if (marcada.valorNovo !== 'ok') {
      throw new RangeError(
        `A correção ao movimento ${marcada.movimento} não marca a linha como verificada (o estado novo não é ok).`,
      );
    }
    return { ...marcada, valorNovo: linha.estado };
  });
}
