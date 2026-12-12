// GET /api/saude (#163): responde se o servidor está de pé. Serve para vigiar o serviço e para os
// testes confirmarem que a app arranca.

import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { respostaSaude, type RespostaSaude } from '@bate-certo/contratos';

@Controller('saude')
export class SaudeController {
  @Get()
  @ApiOkResponse({ description: 'O servidor está a responder.', standardSchema: respostaSaude })
  ver(): RespostaSaude {
    return { estado: 'ok' };
  }
}
