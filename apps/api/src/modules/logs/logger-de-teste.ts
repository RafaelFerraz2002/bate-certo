// Só para os testes deste módulo: um pino com as opções da API que escreve para uma lista, uma
// entrada por linha JSON.

import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import type { NivelDeLog } from '../../config/index.ts';
import { opcoesDoPinoHttp } from './opcoes.ts';

export function loggerDeTeste(nivel: NivelDeLog = 'trace'): {
  logger: Logger;
  linhas: Record<string, unknown>[];
} {
  const linhas: Record<string, unknown>[] = [];
  const destino = {
    write: (linha: string) => linhas.push(JSON.parse(linha) as Record<string, unknown>),
  };
  return { logger: pinoHttp(opcoesDoPinoHttp(nivel), destino).logger, linhas };
}
