// O login no NestJS (#51; ADR-004, secção 1): as rotas da sessão e o guard global, que recusa com
// 401 qualquer rota sem `@Publica()` quando o pedido não traz uma sessão válida.

import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { GuardaDaSessao } from './sessoes/guarda-da-sessao.ts';
import { SessaoController } from './sessoes/sessao.controller.ts';
import { ServicoDeSessoes } from './sessoes/servico-de-sessoes.ts';

@Module({
  controllers: [SessaoController],
  providers: [ServicoDeSessoes, { provide: APP_GUARD, useClass: GuardaDaSessao }],
})
export class AutenticacaoModule {}
