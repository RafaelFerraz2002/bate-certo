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

/** Um identificador no caminho: um número até 8 algarismos (um NIF tem 9). */
const IDENTIFICADOR = /^\d{1,8}$/;
/** Um pedaço de uma rota que é um parâmetro (`:empresa`) ou um padrão (`*resto`, `{/:x}`). */
const PARAMETRO_DE_ROTA = /[:*?(){}]/;

/** O pedido do Express, com a app e as rotas que o Nest lá registou. */
interface PedidoDoExpress extends IncomingMessage {
  readonly originalUrl?: string;
  readonly app?: {
    readonly router?: { readonly stack?: readonly { route?: { path?: unknown } }[] };
  };
}

/** Os caminhos das rotas registadas no Express, aos pedaços. Sem o Express, não há nenhum. */
function rotasRegistadas(pedido: PedidoDoExpress): string[][] {
  return (pedido.app?.router?.stack ?? []).flatMap(({ route }) =>
    typeof route?.path === 'string' ? [route.path.split('/')] : [],
  );
}

/**
 * Se o pedaço `i` do caminho é o nome de uma rota (`api`, `empresas`, `mt940`): uma rota registada
 * tem esse nome nesse sítio, e os nomes antes dele também batem com o caminho. Um parâmetro da rota
 * (`:empresa`) aceita qualquer pedaço, mas nunca fica como nome.
 */
function eNomeDeRota(pedacos: readonly string[], i: number, rotas: readonly string[][]): boolean {
  return rotas.some(
    (rota) =>
      rota[i] === pedacos[i] &&
      !PARAMETRO_DE_ROTA.test(String(rota[i])) &&
      rota.slice(0, i).every((parte, j) => PARAMETRO_DE_ROTA.test(parte) || parte === pedacos[j]),
  );
}

/**
 * Um pedido nos logs: o id, o método e o caminho, sem a query (pode ter uma pesquisa), sem os
 * cabeçalhos e sem os pedaços do caminho que podem ser dados.
 *
 * ⚠️ Do caminho só ficam os nomes das rotas registadas, no seu sítio, e os identificadores (até 8
 * algarismos). O resto pode ser um dado (um NIF, um IBAN, um nome, mesmo em minúsculas e com
 * hífenes), também num pedido a uma rota que não existe, e fica `…`. O pino-http regista o pedido
 * antes de o Express escolher a rota, por isso compara-se com todas as rotas.
 */
export function serializarPedido(pedido: PedidoDoExpress): {
  id: unknown;
  method: string | undefined;
  url: string;
} {
  const caminho = (pedido.originalUrl ?? pedido.url ?? '').split('?', 1)[0] ?? '';
  const rotas = rotasRegistadas(pedido);
  const pedacos = caminho.split('/');
  const seguro = pedacos
    .map((pedaco, i) =>
      pedaco === '' || IDENTIFICADOR.test(pedaco) || eNomeDeRota(pedacos, i, rotas) ? pedaco : '…',
    )
    .join('/');
  return { id: pedido.id, method: pedido.method, url: seguro };
}

/** Uma resposta nos logs: só o código do estado (os cabeçalhos podem ter o cookie da sessão). */
export function serializarResposta(resposta: ServerResponse): { statusCode: number } {
  return { statusCode: resposta.statusCode };
}
