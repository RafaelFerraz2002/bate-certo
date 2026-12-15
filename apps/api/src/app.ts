// Monta a aplicação NestJS (#163), sem a pôr a escutar: o main.ts, os testes e o gerador do
// OpenAPI usam todos esta mesma função.

import 'reflect-metadata';
import {
  StandardSchemaValidationPipe,
  type DynamicModule,
  type INestApplication,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.ts';
import type { Configuracao } from './config/index.ts';
import { ligarLogs } from './modules/logs/index.ts';
import { servirWeb } from './modules/web/index.ts';
import { PREFIXO_DAS_ROTAS } from './prefixo-das-rotas.ts';

/**
 * Monta a app. Os logs, do Nest e dos pedidos, vão para o ficheiro e com o nível da configuração
 * (#50). `raiz`: o módulo a montar; os testes juntam-lhe controladores seus.
 */
export async function criarApp(
  configuracao: Configuracao,
  raiz: DynamicModule = AppModule.com(configuracao),
): Promise<INestApplication> {
  const app = await NestFactory.create(raiz, {
    abortOnError: false,
    bufferLogs: true,
  });
  ligarLogs(app);
  app.setGlobalPrefix(PREFIXO_DAS_ROTAS);
  servirWeb(app, configuracao.web);
  // Valida o que vier com `@Body({ schema })`, `@Query({ schema })` e `@Param(…, { schema })`
  // contra os schemas Zod de @bate-certo/contratos (Standard Schema, NestJS 12).
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  // Fecha a base de dados e o ficheiro dos logs quando o serviço recebe SIGTERM ou SIGINT.
  app.enableShutdownHooks();
  return app;
}
