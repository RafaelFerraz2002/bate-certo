// A web compilada servida pela própria API (#164; ADR-001, secções 3 e 4: um só serviço no
// gabinete). Os ficheiros da pasta servem-se como estão; qualquer outro GET fora de /api recebe o
// index.html, para o router da web tratar o endereço. As rotas de /api são sempre da API.

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Logger, Module, type DynamicModule } from '@nestjs/common';
import { ServeStaticModule } from '@nestjs/serve-static';
import { PREFIXO_DAS_ROTAS } from '../../prefixo-das-rotas.ts';

/** Os caminhos que nunca recebem o index.html: /api e tudo o que está debaixo. */
const ROTAS_DA_API = [`/${PREFIXO_DAS_ROTAS}{/*caminho}`];

@Module({})
export class WebModule {
  /**
   * `pasta`: a web compilada, relativa à pasta de onde a API corre se não for absoluta. Sem pasta,
   * ou sem index.html nela (a web por compilar), não serve nada e avisa nos logs.
   */
  static com(pasta: string | undefined): DynamicModule {
    if (pasta === undefined) return { module: WebModule };
    const raiz = resolve(pasta);
    if (!existsSync(join(raiz, 'index.html'))) {
      new Logger('Web').warn(
        `Sem a web compilada em ${raiz} (falta o index.html): só as rotas de /api respondem.`,
      );
      return { module: WebModule };
    }
    return {
      module: WebModule,
      imports: [ServeStaticModule.forRoot({ rootPath: raiz, exclude: ROTAS_DA_API })],
    };
  }
}
