// As respostas do guard global (#51, #52) para o documento OpenAPI, junto dele: qualquer módulo com
// rotas protegidas as usa.

import { applyDecorators } from '@nestjs/common';
import { ApiForbiddenResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { recusaDaSessao } from '@bate-certo/contratos';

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
