// Os erros que chegam ao Nest sem ser uma HttpException (ADR-004, secção 4; #50). O filtro base do
// Nest responde 500 e escreve o erro num log à parte; este responde da mesma maneira, mas entrega o
// erro ao pino-http, que o junta à linha do pedido (com o id, o caminho e o estado), só com o tipo e
// o sítio (serializarErro).

import { Catch, type ArgumentsHost, type HttpServer } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';

/** A resposta do Node, onde o pino-http procura o erro do pedido (`res.err`). */
interface RespostaComErro {
  err?: unknown;
}

@Catch()
export class FiltroDeErros extends BaseExceptionFilter {
  override handleUnknownError(
    excecao: unknown,
    host: ArgumentsHost,
    applicationRef: HttpServer,
  ): void {
    const resposta = host.getArgByIndex<RespostaComErro>(1);
    resposta.err = excecao;
    // O mesmo corpo do filtro base: o estado e a mensagem de um erro HTTP de uma biblioteca (o JSON
    // mal formado é um 400), senão um 500 sem pormenores.
    const corpo = this.isHttpError(excecao)
      ? { statusCode: excecao.statusCode, message: this.getHttpErrorMessage(excecao) }
      : { statusCode: 500, message: 'Internal server error' };
    if (applicationRef.isHeadersSent(resposta)) {
      applicationRef.end(resposta);
    } else {
      applicationRef.reply(resposta, corpo, corpo.statusCode);
    }
  }
}
