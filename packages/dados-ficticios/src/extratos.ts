// Extratos bancários fictícios (#63): um extrato de uma conta num período, com movimentos plausíveis
// em português de Portugal, cujo saldo final é sempre o inicial mais a soma dos movimentos.

import { cents, somar, type Cents } from '@bate-certo/dinheiro';

import type { Aleatorio } from './aleatorio.ts';
import { diasNoMes, somarDias, data, compararDatas, type DataFicticia } from './datas.ts';
import { gerarMovimentos, type MovimentoBruto } from './extratos-movimentos.ts';
import type { ContaBancariaFicticia } from './gabinetes.ts';

export type TipoMovimento =
  | 'transferencia-recebida'
  | 'transferencia-emitida'
  | 'comissao'
  | 'imposto-selo'
  | 'debito-direto'
  | 'pagamento-servicos'
  | 'deposito'
  | 'levantamento';

export interface MovimentoFicticio {
  /** O dia do movimento (data de lançamento). */
  readonly dataLancamento: DataFicticia;
  /** O dia em que o dinheiro conta para os juros; igual ou poucos dias depois. */
  readonly dataValor: DataFicticia;
  /** R5: positivo é dinheiro que entra na conta; negativo, que sai. Nunca zero. */
  readonly valor: Cents;
  readonly descritivo: string;
  readonly tipo: TipoMovimento;
  /** O saldo da conta depois deste movimento. */
  readonly saldo: Cents;
}

export interface ExtratoFicticio {
  readonly conta: ContaBancariaFicticia;
  /** O primeiro e o último dia que o extrato cobre, inclusive. */
  readonly inicio: DataFicticia;
  readonly fim: DataFicticia;
  readonly saldoInicial: Cents;
  /** Sempre `saldoInicial` + Σ `movimentos[].valor`. */
  readonly saldoFinal: Cents;
  /** Por ordem de data de lançamento. */
  readonly movimentos: readonly MovimentoFicticio[];
  /**
   * Só nos extratos seguidos, no extrato a seguir a uma falta: os movimentos dos dias em falta, que
   * nenhum extrato mostra. Explicam a diferença entre o saldo final do extrato anterior e o saldo
   * inicial deste (o `saldo` do último é o `saldoInicial` deste extrato).
   */
  readonly movimentosEmFalta?: readonly MovimentoFicticio[];
}

export interface OpcoesExtrato {
  /** Por omissão, um mês inteiro. */
  readonly inicio?: DataFicticia;
  readonly fim?: DataFicticia;
  /** Quantos movimentos (por omissão, entre 8 e 25). */
  readonly movimentos?: number;
  readonly saldoInicial?: Cents;
  /** Quantos movimentos repetem o mesmo valor e sentido (por exemplo, salários iguais). */
  readonly valoresRepetidos?: number;
}

export interface OpcoesExtratosSeguidos extends Omit<OpcoesExtrato, 'fim'> {
  /** Quantos extratos seguidos da mesma conta. */
  readonly quantidade: number;
  /** Quantos dias cobre cada extrato (por omissão, um mês de calendário cada). */
  readonly diasPorExtrato?: number;
  /** Um buraco: falta o extrato dos dias seguintes ao extrato `depoisDe` (a contar do zero). */
  readonly falta?: { readonly depoisDe: number; readonly dias: number };
  /** Uma sobreposição: o extrato seguinte a `depoisDe` repete os últimos `dias` dias deste. */
  readonly sobreposicao?: { readonly depoisDe: number; readonly dias: number };
}

function fimDoMes(dia: DataFicticia): DataFicticia {
  return data(dia.ano, dia.mes, diasNoMes(dia.ano, dia.mes));
}

function validarMovimentos(movimentos: number | undefined): void {
  if (movimentos !== undefined && (!Number.isInteger(movimentos) || movimentos < 0)) {
    throw new RangeError(`O número de movimentos não pode ser negativo (recebido: ${movimentos}).`);
  }
}

/** Junta os saldos correntes aos movimentos e congela o extrato. */
function montarExtrato(
  conta: ContaBancariaFicticia,
  periodo: { readonly inicio: DataFicticia; readonly fim: DataFicticia },
  saldoInicial: Cents,
  brutos: readonly MovimentoBruto[],
): ExtratoFicticio {
  let saldo = saldoInicial;
  const movimentos = brutos.map((bruto) => {
    saldo = somar([saldo, bruto.valor]);
    return Object.freeze({ ...bruto, saldo });
  });
  return Object.freeze({
    conta,
    inicio: periodo.inicio,
    fim: periodo.fim,
    saldoInicial,
    saldoFinal: saldo,
    movimentos: Object.freeze(movimentos),
  });
}

function periodoPorOmissao(aleatorio: Aleatorio, opcoes: OpcoesExtrato) {
  const inicio =
    opcoes.inicio ??
    (opcoes.fim === undefined
      ? data(2026, aleatorio.inteiro(1, 12), 1)
      : data(opcoes.fim.ano, opcoes.fim.mes, 1));
  const fim = opcoes.fim ?? fimDoMes(inicio);
  if (compararDatas(fim, inicio) < 0) {
    throw new RangeError('O fim do extrato não pode ser antes do início.');
  }
  return { inicio, fim };
}

export function gerarExtrato(
  aleatorio: Aleatorio,
  conta: ContaBancariaFicticia,
  opcoes: OpcoesExtrato = {},
): ExtratoFicticio {
  validarMovimentos(opcoes.movimentos);
  const periodo = periodoPorOmissao(aleatorio, opcoes);
  const saldoInicial = opcoes.saldoInicial ?? cents(aleatorio.inteiro(50_000, 2_000_000));
  const brutos = gerarMovimentos(aleatorio, {
    ...periodo,
    quantos: opcoes.movimentos ?? aleatorio.inteiro(8, 25),
    valoresRepetidos: opcoes.valoresRepetidos ?? 0,
  });
  return montarExtrato(conta, periodo, saldoInicial, brutos);
}

function validarSeguidos(opcoes: OpcoesExtratosSeguidos): void {
  validarMovimentos(opcoes.movimentos);
  const positivo = (n: number): boolean => Number.isInteger(n) && n >= 1;
  if (!positivo(opcoes.quantidade)) {
    throw new RangeError('É preciso pelo menos um extrato.');
  }
  if (opcoes.diasPorExtrato !== undefined && !positivo(opcoes.diasPorExtrato)) {
    throw new RangeError('Cada extrato cobre pelo menos um dia.');
  }
  for (const buraco of [opcoes.falta, opcoes.sobreposicao]) {
    if (buraco !== undefined && !positivo(buraco.dias)) {
      throw new RangeError('A falta e a sobreposição têm pelo menos um dia.');
    }
  }
  validarPassagens(opcoes);
}

/** A falta e a sobreposição ficam entre dois extratos da lista, e nunca na mesma passagem. */
function validarPassagens({ falta, sobreposicao, quantidade }: OpcoesExtratosSeguidos): void {
  for (const passagem of [falta, sobreposicao]) {
    const { depoisDe } = passagem ?? { depoisDe: 0 };
    if (
      passagem !== undefined &&
      !(Number.isInteger(depoisDe) && depoisDe >= 0 && depoisDe <= quantidade - 2)
    ) {
      throw new RangeError(
        `depoisDe tem de ser um extrato com um seguinte, de 0 a ${quantidade - 2} (recebido: ${depoisDe}).`,
      );
    }
  }
  if (falta !== undefined && falta.depoisDe === sobreposicao?.depoisDe) {
    throw new RangeError('Uma falta e uma sobreposição não podem ser na mesma passagem.');
  }
}

/** Os movimentos dos dias em falta, com o saldo corrente: contam, mas nenhum extrato os mostra. */
function movimentosDosDiasEmFalta(
  aleatorio: Aleatorio,
  inicio: DataFicticia,
  dias: number,
  opcoes: OpcoesExtratosSeguidos,
  saldoAntes: Cents,
): readonly MovimentoFicticio[] {
  const brutos = gerarMovimentos(aleatorio, {
    inicio,
    fim: somarDias(inicio, dias - 1),
    quantos: Math.max(1, Math.round(((opcoes.movimentos ?? 16) * dias) / 30)),
    valoresRepetidos: 0,
  });
  let saldo = saldoAntes;
  return Object.freeze(
    brutos.map((bruto) => {
      saldo = somar([saldo, bruto.valor]);
      return Object.freeze({ ...bruto, saldo });
    }),
  );
}

interface Estado {
  /** O primeiro dia ainda por cobrir. */
  readonly cursor: DataFicticia;
  /** O saldo no fim do dia anterior ao cursor. */
  readonly saldo: Cents;
  readonly extratos: readonly ExtratoFicticio[];
  /** Os movimentos de uma falta logo antes do cursor, para o próximo extrato os levar. */
  readonly emFalta?: readonly MovimentoFicticio[];
}

/** O buraco que começa neste extrato (se houver): o saldo avança sem que nenhum extrato o mostre. */
function aplicarFalta(
  aleatorio: Aleatorio,
  estado: Estado,
  opcoes: OpcoesExtratosSeguidos,
  i: number,
) {
  const falta = opcoes.falta?.depoisDe === i - 1 ? opcoes.falta : undefined;
  if (falta === undefined) return estado;
  const emFalta = movimentosDosDiasEmFalta(
    aleatorio.derivar('falta'),
    estado.cursor,
    falta.dias,
    opcoes,
    estado.saldo,
  );
  return {
    ...estado,
    saldo: emFalta.at(-1)?.saldo ?? estado.saldo,
    cursor: somarDias(estado.cursor, falta.dias),
    emFalta,
  };
}

/** A sobreposição (se houver): o início recua e o saldo inicial é o de antes dos dias repetidos. */
function aplicarSobreposicao(estado: Estado, opcoes: OpcoesExtratosSeguidos, i: number) {
  const anterior = estado.extratos[i - 1];
  const sobreposicao = opcoes.sobreposicao?.depoisDe === i - 1 ? opcoes.sobreposicao : undefined;
  if (anterior === undefined || sobreposicao === undefined) {
    return { inicio: estado.cursor, saldoInicial: estado.saldo, repetidos: [] };
  }
  const desde = somarDias(anterior.fim, 1 - sobreposicao.dias);
  const inicio = compararDatas(desde, anterior.inicio) < 0 ? anterior.inicio : desde;
  const repetidos = anterior.movimentos.filter((m) => compararDatas(m.dataLancamento, inicio) >= 0);
  const saldoInicial = somar([estado.saldo, ...repetidos.map((m) => cents(0 - m.valor))]);
  return { inicio, saldoInicial, repetidos: repetidos.map(semSaldo) };
}

function proximoExtrato(
  aleatorio: Aleatorio,
  conta: ContaBancariaFicticia,
  opcoes: OpcoesExtratosSeguidos,
  anterior: Estado,
  i: number,
): Estado {
  const sorteio = aleatorio.derivar(`extrato-${i}`);
  const estado = aplicarFalta(sorteio, anterior, opcoes, i);
  const { cursor } = estado;
  const fim =
    opcoes.diasPorExtrato === undefined
      ? fimDoMes(cursor)
      : somarDias(cursor, opcoes.diasPorExtrato - 1);
  const novos = gerarMovimentos(sorteio, {
    inicio: cursor,
    fim,
    quantos: opcoes.movimentos ?? sorteio.inteiro(8, 25),
    valoresRepetidos: opcoes.valoresRepetidos ?? 0,
  });
  const { inicio, saldoInicial, repetidos } = aplicarSobreposicao(estado, opcoes, i);
  const montado = montarExtrato(conta, { inicio, fim }, saldoInicial, [...repetidos, ...novos]);
  const extrato =
    estado.emFalta === undefined
      ? montado
      : Object.freeze({ ...montado, movimentosEmFalta: estado.emFalta });
  return {
    cursor: somarDias(fim, 1),
    saldo: extrato.saldoFinal,
    extratos: [...estado.extratos, extrato],
  };
}

export function gerarExtratosSeguidos(
  aleatorio: Aleatorio,
  conta: ContaBancariaFicticia,
  opcoes: OpcoesExtratosSeguidos,
): readonly ExtratoFicticio[] {
  validarSeguidos(opcoes);
  let estado: Estado = {
    cursor: periodoPorOmissao(aleatorio, opcoes).inicio,
    saldo: opcoes.saldoInicial ?? cents(aleatorio.inteiro(50_000, 2_000_000)),
    extratos: [],
  };
  for (let i = 0; i < opcoes.quantidade; i++) {
    estado = proximoExtrato(aleatorio, conta, opcoes, estado, i);
  }
  return Object.freeze(estado.extratos);
}

function semSaldo(movimento: MovimentoFicticio): MovimentoBruto {
  const { dataLancamento, dataValor, valor, descritivo, tipo } = movimento;
  return { dataLancamento, dataValor, valor, descritivo, tipo };
}
