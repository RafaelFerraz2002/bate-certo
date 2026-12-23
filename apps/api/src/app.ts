// Monta a aplicação NestJS (#163), sem a pôr a escutar: o main.ts, os testes e o gerador do
// OpenAPI usam todos esta mesma função.

import 'reflect-metadata';
import {
  BadRequestException,
  StandardSchemaValidationPipe,
  type DynamicModule,
  type INestApplication,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ErrorRequestHandler } from 'express';
import { AppModule } from './app.module.ts';
import type { Configuracao } from './config/index.ts';
import { ligarLogs } from './modules/logs/index.ts';
import { servirWeb } from './modules/web/index.ts';
import { PREFIXO_DAS_ROTAS } from './prefixo-das-rotas.ts';

/** O erro de um JSON mal formado cita o corpo (a password): responde-se com um texto fixo (#51). */
const semCitarOCorpo: ErrorRequestHandler = (erro: unknown, _pedido, _resposta, seguir) => {
  seguir(
    erro instanceof SyntaxError
      ? new BadRequestException(['O JSON do pedido está mal formado.'])
      : erro,
  );
};

/**
 * Monta a app. Os logs, do Nest e dos pedidos, vão para o ficheiro e com o nível da configuração
 * (#50). `raiz`: o módulo a montar; os testes juntam-lhe controladores seus.
 */
export async function criarApp(
  configuracao: Configuracao,
  raiz: DynamicModule = AppModule.com(configuracao),
): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(raiz, {
    abortOnError: false,
    bufferLogs: true,
    // Só se leem corpos em JSON (#51): sem o leitor de formulários (`urlencoded`) que o Nest liga
    // por omissão, um formulário HTML de outro site não consegue entrar na API com as credenciais
    // de quem o fez (login CSRF; o `SameSite=Strict` do cookie não trava uma entrada, que não leva
    // cookie). Um browser só manda JSON de outro site depois de pedir licença (CORS), que não se dá.
    bodyParser: false,
  });
  ligarLogs(app);
  // Depois dos logs, como o Nest faz com os leitores por omissão: um JSON mal formado também fica
  // nos logs dos pedidos.
  app.useBodyParser('json');
  app.use(semCitarOCorpo);
  app.setGlobalPrefix(PREFIXO_DAS_ROTAS);
  servirWeb(app, configuracao.web);
  // Valida o que vier com `@Body({ schema })`, `@Query({ schema })` e `@Param(…, { schema })`
  // contra os schemas Zod de @bate-certo/contratos (Standard Schema, NestJS 12).
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  // Fecha a base de dados e o ficheiro dos logs quando o serviço recebe SIGTERM ou SIGINT.
  app.enableShutdownHooks();
  return app;
}
