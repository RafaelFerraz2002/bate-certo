// A base de dados no NestJS (#163): o resto da API recebe a `BaseDeDados` por injeção de
// dependências, com o token BASE_DE_DADOS, e as ligações fecham-se quando a app pára.

import {
  Global,
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { PoolConfig } from 'pg';
import { criarBaseDeDados, type BaseDeDados } from './base-de-dados.ts';

/** Token da `BaseDeDados`: `@Inject(BASE_DE_DADOS) private readonly base: BaseDeDados`. */
export const BASE_DE_DADOS = Symbol('BaseDeDados');

@Injectable()
class FecharBaseDeDados implements OnApplicationShutdown {
  constructor(@Inject(BASE_DE_DADOS) private readonly base: BaseDeDados) {}

  async onApplicationShutdown(): Promise<void> {
    await this.base.fechar();
  }
}

@Global()
@Module({})
export class BaseDeDadosModule {
  /** O módulo com a ligação do utilizador da aplicação (`bate_certo_app`). */
  static com(ligacao: PoolConfig): DynamicModule {
    return {
      module: BaseDeDadosModule,
      providers: [
        { provide: BASE_DE_DADOS, useFactory: () => criarBaseDeDados(ligacao) },
        FecharBaseDeDados,
      ],
      exports: [BASE_DE_DADOS],
    };
  }
}
