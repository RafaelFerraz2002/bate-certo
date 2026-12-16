import { Module, type DynamicModule } from '@nestjs/common';

import type { ConfiguracaoDaDemonstracao } from '../../config/index.ts';
import { DemonstracaoController } from './demonstracao.controller.ts';
import { CONFIGURACAO_DA_DEMONSTRACAO, DemonstracaoService } from './demonstracao.service.ts';

/** A demonstração ao gabinete (#189). O AppModule só a monta com BATE_CERTO_DEMONSTRACAO=1. */
@Module({})
export class DemonstracaoModule {
  static com(configuracao: ConfiguracaoDaDemonstracao): DynamicModule {
    return {
      module: DemonstracaoModule,
      controllers: [DemonstracaoController],
      providers: [
        { provide: CONFIGURACAO_DA_DEMONSTRACAO, useValue: configuracao },
        DemonstracaoService,
      ],
    };
  }
}
