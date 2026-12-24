// As rotas dos acessos (#52), só do administrador: dar (PUT) e retirar (DELETE) o acesso de uma
// pessoa a uma empresa, em /api/empresas/{empresaId}/acessos/{utilizadorId}. As duas são
// idempotentes: repetir o pedido não muda nada.

import { Controller, Delete, HttpCode, Param, Put } from '@nestjs/common';
import { ApiNoContentResponse } from '@nestjs/swagger';
import {
  IdDaRota,
  PARAMETRO_DA_EMPRESA,
  RotaDeEmpresa,
  SessaoAtual,
  SoAdministrador,
  type SessaoDoPedido,
} from '../../autenticacao/index.ts';
import { ApiDoGuard, ApiPedidoInvalido, ApiPessoaDesconhecida } from '../documentacao.ts';
import { ServicoDeAcessos } from './servico-de-acessos.ts';

@Controller(`empresas/:${PARAMETRO_DA_EMPRESA}/acessos`)
@SoAdministrador()
@RotaDeEmpresa()
@ApiDoGuard()
export class AcessosController {
  constructor(private readonly acessos: ServicoDeAcessos) {}

  @Put(':utilizadorId')
  @HttpCode(204)
  @ApiNoContentResponse({
    description: 'A pessoa tem acesso à empresa (já o tinha, ou passou a ter; fica no registo).',
  })
  @ApiPedidoInvalido()
  @ApiPessoaDesconhecida()
  async dar(
    @SessaoAtual() sessao: SessaoDoPedido,
    @Param(PARAMETRO_DA_EMPRESA, IdDaRota) empresaId: number,
    @Param('utilizadorId', IdDaRota) utilizadorId: number,
  ): Promise<void> {
    await this.acessos.dar(sessao, empresaId, utilizadorId);
  }

  @Delete(':utilizadorId')
  @HttpCode(204)
  @ApiNoContentResponse({
    description:
      'A pessoa não tem acesso à empresa (já não o tinha, ou deixou de ter; fica no registo). Deixa de a ver logo no pedido seguinte.',
  })
  @ApiPedidoInvalido()
  @ApiPessoaDesconhecida()
  async retirar(
    @SessaoAtual() sessao: SessaoDoPedido,
    @Param(PARAMETRO_DA_EMPRESA, IdDaRota) empresaId: number,
    @Param('utilizadorId', IdDaRota) utilizadorId: number,
  ): Promise<void> {
    await this.acessos.retirar(sessao, empresaId, utilizadorId);
  }
}
