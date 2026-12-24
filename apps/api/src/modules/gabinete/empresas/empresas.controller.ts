// As rotas das empresas (#52): a lista das que a pessoa pode ver (GET /api/empresas), criar (POST,
// só o administrador), ver uma (GET /api/empresas/{empresaId}) e editar (PATCH, só o administrador).
// A empresa do caminho já passou pelo guard: só falta se deixar de existir entre os dois (hoje
// nenhuma se apaga), e então responde-se como a uma empresa sem acesso.

import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import {
  pedidoCriarEmpresa,
  pedidoEditarEmpresa,
  respostaEmpresa,
  respostaEmpresas,
  type PedidoCriarEmpresa,
  type PedidoEditarEmpresa,
  type RespostaEmpresa,
  type RespostaEmpresas,
} from '@bate-certo/contratos';
import {
  IdDaRota,
  PARAMETRO_DA_EMPRESA,
  recusarSemAcessoAEmpresa,
  RotaDeEmpresa,
  SessaoAtual,
  SoAdministrador,
  type SessaoDoPedido,
} from '../../autenticacao/index.ts';
import { ApiConflito, ApiDoGuard, ApiPedidoInvalido } from '../documentacao.ts';
import { ServicoDeEmpresas } from './servico-de-empresas.ts';

const NIF_INVALIDO = 'Uma recusa do gabinete: o NIF não é válido.';

@Controller('empresas')
@ApiDoGuard()
export class EmpresasController {
  constructor(private readonly empresas: ServicoDeEmpresas) {}

  @Get()
  @ApiOkResponse({
    description:
      'As empresas que a pessoa pode ver, por ordem do nome: todas as do gabinete, para um administrador; as que lhe foram atribuídas, para um colaborador (nenhuma, se não tiver acessos).',
    standardSchema: respostaEmpresas,
  })
  listar(@SessaoAtual() sessao: SessaoDoPedido): Promise<RespostaEmpresas> {
    return this.empresas.listar(sessao);
  }

  @Post()
  @SoAdministrador()
  @ApiCreatedResponse({
    description: 'Criou a empresa. Só os administradores a veem até ser atribuída a alguém.',
    standardSchema: respostaEmpresa,
  })
  @ApiPedidoInvalido(NIF_INVALIDO)
  @ApiConflito('O gabinete já tem uma empresa com este NIF.')
  criar(
    @SessaoAtual() sessao: SessaoDoPedido,
    @Body({ schema: pedidoCriarEmpresa }) pedido: PedidoCriarEmpresa,
  ): Promise<RespostaEmpresa> {
    return this.empresas.criar(sessao, pedido);
  }

  @Get(`:${PARAMETRO_DA_EMPRESA}`)
  @RotaDeEmpresa()
  @ApiOkResponse({ description: 'A empresa.', standardSchema: respostaEmpresa })
  async ver(
    @SessaoAtual() sessao: SessaoDoPedido,
    @Param(PARAMETRO_DA_EMPRESA, IdDaRota) empresaId: number,
  ): Promise<RespostaEmpresa> {
    return (await this.empresas.ver(sessao, empresaId)) ?? recusarSemAcessoAEmpresa();
  }

  @Patch(`:${PARAMETRO_DA_EMPRESA}`)
  @SoAdministrador()
  @RotaDeEmpresa()
  @ApiOkResponse({ description: 'A empresa, como ficou.', standardSchema: respostaEmpresa })
  @ApiPedidoInvalido(NIF_INVALIDO)
  @ApiConflito('O gabinete já tem outra empresa com este NIF.')
  async editar(
    @SessaoAtual() sessao: SessaoDoPedido,
    @Param(PARAMETRO_DA_EMPRESA, IdDaRota) empresaId: number,
    @Body({ schema: pedidoEditarEmpresa }) pedido: PedidoEditarEmpresa,
  ): Promise<RespostaEmpresa> {
    return (await this.empresas.editar(sessao, empresaId, pedido)) ?? recusarSemAcessoAEmpresa();
  }
}
