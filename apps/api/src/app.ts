// Monta a aplicação NestJS (#163), sem a pôr a escutar: o main.ts, os testes e o gerador do
// OpenAPI usam todos esta mesma função.

import 'reflect-metadata';
import { StandardSchemaValidationPipe, type INestApplication, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.ts';
import type { Configuracao } from './config/index.ts';
import { ligarLogs } from './modules/logs/index.ts';

/** Todas as rotas ficam debaixo de /api; o resto do servidor fica para a web (ADR-001). */
export const PREFIXO_DAS_ROTAS = 'api';

/**
 * Monta a app. Os logs, do Nest e dos pedidos, vão para o ficheiro e com o nível da configuração
 * (#50); com o nível `silent`, não se escrevem. `extras`: módulos a mais, só para os testes.
 */
export async function criarApp(
  configuracao: Configuracao,
  ...extras: Type[]
): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.com(configuracao, ...extras), {
    abortOnError: false,
    bufferLogs: true,
  });
  ligarLogs(app);
  app.setGlobalPrefix(PREFIXO_DAS_ROTAS);
  // Valida o que vier com `@Body({ schema })`, `@Query({ schema })` e `@Param(…, { schema })`
  // contra os schemas Zod de @bate-certo/contratos (Standard Schema, NestJS 12).
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  // Fecha a base de dados e o ficheiro dos logs quando o serviço recebe SIGTERM ou SIGINT.
  app.enableShutdownHooks();
  return app;
}
