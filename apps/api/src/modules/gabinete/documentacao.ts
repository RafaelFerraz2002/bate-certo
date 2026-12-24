// As respostas comuns das rotas do gabinete (#52), para o documento OpenAPI. As do guard (401 e
// 403) estão junto dele, na autenticação (`ApiDoGuard`).

import { ApiBadRequestResponse, ApiConflictResponse, ApiNotFoundResponse } from '@nestjs/swagger';
import { pedidoInvalido, recusaDoGabinete } from '@bate-certo/contratos';
import { z } from 'zod';

const PEDIDO_INVALIDO =
  'O pedido não cumpre o contrato (campos em falta, vazios ou longos demais, um identificador que não é um número) ou o JSON está mal formado.';

/** O 400 de um pedido fora do contrato, ou de uma recusa do gabinete (`regras`). */
export const ApiPedidoInvalido = (regras?: string): MethodDecorator =>
  ApiBadRequestResponse(
    regras === undefined
      ? { description: PEDIDO_INVALIDO, standardSchema: pedidoInvalido }
      : {
          description: `${regras} Ou: ${PEDIDO_INVALIDO}`,
          standardSchema: z.union([recusaDoGabinete, pedidoInvalido]),
        },
  );

/** O 404 de uma pessoa que não existe no gabinete. */
export const ApiPessoaDesconhecida = (): MethodDecorator =>
  ApiNotFoundResponse({
    description: 'A pessoa não existe no gabinete (ou é de outro gabinete).',
    standardSchema: recusaDoGabinete,
  });

/** O 409 de um conflito com o que já existe. */
export const ApiConflito = (descricao: string): MethodDecorator =>
  ApiConflictResponse({ description: descricao, standardSchema: recusaDoGabinete });
