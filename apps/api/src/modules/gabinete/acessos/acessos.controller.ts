// As rotas dos acessos (#52), só do administrador: dar (PUT) e retirar (DELETE) o acesso de uma
// pessoa a uma empresa, em /api/empresas/{empresaId}/acessos/{utilizadorId}. As duas são
// idempotentes: repetir o pedido não muda nada.

import { Controller, Delete, HttpCode, Param, Put } from '@nestjs/common';
import { ApiNoContentResponse } from '@nestjs/swagger';
import {
  ApiDoGuard,
  ApiIdDaRota,
  EmpresaDaRota,
  IdDaRota,
  PARAMETRO_DA_EMPRESA,
  RotaDeEmpresa,
  SessaoAtual,
  SoAdministrador,
  type SessaoDoPedido,
} from '../../autenticacao/index.ts';
import { ApiPedidoInvalido, ApiPessoaDesconhecida } from '../documentacao.ts';
import { ServicoDeAcessos } from './servico-de-acessos.ts';

const PESSOA = 'A pessoa do gabinete.';

@Controller(`empresas/:${PARAMETRO_DA_EMPRESA}/acessos`)
@SoAdministrador()
@RotaDeEmpresa()
@ApiDoGuard()
export class AcessosController {
  constructor(private readonly acessos: ServicoDeAcessos) {}

  @Put(':utilizadorId')
  @ApiIdDaRota('utilizadorId', PESSOA)
  @HttpCode(204)
  @ApiNoContentResponse({
    description: 'A pessoa tem acesso à empresa (já o tinha, ou passou a ter; fica no registo).',
  })
  @ApiPedidoInvalido()
  @ApiPessoaDesconhecida()
  async dar(
    @SessaoAtual() sessao: SessaoDoPedido,
    @EmpresaDaRota() empresaId: number,
    @Param('utilizadorId', IdDaRota) utilizadorId: number,
  ): Promise<void> {
    await this.acessos.dar(sessao, empresaId, utilizadorId);
  }

  @Delete(':utilizadorId')
  @ApiIdDaRota('utilizadorId', PESSOA)
  @HttpCode(204)
  @ApiNoContentResponse({
    description:
      'A pessoa deixou de ter o acesso atribuído à empresa (ou já não o tinha; se o tinha, fica no registo). Um colaborador deixa de a ver logo no pedido seguinte; um administrador continua a ver todas as empresas do gabinete, pelo papel.',
  })
  @ApiPedidoInvalido()
  @ApiPessoaDesconhecida()
  async retirar(
    @SessaoAtual() sessao: SessaoDoPedido,
    @EmpresaDaRota() empresaId: number,
    @Param('utilizadorId', IdDaRota) utilizadorId: number,
  ): Promise<void> {
    await this.acessos.retirar(sessao, empresaId, utilizadorId);
  }
}
