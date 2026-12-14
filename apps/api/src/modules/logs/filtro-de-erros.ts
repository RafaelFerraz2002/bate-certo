// Os erros que chegam ao Nest sem ser uma HttpException (ADR-004, secção 4; #50). Responde como o
// filtro base do Nest, mas antes entrega o erro ao pino-http, que o junta à linha do pedido (com o
// id, o caminho e o estado), só com o tipo e o sítio (serializarErro). O filtro base também o
// escreve numa linha sua, pelo LoggerDoNest, que deixa a mensagem de fora.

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
    host.getArgByIndex<RespostaComErro>(1).err = excecao;
    super.handleUnknownError(excecao, host, applicationRef);
  }
}
