// As opções do pino e do pino-http da API (ADR-004, secção 4; #50). Os logs levam identificadores
// (empresa 12, importação 345), nunca os dados. Três barreiras, da mais forte para a mais fraca:
// - os serializadores do pedido, da resposta e dos erros só deixam passar o que está na lista deles;
// - um erro passado ao logger, em qualquer campo, fica só com o tipo e o sítio, e a sua mensagem
//   nunca vai para `msg`;
// - o `redact` apaga os campos conhecidos com dados e os cabeçalhos com segredos, se alguém os
//   registar por engano.

import type { ServerResponse } from 'node:http';
import { stdTimeFunctions, type LevelWithSilent, type LogFn, type Logger } from 'pino';
import type { Options } from 'pino-http';
import type { NivelDeLog } from '../../config/index.ts';
import { serializarErro, serializarPedido, serializarResposta } from './serializadores.ts';

/**
 * Os nomes dos campos que levam dados de clientes no Bate Certo (modelo de domínio, esquema da base
 * de dados), mais os corpos e as queries dos pedidos, as passwords (#51) e os campos dos erros do pg
 * e do drizzle que citam os valores da consulta (`detail`, `params`, `where`).
 */
export const CAMPOS_COM_DADOS = [
  'nif',
  'iban',
  'nome',
  'morada',
  'descritivo',
  'descricao',
  'texto',
  'conteudo',
  'valor',
  'montante',
  'saldo',
  'saldoInicial',
  'saldoFinal',
  'debito',
  'credito',
  'referencia',
  'numeroDocumento',
  'body',
  'query',
  'params',
  'detail',
  'where',
  'password',
  'palavraPasse',
] as const;

/** Os cabeçalhos HTTP com segredos: o cookie da sessão e as credenciais. */
const CABECALHOS_COM_SEGREDOS = ['cookie', 'authorization', '["set-cookie"]'] as const;

/** O que fica no lugar de um campo apagado. */
const APAGADO = '[apagado]';

/** Até que nível se procuram os campos com dados e os erros: `nif`, `*.nif`, …, `*.*.*.*.nif`. */
const NIVEIS = 5;

/** O campo em qualquer sítio até ao 5.º nível (o LoggerDoNest põe os objetos em `objeto`). */
function emQualquerNivel(campo: string): string[] {
  const separador = campo.startsWith('[') ? '' : '.';
  return Array.from({ length: NIVEIS }, (_, nivel) =>
    nivel === 0 ? campo : `${'*.'.repeat(nivel - 1)}*${separador}${campo}`,
  );
}

/** Os caminhos do `redact`: os campos com dados e os cabeçalhos com segredos, em qualquer nível. */
const CAMINHOS_APAGADOS = [...CAMPOS_COM_DADOS, ...CABECALHOS_COM_SEGREDOS].flatMap(
  emQualquerNivel,
);

/** Um objeto literal (`{ … }`), e não uma instância de uma classe (uma data, uma resposta HTTP). */
function eObjetoSimples(valor: unknown): valor is Record<string, unknown> {
  if (typeof valor !== 'object' || valor === null) return false;
  const prototipo: unknown = Object.getPrototypeOf(valor);
  return prototipo === Object.prototype || prototipo === null;
}

/**
 * O valor com cada erro lá dentro trocado pelo tipo e o sítio. O pino só serializa o `err`; um erro
 * noutro campo (`{ erro }`) ia inteiro, com os campos próprios: o `detail` do pg, os `params` do
 * drizzle. As instâncias de outras classes apagam-se: o que levam dentro (um erro, o conteúdo de um
 * ficheiro num Buffer) não passava por aqui. As datas ficam.
 */
function semErrosDentro(valor: unknown, nivel = 0): unknown {
  if (valor instanceof Error) return serializarErro(valor);
  if (valor instanceof Date) return valor;
  const lista = Array.isArray(valor);
  if (!lista && !eObjetoSimples(valor)) {
    return typeof valor === 'object' && valor !== null ? APAGADO : valor;
  }
  // Os campos de um objeto mais fundo ficavam fora do alcance do redact: apaga-se o objeto todo.
  if (nivel >= NIVEIS) return APAGADO;
  if (lista) return valor.map((item) => semErrosDentro(item, nivel + 1));
  return Object.fromEntries(
    Object.entries(valor).map(([campo, item]) => [campo, semErrosDentro(item, nivel + 1)]),
  );
}

/**
 * Antes de cada linha: os erros fora do `err` ficam só com o tipo e o sítio, e um erro sem uma
 * mensagem nossa (`logger.error(erro)` ou `logger.error({ err })`) fica com o tipo como `msg`; o
 * pino punha lá a mensagem do erro. O `err` fica para o serializador, que também recebe o erro do
 * pedido (`res.err`) pelo pino-http.
 */
function semMensagemDoErro(this: Logger, argumentos: Parameters<LogFn>, metodo: LogFn): void {
  const [primeiro, ...resto] = argumentos as unknown[];
  const objeto = primeiro instanceof Error ? { err: primeiro } : primeiro;
  if (!eObjetoSimples(objeto)) {
    metodo.apply(this, argumentos);
    return;
  }
  // O `err`, o `req` e o `res` ficam para os serializadores, que só deixam passar a sua lista.
  const { err, req, res, ...outros } = objeto;
  const limpo = {
    ...(semErrosDentro(outros) as object),
    ...(req === undefined ? {} : { req }),
    ...(res === undefined ? {} : { res }),
    ...(err === undefined ? {} : { err }),
  };
  // Sem mensagem (ou com `undefined`), o pino usava a do erro.
  const mensagem =
    resto[0] === undefined && err !== undefined
      ? [serializarErro(err).tipo, ...resto.slice(1)]
      : resto;
  metodo.apply(this, [limpo, ...mensagem] as Parameters<LogFn>);
}

/**
 * O nível de cada pedido: `error` com um erro (o da resposta, `res.err`, vem do FiltroDeErros) ou
 * um 5xx, `warn` com um 4xx, senão `info`.
 */
function nivelDoPedido(
  _pedido: unknown,
  resposta: ServerResponse & { err?: unknown },
  erro?: Error,
): LevelWithSilent {
  if (erro !== undefined || resposta.err !== undefined || resposta.statusCode >= 500) {
    return 'error';
  }
  return resposta.statusCode >= 400 ? 'warn' : 'info';
}

export function opcoesDoPinoHttp(nivel: NivelDeLog): Options {
  return {
    level: nivel,
    timestamp: stdTimeFunctions.isoTime,
    redact: { paths: CAMINHOS_APAGADOS, censor: APAGADO },
    // Os nossos serializadores recebem o pedido, a resposta e o erro tal como são, e não a versão do
    // pino-std-serializers, que já traz os cabeçalhos, a query e a mensagem.
    wrapSerializers: false,
    serializers: { err: serializarErro, req: serializarPedido, res: serializarResposta },
    hooks: { logMethod: semMensagemDoErro },
    customLogLevel: nivelDoPedido,
  };
}
