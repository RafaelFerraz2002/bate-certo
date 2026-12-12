// Monta a aplicação NestJS (#163), sem a pôr a escutar: o main.ts, os testes e o gerador do
// OpenAPI usam todos esta mesma função.

import 'reflect-metadata';
import { StandardSchemaValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestApplicationOptions } from '@nestjs/common';
import { AppModule } from './app.module.ts';
import type { Configuracao } from './config/index.ts';

/** Todas as rotas ficam debaixo de /api; o resto do servidor fica para a web (ADR-001). */
export const PREFIXO_DAS_ROTAS = 'api';

export async function criarApp(
  configuracao: Configuracao,
  opcoes: NestApplicationOptions = {},
): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.com(configuracao), {
    abortOnError: false,
    ...opcoes,
  });
  app.setGlobalPrefix(PREFIXO_DAS_ROTAS);
  // Valida o que vier com `@Body({ schema })`, `@Query({ schema })` e `@Param(…, { schema })`
  // contra os schemas Zod de @bate-certo/contratos (Standard Schema, NestJS 12).
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  // Fecha a base de dados quando o serviço recebe SIGTERM ou SIGINT.
  app.enableShutdownHooks();
  return app;
}
