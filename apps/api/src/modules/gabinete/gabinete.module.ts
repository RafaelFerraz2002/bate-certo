// A gestão do gabinete no NestJS (#52; ADR-003, secção 3): empresas, pessoas, papéis e acessos. As
// permissões (só o administrador, só quem pode ver a empresa) confere-as o guard da autenticação.

import { Module } from '@nestjs/common';
import { AcessosController } from './acessos/acessos.controller.ts';
import { ServicoDeAcessos } from './acessos/servico-de-acessos.ts';
import { EmpresasController } from './empresas/empresas.controller.ts';
import { ServicoDeEmpresas } from './empresas/servico-de-empresas.ts';
import { ServicoDeUtilizadores } from './utilizadores/servico-de-utilizadores.ts';
import { UtilizadoresController } from './utilizadores/utilizadores.controller.ts';

@Module({
  controllers: [AcessosController, EmpresasController, UtilizadoresController],
  providers: [ServicoDeAcessos, ServicoDeEmpresas, ServicoDeUtilizadores],
})
export class GabineteModule {}
