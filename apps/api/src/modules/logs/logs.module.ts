// Os logs técnicos da API no NestJS (ADR-001; ADR-004, secção 4; #50): um pino por app, com o
// pino-http a registar cada pedido, e o Nest a escrever no mesmo sítio.
//
// Rejeitado: o nestjs-pino. Guarda um só pino por processo, numa variável do módulo, e os testes e o
// gerador do OpenAPI montam várias apps no mesmo processo: a segunda escrevia no ficheiro da
// primeira, já fechado. O que ele traz a mais (o id do pedido nos logs do `Logger` do Nest, pelo
// AsyncLocalStorage) não faz falta para já: dentro de um pedido usa-se o `req.log` do pino-http.

import {
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  type DynamicModule,
  type INestApplication,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { pinoHttp, type HttpLogger } from 'pino-http';
import type { ConfiguracaoDosLogs } from '../../config/index.ts';
import { abrirDestino, DESTINO_VAZIO, type Destino } from './destino.ts';
import { FiltroDeErros } from './filtro-de-erros.ts';
import { LoggerDoNest } from './logger-do-nest.ts';
import { opcoesDoPinoHttp } from './opcoes.ts';

/** Os logs de uma app: o middleware do pino-http (com o pino em `.logger`), o do Nest e o ficheiro. */
interface Logs {
  readonly http: HttpLogger;
  readonly nest: LoggerDoNest;
  readonly destino: Destino;
}

const LOGS = Symbol('Logs');

function criarLogs({ nivel, ficheiro }: ConfiguracaoDosLogs): Logs {
  const destino = ficheiro === undefined ? DESTINO_VAZIO : abrirDestino(ficheiro);
  const http = pinoHttp(opcoesDoPinoHttp(nivel), destino);
  return { http, nest: new LoggerDoNest(http.logger), destino };
}

/**
 * Os loggers do Nest das apps abertas, da mais antiga para a mais recente. O Nest só tem um por
 * processo (`Logger.overrideLogger`): fica o da app aberta mais recente e, quando ela fecha, volta o
 * da anterior. Sem nenhuma aberta, os logs do Nest não se escrevem. Só os testes e o gerador do
 * OpenAPI abrem mais de uma app; com duas abertas ao mesmo tempo, os logs do Nest vão para a última.
 */
const loggersAbertos: LoggerDoNest[] = [];

/** Fecha o ficheiro dos logs quando a app pára, depois de o servidor deixar de aceitar pedidos. */
@Injectable()
class FecharLogs implements OnApplicationShutdown {
  constructor(@Inject(LOGS) private readonly logs: Logs) {}

  async onApplicationShutdown(): Promise<void> {
    const posicao = loggersAbertos.indexOf(this.logs.nest);
    if (posicao !== -1) {
      loggersAbertos.splice(posicao, 1);
      if (posicao === loggersAbertos.length) Logger.overrideLogger(loggersAbertos.at(-1) ?? false);
    }
    await this.logs.destino.fechar();
  }
}

@Global()
@Module({})
export class LogsModule {
  static com(configuracao: ConfiguracaoDosLogs): DynamicModule {
    return {
      module: LogsModule,
      providers: [
        { provide: LOGS, useFactory: () => criarLogs(configuracao) },
        FecharLogs,
        { provide: APP_FILTER, useClass: FiltroDeErros },
      ],
      exports: [LOGS],
    };
  }
}

/**
 * Liga os logs a uma app montada com o `LogsModule`: o pino-http antes das rotas (também regista os
 * pedidos sem rota, os 404) e o pino como logger do Nest (os logs do arranque estavam em espera,
 * com `bufferLogs`).
 */
export function ligarLogs(app: INestApplication): void {
  const logs = app.get<Logs>(LOGS);
  app.use(logs.http);
  loggersAbertos.push(logs.nest);
  app.useLogger(logs.nest);
}
