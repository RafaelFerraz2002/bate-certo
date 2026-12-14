// A web compilada servida pela própria API (#164; ADR-001, secções 3 e 4: um só serviço no
// gabinete). Os ficheiros da pasta servem-se como estão; qualquer outro GET fora de /api e de
// /assets recebe o index.html, para o router da web tratar o endereço.

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  Inject,
  Injectable,
  Logger,
  Module,
  type DynamicModule,
  type OnModuleInit,
} from '@nestjs/common';
import { ServeStaticModule } from '@nestjs/serve-static';
import { PREFIXO_DAS_ROTAS } from '../../prefixo-das-rotas.ts';

/**
 * Os caminhos que nunca recebem o index.html: as rotas da API, e os ficheiros compilados do Vite
 * (assets/), para um ficheiro em falta dar 404 em vez de uma página HTML no lugar de um script.
 */
const SEM_INDEX = [`/${PREFIXO_DAS_ROTAS}{/*caminho}`, '/assets{/*caminho}'];

const PASTA_SEM_WEB = Symbol('PASTA_SEM_WEB');

/** Avisa, já com os logs da app ligados (ficheiro e nível), que a web não está compilada. */
@Injectable()
class AvisoSemWeb implements OnModuleInit {
  constructor(@Inject(PASTA_SEM_WEB) private readonly pasta: string) {}

  onModuleInit(): void {
    new Logger('Web').warn(
      `Sem a web compilada em ${this.pasta} (falta o index.html): só as rotas de /api respondem.`,
    );
  }
}

@Module({})
export class WebModule {
  /**
   * `pasta`: a web compilada, relativa à pasta de onde a API corre se não for absoluta. Sem pasta,
   * não serve nada; sem index.html nela (a web por compilar), também não, e avisa nos logs.
   */
  static com(pasta: string | undefined): DynamicModule {
    if (pasta === undefined) return { module: WebModule };
    const raiz = resolve(pasta);
    if (!existsSync(join(raiz, 'index.html'))) {
      return {
        module: WebModule,
        providers: [{ provide: PASTA_SEM_WEB, useValue: raiz }, AvisoSemWeb],
      };
    }
    return {
      module: WebModule,
      imports: [ServeStaticModule.forRoot({ rootPath: raiz, exclude: SEM_INDEX })],
    };
  }
}
