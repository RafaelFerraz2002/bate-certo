// Portado da app Gabinete 1.10.30: app/parser.js (txCode, toMT940) e app/template.html (mt940Of,
// outName, uniqueNames). Mudanças: funções puras, fora da interface; dinheiro em Cents; escreve só um
// extrato que se pode exportar (a verificação do #84, que a app fazia na interface antes de cada
// mt940Of), por isso sem saldo inicial recusa (decisão do dono, #84; a app escrevia zero); o :62F: é
// o saldo calculado da verificação; o corte do :86: dá um aviso (a app cortava sem avisar); sem
// new Date(): sem datas, dá erro; o ano do :20: e do nome tem sempre 4 algarismos (AAAAMMDD); o nome
// não tem o nome do PDF para último recurso: sem IBAN nem conta, dá erro (o MT940 também não se
// escreve), e sem período usa a data do último movimento, como o :20:; nenhuma linha de continuação
// do :86: começa por `-` nem por um campo (`:20:`, `:61:`, `:62F:`…): o corte recua (erro da app,
// decisão do dono no PR #148, 2026-12-12).

import type { Cents } from '@bate-certo/dinheiro';
import {
  aplicarCorrecoes,
  diaAnterior,
  formatarData,
  motivoParaNaoExportar,
  normalizarTexto,
  verificarExtrato,
  type CorrecaoMovimento,
  type DataCivil,
  type ExtratoLido,
  type MovimentoLido,
} from '@bate-certo/dominio';

import { aaaammdd, aammdd, ErroMt940, escreverMontante, MT940, textoSwift } from './regras.ts';
import { validarMt940 } from './validar.ts';

/** Os códigos da transação do `:61:`: `N` e 3 letras. */
export type CodigoTransacao = 'NTAX' | 'NCHG' | 'NSAL' | 'NDDT' | 'NINT' | 'NCHK' | 'NTRF' | 'NMSC';

/**
 * ⚠️ Provisório (como a app): as palavras de cada código da transação, sobre o descritivo sem acentos e
 * em maiúsculas, por esta ordem; o primeiro que bate ganha e, sem nenhum, é `NMSC`.
 */
export const CODIGOS_TRANSACAO: readonly (readonly [CodigoTransacao, RegExp])[] = Object.freeze([
  [
    'NTAX',
    /IMPOSTO|I\.? ?SELO|IMP\.? ?SELO|PAG\.? ?DUC|^PTU|\bTSU\b|\bDUC\b|SEG\.? ?SOCIAL|AT - AUTORIDADE/,
  ],
  ['NCHG', /^COM\b|^COM\.|COMISS|MANUT|DESPESAS? DE/],
  ['NSAL', /VENCIMENTO|ORDENADO|SALARIO/],
  ['NDDT', /^(DD|SEPA DD)\b|DEB\.? ?DIR|DEBITO DIRE[C]?TO|COBRANCA SDD|\bSDD\b/],
  ['NINT', /JURO/],
  ['NCHK', /^(LEV|LEVANT)|LEVANTAMENTO|\bATM\b|CHEQUE/],
  ['NTRF', /^(TRF|TRANSF|1\/|TR-|TRECR|TRFCR|IPS)|\bTRF\b|TRANSFER|SEPA CT|SEPA\+/],
]);

/** O código da transação de um movimento, pelas palavras do descritivo. */
export function codigoTransacao(descritivo: string): CodigoTransacao {
  const normalizado = normalizarTexto(descritivo);
  return CODIGOS_TRANSACAO.find(([, palavras]) => palavras.test(normalizado))?.[0] ?? 'NMSC';
}

export interface OpcoesMt940 {
  /** As correções da pessoa ao extrato lido (#84), aplicadas antes de verificar e de escrever. */
  readonly correcoes?: readonly CorrecaoMovimento[];
}

export interface Mt940Escrito {
  /** O ficheiro, só com ASCII, com CRLF e a acabar em `-`. */
  readonly texto: string;
  /** Em português: os descritivos cortados. */
  readonly avisos: readonly string[];
}

/** O fim e o início do MT940: os do período ou, sem ele, o dia do último movimento (como a app). */
function datasDoMt940(extrato: ExtratoLido): {
  readonly inicio: DataCivil;
  readonly fim: DataCivil;
} {
  const fim = extrato.periodo?.fim ?? extrato.movimentos.at(-1)?.dataLancamento;
  if (fim === undefined) {
    throw new ErroMt940(
      'O extrato não tem período nem movimentos: sem datas não se escreve o MT940.',
    );
  }
  return { inicio: extrato.periodo?.inicio ?? fim, fim };
}

/** Uma parte com até 4 caracteres e abaixo de 1000, só com algarismos (vazia conta como zero). */
const parteCurta = (parte: string): boolean =>
  parte.length <= 4 && /^\d*$/.test(parte) && Number.parseInt(parte || '0', 10) < 1000;

/**
 * ⚠️ Provisório (como a app): o n.º do `:28C:`, a primeira parte do n.º do extrato (separado por `/`)
 * com até 4 caracteres e abaixo de 1000 (ou o n.º todo, se nenhuma for), sem zeros à esquerda; sem
 * n.º, ou se dá zero, o mês do início.
 */
function sequencia(numeroExtrato: string | undefined, inicio: DataCivil): string {
  if (!numeroExtrato) return String(inicio.mes);
  const escolhida = numeroExtrato.split('/').find(parteCurta) || numeroExtrato;
  return String(Number.parseInt(escolhida, 10) || inicio.mes);
}

const linhaDeSaldo = (valor: Cents, dia: DataCivil): string =>
  `${valor < 0 ? 'D' : 'C'}${aammdd(dia)}${MT940.moeda}${escreverMontante(valor)}`;

const mesEDia = (data: DataCivil): string => aammdd(data).slice(2);

/** O IBAN ou, sem ele, o n.º da conta; sem nenhum, não há MT940 nem nome. */
function contaDoExtrato({ iban, numeroConta }: ExtratoLido['metadados']): string {
  const conta = iban || numeroConta;
  if (!conta) throw new ErroMt940('O extrato não tem IBAN nem n.º de conta: indique-o.');
  return conta;
}

/** O dia antes do início, para o :60F:. */
function diaDoSaldoInicial(inicio: DataCivil): DataCivil {
  try {
    return diaAnterior(inicio);
  } catch {
    throw new ErroMt940(
      `O extrato começa a ${formatarData(inicio)}: não há dia anterior para o saldo inicial (:60F:).`,
    );
  }
}

/** O que não pode abrir uma linha de continuação do :86:: o `-` do fim do extrato ou um campo. */
const INICIO_PROIBIDO = /^(?:-|:\d{2}[A-Z]?:)/;

/**
 * O descritivo em pedaços de uma linha, todos (o :86: só leva os primeiros). Corta-se a cada 65
 * caracteres, como a app, menos quando o pedaço seguinte começaria por `-` ou por um campo (`:20:`,
 * `:61:`, `:62F:`…): aí o corte recua até ao último sítio seguro, e a junção dos pedaços dá o mesmo
 * texto. Se não houver nenhum na linha (uma linha inteira de `-`), o pedaço seguinte leva um espaço
 * à frente (erro da app, decisão do dono no PR #148).
 */
function pedacosDoDescritivo(descritivo: string): string[] {
  const { larguraDaLinha } = MT940;
  const pedacos: string[] = [];
  let resto = textoSwift(descritivo) || MT940.descritivoVazio;
  while (resto.length > larguraDaLinha) {
    let corte = larguraDaLinha;
    while (corte > 1 && INICIO_PROIBIDO.test(resto.slice(corte))) corte--;
    if (INICIO_PROIBIDO.test(resto.slice(corte))) {
      pedacos.push(resto.slice(0, larguraDaLinha));
      resto = ` ${resto.slice(larguraDaLinha)}`;
    } else {
      pedacos.push(resto.slice(0, corte));
      resto = resto.slice(corte);
    }
  }
  return [...pedacos, resto];
}

/** As linhas `:61:` e `:86:` de um movimento. */
function linhasDoMovimento(m: MovimentoLido, i: number): string[] {
  const numero = String(i + 1).padStart(4, '0');
  const pedacos = pedacosDoDescritivo(m.descritivo).slice(0, MT940.linhasDoDescritivo);
  return [
    `:61:${aammdd(m.dataValor)}${mesEDia(m.dataLancamento)}${m.lado}${escreverMontante(m.valor)}${codigoTransacao(m.descritivo)}${MT940.referencia}//${numero}`,
    `:86:${pedacos.join(MT940.fimDeLinha)}`,
  ];
}

/** Um aviso por descritivo cortado no :86:. */
function avisosDeCorte(movimentos: readonly MovimentoLido[]): string[] {
  const { larguraDaLinha, linhasDoDescritivo } = MT940;
  return movimentos.flatMap((m, i) =>
    pedacosDoDescritivo(m.descritivo).length > linhasDoDescritivo
      ? [
          `O descritivo do movimento ${i + 1} não cabe em ${linhasDoDescritivo} linhas de ${larguraDaLinha} caracteres e foi cortado no MT940.`,
        ]
      : [],
  );
}

const minusculaInicial = (texto: string): string => texto.charAt(0).toLowerCase() + texto.slice(1);

/** O extrato com as correções, se se pode exportar; senão, o motivo, como erro. */
/** Os erros do domínio (um movimento inválido, uma correção de outro extrato) como `ErroMt940`. */
function comoErroMt940<T>(passo: () => T): T {
  try {
    return passo();
  } catch (erro) {
    throw erro instanceof RangeError ? new ErroMt940(erro.message) : erro;
  }
}

/** A posição do primeiro movimento que fica a zero depois das correções, ou -1. */
function movimentoAZero(extrato: ExtratoLido, correcoes: readonly CorrecaoMovimento[]): number {
  const valores: number[] = extrato.movimentos.map((m) => m.valor);
  for (const correcao of correcoes) {
    if (correcao.campo === 'valor' && correcao.movimento in valores) {
      valores[correcao.movimento] = correcao.valorNovo;
    }
  }
  return valores.indexOf(0);
}

function extratoParaExportar(extrato: ExtratoLido, opcoes: OpcoesMt940) {
  const correcoes = opcoes.correcoes ?? [];
  const zero = movimentoAZero(extrato, correcoes);
  if (zero >= 0) {
    throw new ErroMt940(
      `O movimento ${zero + 1} tem o montante a zero: o MT940 não aceita linhas a zero. Corrija-o ou retire-o.`,
    );
  }
  const corrigido = comoErroMt940(() => aplicarCorrecoes(extrato, correcoes));
  const verificacao = comoErroMt940(() => verificarExtrato(corrigido));
  const motivo = motivoParaNaoExportar(verificacao);
  if (motivo !== null || corrigido.saldoInicial === undefined) throw new ErroMt940(motivo ?? '');
  return {
    corrigido,
    inicial: corrigido.saldoInicial.valor,
    final: verificacao.saldoFinalCalculado,
  };
}

/**
 * ⚠️ Provisório (como a app): escreve o MT940 de um extrato que se pode exportar (`verificarExtrato`,
 * #84), com as correções da pessoa, e relê-o com `validarMt940`. O `:62F:` e o `:64:` levam o saldo
 * calculado. Dá `ErroMt940` se o extrato não se pode exportar, tem uma linha a zero, não tem datas ou
 * não tem IBAN nem conta, ou o MT940 não passa a validação.
 */
export function escreverMt940(extrato: ExtratoLido, opcoes: OpcoesMt940 = {}): Mt940Escrito {
  const { corrigido, inicial, final } = extratoParaExportar(extrato, opcoes);
  const { inicio, fim } = datasDoMt940(corrigido);
  const saldoFinal = linhaDeSaldo(final, fim);
  const linhas = [
    `:20:STMT${aaaammdd(fim)}`,
    `:25:${contaDoExtrato(corrigido.metadados)}`,
    `:28C:${sequencia(corrigido.metadados.numeroExtrato, inicio)}/1`,
    `:60F:${linhaDeSaldo(inicial, diaDoSaldoInicial(inicio))}`,
    ...corrigido.movimentos.flatMap(linhasDoMovimento),
    `:62F:${saldoFinal}`,
    `:64:${saldoFinal}`,
    MT940.fimDoExtrato,
  ];
  const texto = `${linhas.join(MT940.fimDeLinha)}${MT940.fimDeLinha}`;
  const validacao = validarMt940(texto);
  if (!validacao.ok || validacao.movimentos !== corrigido.movimentos.length) {
    const motivo = validacao.erros[0] ?? 'o n.º de movimentos não confere';
    throw new ErroMt940(`O MT940 gerado não passou a validação: ${minusculaInicial(motivo)}`);
  }
  return { texto, avisos: avisosDeCorte(corrigido.movimentos) };
}

/**
 * ⚠️ Provisório (como a app): `MT940_<BANCO>_<últimos 8 do IBAN ou da conta>_<AAAAMM do fim>.txt`. O
 * banco vai sem acentos e com `_` no lugar do que não é letra nem algarismo; sem banco, `BANCO`.
 */
export function nomeFicheiroMt940(extrato: ExtratoLido): string {
  const conta = contaDoExtrato(extrato.metadados);
  const { fim } = datasDoMt940(extrato);
  const banco = textoSwift(extrato.metadados.banco || 'BANCO')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return `MT940_${banco}_${conta.slice(-8)}_${aaaammdd(fim).slice(0, 6)}.txt`;
}

/** Os nomes de vários MT940 (como a app): um nome repetido leva `_2`, `_3`… antes do `.txt`. */
export function nomesFicheirosMt940(extratos: readonly ExtratoLido[]): string[] {
  const vistos = new Map<string, number>();
  return extratos.map((extrato) => {
    const nome = nomeFicheiroMt940(extrato);
    const vezes = (vistos.get(nome) ?? 0) + 1;
    vistos.set(nome, vezes);
    return vezes === 1 ? nome : nome.replace(/\.txt$/, `_${vezes}.txt`);
  });
}
