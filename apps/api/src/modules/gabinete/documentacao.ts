// As respostas comuns das rotas do gabinete (#52), para o documento OpenAPI.

import { applyDecorators } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { pedidoInvalido, recusaDaSessao, recusaDoGabinete } from '@bate-certo/contratos';
import { z } from 'zod';

const PEDIDO_INVALIDO =
  'O pedido não cumpre o contrato (campos em falta, vazios ou longos demais, um identificador que não é um número) ou o JSON está mal formado.';

/** O 401 e o 403 do guard: sem sessão, com a password temporária, sem permissão ou sem acesso. */
export const ApiDoGuard = (): MethodDecorator & ClassDecorator =>
  applyDecorators(
    ApiUnauthorizedResponse({
      description: 'Sem uma sessão válida.',
      standardSchema: recusaDaSessao,
    }),
    ApiForbiddenResponse({
      description:
        'A password é temporária, a rota é só do administrador, ou a pessoa não tem acesso à empresa do caminho (a mesma resposta para uma empresa de outro gabinete ou que não existe).',
      standardSchema: recusaDaSessao,
    }),
  );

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
