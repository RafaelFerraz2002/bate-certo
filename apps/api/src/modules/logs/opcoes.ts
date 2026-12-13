// As opções do pino e do pino-http da API (ADR-004, secção 4; #50). Os logs levam identificadores
// (empresa 12, importação 345), nunca os dados. Três barreiras, da mais forte para a mais fraca:
// - os serializadores do pedido, da resposta e dos erros só deixam passar o que está na lista deles;
// - um erro passado ao logger nunca leva a mensagem, que vai para `msg` se ninguém a escrever;
// - o `redact` apaga os campos conhecidos com dados e os cabeçalhos com segredos, se alguém os
//   registar por engano.

import type { ServerResponse } from 'node:http';
import { stdTimeFunctions, type LevelWithSilent, type LogFn, type Logger } from 'pino';
import type { Options } from 'pino-http';
import type { NivelDeLog } from '../../config/index.ts';
import { serializarErro, serializarPedido, serializarResposta } from './serializadores.ts';

/**
 * Os nomes dos campos que levam dados de clientes no Bate Certo (modelo de domínio, esquema da base
 * de dados), mais os corpos e as queries dos pedidos e as passwords (#51).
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
  'password',
  'palavraPasse',
] as const;

/** Os cabeçalhos HTTP com segredos: o cookie da sessão e as credenciais. */
const CABECALHOS_COM_SEGREDOS = ['cookie', 'authorization', '["set-cookie"]'] as const;

/** O que fica no lugar de um campo apagado. */
const APAGADO = '[apagado]';

/** O campo em qualquer sítio até ao 4.º nível: `nif`, `*.nif`, `*.*.nif`, `*.*.*.nif`. */
function emQualquerNivel(campo: string): string[] {
  const separador = campo.startsWith('[') ? '' : '.';
  return [campo, `*${separador}${campo}`, `*.*${separador}${campo}`, `*.*.*${separador}${campo}`];
}

/** Os caminhos do `redact`: os campos com dados e os cabeçalhos com segredos, em qualquer nível. */
const CAMINHOS_APAGADOS = [...CAMPOS_COM_DADOS, ...CABECALHOS_COM_SEGREDOS].flatMap(
  emQualquerNivel,
);

/**
 * Um erro passado sozinho ao logger (`logger.error(erro)`) ia ter a mensagem dele como `msg`: passa a
 * ir em `err`, que só guarda o tipo e o sítio, com o tipo como `msg`.
 */
function semMensagemDoErro(this: Logger, argumentos: Parameters<LogFn>, metodo: LogFn): void {
  const [primeiro, ...resto] = argumentos as unknown[];
  if (!(primeiro instanceof Error)) {
    metodo.apply(this, argumentos);
    return;
  }
  const [mensagem = primeiro.name, ...valores] = resto;
  metodo.call(this, { err: primeiro }, mensagem as string, ...valores);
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
