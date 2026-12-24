// O módulo raiz da API (ADR-001, secção 3: monólito modular num só processo). Cada área entra aqui
// como um módulo de src/modules/*.

import { Module, type DynamicModule } from '@nestjs/common';
import type { Configuracao } from './config/index.ts';
import { BaseDeDadosModule } from './database/index.ts';
import { AutenticacaoModule } from './modules/autenticacao/index.ts';
import { GabineteModule } from './modules/gabinete/index.ts';
import { LogsModule } from './modules/logs/index.ts';
import { SaudeModule } from './modules/saude/index.ts';

@Module({})
export class AppModule {
  static com(configuracao: Configuracao): DynamicModule {
    return {
      module: AppModule,
      imports: [
        LogsModule.com(configuracao.logs),
        BaseDeDadosModule.com({ connectionString: configuracao.baseDeDados }),
        AutenticacaoModule,
        GabineteModule,
        SaudeModule,
      ],
    };
  }
}
