// O que os logs técnicos guardam de um erro, de um pedido e de uma resposta (ADR-004, secção 4;
// #50). São listas do que entra, e não do que sai: um campo novo não chega aos logs sem passar por
// aqui. As mensagens dos erros ficam sempre de fora: são para quem usa a app e muitas levam dados
// (a do R4 do MT940 diz os dois saldos; a do pg diz a consulta e os valores).

import type { IncomingMessage, ServerResponse } from 'node:http';

/** Um erro nos logs: o tipo e o sítio (as linhas `at …` da stack), sem a mensagem. */
export interface ErroNosLogs {
  readonly tipo: string;
  readonly sitio: readonly string[];
  readonly causa?: ErroNosLogs;
}

/** Quantas causas se seguem, no máximo (`erro.cause`), para uma cadeia circular acabar. */
const MAXIMO_DE_CAUSAS = 4;

/** As linhas da stack que dizem onde foi: `at função (ficheiro:linha:coluna)`. */
function sitioDoErro(erro: Error): string[] {
  if (typeof erro.stack !== 'string') return [];
  // A stack começa por `Tipo: mensagem`, e a mensagem pode ter várias linhas: tira-se primeiro a
  // mensagem inteira, e só depois se escolhem as linhas do sítio.
  const semMensagem = erro.message === '' ? erro.stack : erro.stack.replace(erro.message, '');
  return semMensagem
    .split('\n')
    .map((linha) => linha.trim())
    .filter((linha) => linha.startsWith('at '));
}

/** O tipo e o sítio de um erro, e das suas causas; de outro valor, só o tipo do JavaScript. */
export function serializarErro(valor: unknown, causas = 0): ErroNosLogs {
  if (!(valor instanceof Error)) {
    return { tipo: valor === null ? 'null' : typeof valor, sitio: [] };
  }
  const resultado = { tipo: valor.name || 'Error', sitio: sitioDoErro(valor) };
  if (valor.cause === undefined || causas >= MAXIMO_DE_CAUSAS) return resultado;
  return { ...resultado, causa: serializarErro(valor.cause, causas + 1) };
}

/**
 * ⚠️ Um pedaço do caminho que se guarda: o nome de uma rota (minúsculas, algarismos e hífenes, como
 * as nossas, `mt940`) ou um identificador (um número até 8 algarismos; um NIF tem 9), e nunca com 5
 * ou mais algarismos seguidos dentro de um nome (um IBAN em minúsculas). O resto pode ser um dado (um
 * NIF, um IBAN, um nome), mesmo num pedido a uma rota que não existe, e fica `…`.
 */
const PEDACO_SEGURO = /^(?:[a-z][a-z0-9]*(?:-[a-z0-9]+)*|\d{1,8})$/;
const ALGARISMOS_SEGUIDOS = /\d{5}/;

/**
 * Um pedido nos logs: o id, o método e o caminho, sem a query (pode ter uma pesquisa), sem os
 * cabeçalhos e sem os pedaços do caminho que podem ser dados.
 */
export function serializarPedido(pedido: IncomingMessage & { originalUrl?: string }): {
  id: unknown;
  method: string | undefined;
  url: string;
} {
  const caminho = (pedido.originalUrl ?? pedido.url ?? '').split('?', 1)[0] ?? '';
  const seguro = caminho
    .split('/')
    .map((pedaco) =>
      pedaco === '' || (PEDACO_SEGURO.test(pedaco) && !ALGARISMOS_SEGUIDOS.test(pedaco))
        ? pedaco
        : '…',
    )
    .join('/');
  return { id: pedido.id, method: pedido.method, url: seguro };
}

/** Uma resposta nos logs: só o código do estado (os cabeçalhos podem ter o cookie da sessão). */
export function serializarResposta(resposta: ServerResponse): { statusCode: number } {
  return { statusCode: resposta.statusCode };
}
