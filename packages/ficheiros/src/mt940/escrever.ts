// Portado da app Gabinete 1.10.30: app/parser.js (txCode, toMT940) e app/template.html (mt940Of,
// outName, uniqueNames). Mudanças: funções puras, fora da interface; dinheiro em Cents; escreve só
// um extrato que se pode exportar (a verificação do #84, que a app fazia na interface antes de cada
// mt940Of), por isso sem saldo inicial recusa (decisão do dono, #84; a app escrevia zero); o :62F:
// é o saldo calculado da verificação; sem new Date(): sem datas, dá erro; o ano do :20: e do nome
// tem sempre 4 algarismos (AAAAMMDD); o nome não tem o nome do PDF para último recurso: sem IBAN
// nem conta, dá erro (o MT940 também não se escreve), e sem período usa a data do último movimento,
// como o :20:; o :86: tem uma só linha, com os primeiros 65 caracteres do descritivo, e o corte dá
// um aviso (a app cortava sem avisar e escrevia até 6 linhas de 65 e o Primavera só guarda uma, a
// 2.ª, e perde o início: erro da app, decisão do dono no #156, 2026-12-12); o saldo inicial
// negativo sai como a app (`:60F:D…`, norma SWIFT), mas dá um aviso, porque o Primavera o lê como
// positivo e a coluna Saldo fica errada (decisão do dono no #157, 2026-12-12).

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
  /** Em português: o saldo inicial negativo (primeiro) e os descritivos cortados. */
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

/** O texto do :86: (`MT940`, em `regras.ts`) e se o descritivo ficou cortado. */
function descritivoDoMt940(descritivo: string): {
  readonly linha: string;
  readonly cortado: boolean;
} {
  const { larguraDaLinha, descritivoVazio } = MT940;
  const swift = textoSwift(descritivo) || descritivoVazio;
  return { linha: swift.slice(0, larguraDaLinha), cortado: swift.length > larguraDaLinha };
}

/** As linhas `:61:` e `:86:` de um movimento. */
function linhasDoMovimento(m: MovimentoLido, i: number): string[] {
  const numero = String(i + 1).padStart(4, '0');
  return [
    `:61:${aammdd(m.dataValor)}${mesEDia(m.dataLancamento)}${m.lado}${escreverMontante(m.valor)}${codigoTransacao(m.descritivo)}${MT940.referencia}//${numero}`,
    `:86:${descritivoDoMt940(m.descritivo).linha}`,
  ];
}

/**
 * ⚠️ O aviso do saldo inicial negativo: o :60F: segue a norma SWIFT (`D`), mas no teste de importação
 * na empresa de demonstração (2026-12-12) o Primavera leu-o como positivo, sem avisar, e a coluna
 * Saldo ficou errada; o saldo final (`:62F:D…`) foi bem lido. Fica assim até se saber o que o
 * Primavera aceita (decisão do dono, #157).
 */
const AVISO_SALDO_INICIAL_NEGATIVO =
  'Este extrato começa com saldo negativo: no Primavera, o saldo inicial aparece como positivo e a coluna Saldo fica errada. Os movimentos e o saldo final estão certos.';

/** Um aviso por descritivo cortado no :86:. */
function avisosDeCorte(movimentos: readonly MovimentoLido[]): string[] {
  const { larguraDaLinha } = MT940;
  return movimentos.flatMap((m, i) =>
    descritivoDoMt940(m.descritivo).cortado
      ? [
          `O descritivo do movimento ${i + 1} tem mais de ${larguraDaLinha} caracteres: no MT940 vão só os primeiros ${larguraDaLinha}.`,
        ]
      : [],
  );
}

const minusculaInicial = (texto: string): string => texto.charAt(0).toLowerCase() + texto.slice(1);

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

/** O extrato com as correções, se se pode exportar; senão, o motivo, como erro. */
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
  const avisoDoSaldo = inicial < 0 ? [AVISO_SALDO_INICIAL_NEGATIVO] : [];
  return { texto, avisos: [...avisoDoSaldo, ...avisosDeCorte(corrigido.movimentos)] };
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
