// GET /api/saude (#163): responde se o servidor está de pé (só o processo, não a base de dados:
// o pool liga no primeiro pedido). Serve para vigiar o serviço e para os testes confirmarem que a
// app arranca. Não precisa de sessão (#51).

import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { respostaSaude, type RespostaSaude } from '@bate-certo/contratos';
import { Publica } from '../autenticacao/index.ts';

@Controller('saude')
@Publica()
export class SaudeController {
  @Get()
  @ApiOkResponse({ description: 'O servidor está a responder.', standardSchema: respostaSaude })
  ver(): RespostaSaude {
    return { estado: 'ok' };
  }
}
