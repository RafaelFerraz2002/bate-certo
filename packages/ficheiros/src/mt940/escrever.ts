// Portado da app Gabinete 1.10.30: app/parser.js (txCode, toMT940) e app/template.html (mt940Of,
// outName, uniqueNames). Mudanças: funções puras, fora da interface; dinheiro em Cents; escreve só um
// extrato que se pode exportar (a verificação do #84, que a app fazia na interface antes de cada
// mt940Of), por isso sem saldo inicial recusa (decisão do dono, #84; a app escrevia zero); o :62F: é
// o saldo calculado da verificação; o corte do :86: dá um aviso (a app cortava sem avisar); sem
// new Date(): sem datas, dá erro; o ano do :20: e do nome tem sempre 4 algarismos (AAAAMMDD); o nome
// não tem o nome do PDF para último recurso: sem IBAN nem conta, dá erro (o MT940 também não se
// escreve), e sem período usa a data do último movimento, como o :20:.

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

import { aammdd, ErroMt940, escreverMontante, MT940, textoSwift } from './regras.ts';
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
] as const);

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

const mesEDia = ({ mes, dia }: DataCivil): string => aammdd({ ano: 0, mes, dia }).slice(2);

/** As linhas `:61:` e `:86:` de um movimento, e o aviso, se o descritivo foi cortado. */
function linhasDoMovimento(m: MovimentoLido, i: number, avisos: string[]): string[] {
  const { larguraDaLinha, linhasDoDescritivo, fimDeLinha } = MT940;
  const numero = String(i + 1).padStart(4, '0');
  const pedacos = (textoSwift(m.descritivo) || MT940.descritivoVazio).match(
    new RegExp(`.{1,${larguraDaLinha}}`, 'g'),
  ) ?? [MT940.descritivoVazio];
  if (pedacos.length > linhasDoDescritivo) {
    avisos.push(
      `O descritivo do movimento ${i + 1} tem mais de ${larguraDaLinha * linhasDoDescritivo} caracteres e foi cortado no MT940.`,
    );
  }
  return [
    `:61:${aammdd(m.dataValor)}${mesEDia(m.dataLancamento)}${m.lado}${escreverMontante(m.valor)}${codigoTransacao(m.descritivo)}${MT940.referencia}//${numero}`,
    `:86:${pedacos.slice(0, linhasDoDescritivo).join(fimDeLinha)}`,
  ];
}

const minusculaInicial = (texto: string): string => texto.charAt(0).toLowerCase() + texto.slice(1);

/** O extrato com as correções, se se pode exportar; senão, o motivo, como erro. */
function extratoParaExportar(extrato: ExtratoLido, opcoes: OpcoesMt940) {
  const corrigido = aplicarCorrecoes(extrato, opcoes.correcoes ?? []);
  const zero = corrigido.movimentos.findIndex((m) => m.valor === 0);
  if (zero >= 0) {
    throw new ErroMt940(
      `O movimento ${zero + 1} tem o montante a zero: o MT940 não aceita linhas a zero. Corrija-o ou retire-o.`,
    );
  }
  const verificacao = verificarExtrato(corrigido);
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
 * o MT940 não passa a validação (por exemplo, sem IBAN nem conta).
 */
export function escreverMt940(extrato: ExtratoLido, opcoes: OpcoesMt940 = {}): Mt940Escrito {
  const { corrigido, inicial, final } = extratoParaExportar(extrato, opcoes);
  const { inicio, fim } = datasDoMt940(corrigido);
  if (inicio.ano === 1 && inicio.mes === 1 && inicio.dia === 1) {
    throw new ErroMt940(
      `O extrato começa a ${formatarData(inicio)}: não há dia anterior para o saldo inicial (:60F:).`,
    );
  }
  const { iban, numeroConta, numeroExtrato } = corrigido.metadados;
  const avisos: string[] = [];
  const linhas = [
    `:20:STMT${String(fim.ano).padStart(4, '0')}${mesEDia(fim)}`,
    `:25:${iban || numeroConta || ''}`,
    `:28C:${sequencia(numeroExtrato, inicio)}/1`,
    `:60F:${linhaDeSaldo(inicial, diaAnterior(inicio))}`,
    ...corrigido.movimentos.flatMap((m, i) => linhasDoMovimento(m, i, avisos)),
    `:62F:${linhaDeSaldo(final, fim)}`,
    `:64:${linhaDeSaldo(final, fim)}`,
    MT940.fimDoExtrato,
  ];
  const texto = `${linhas.join(MT940.fimDeLinha)}${MT940.fimDeLinha}`;
  const validacao = validarMt940(texto);
  if (!validacao.ok || validacao.movimentos !== corrigido.movimentos.length) {
    const motivo = validacao.erros[0] ?? 'o n.º de movimentos não confere';
    throw new ErroMt940(`O MT940 gerado não passou a validação: ${minusculaInicial(motivo)}`);
  }
  return { texto, avisos };
}

/**
 * ⚠️ Provisório (como a app): `MT940_<BANCO>_<últimos 8 do IBAN ou da conta>_<AAAAMM do fim>.txt`. O
 * banco vai sem acentos e com `_` no lugar do que não é letra nem algarismo; sem banco, `BANCO`.
 */
export function nomeFicheiroMt940(extrato: ExtratoLido): string {
  const { iban, numeroConta, banco } = extrato.metadados;
  const conta = iban || numeroConta;
  if (!conta) throw new ErroMt940('O extrato não tem IBAN nem n.º de conta: indique-o.');
  const { fim } = datasDoMt940(extrato);
  const semAcentos = (banco || 'BANCO').normalize('NFD').replace(/[̀-ͯ]/g, '');
  const nomeDoBanco = semAcentos.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const mes = String(fim.mes).padStart(2, '0');
  return `MT940_${nomeDoBanco}_${conta.slice(-8)}_${String(fim.ano).padStart(4, '0')}${mes}.txt`;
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
