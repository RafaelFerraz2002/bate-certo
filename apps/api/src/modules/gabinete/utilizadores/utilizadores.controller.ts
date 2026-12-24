// As rotas das pessoas do gabinete (#52), todas só do administrador: a lista (GET /api/utilizadores),
// criar (POST), editar o nome, o papel ou se está ativa (PATCH /api/utilizadores/{utilizadorId}) e
// definir uma password temporária (POST /api/utilizadores/{utilizadorId}/password-temporaria).

import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse } from '@nestjs/swagger';
import {
  pedidoCriarUtilizador,
  pedidoEditarUtilizador,
  pedidoPasswordTemporaria,
  respostaUtilizador,
  respostaUtilizadores,
  type PedidoCriarUtilizador,
  type PedidoEditarUtilizador,
  type PedidoPasswordTemporaria,
  type RespostaUtilizador,
  type RespostaUtilizadores,
} from '@bate-certo/contratos';
import {
  ApiDoGuard,
  ApiIdDaRota,
  IdDaRota,
  SessaoAtual,
  SoAdministrador,
  type SessaoDoPedido,
} from '../../autenticacao/index.ts';
import { ApiConflito, ApiPedidoInvalido, ApiPessoaDesconhecida } from '../documentacao.ts';
import { ServicoDeUtilizadores } from './servico-de-utilizadores.ts';

const PESSOA = 'A pessoa do gabinete.';

const REGRAS_DA_PASSWORD =
  'Uma recusa do gabinete: a password temporária não cumpre as regras (curta, longa, só espaços ou conhecida).';

@Controller('utilizadores')
@SoAdministrador()
@ApiDoGuard()
export class UtilizadoresController {
  constructor(private readonly utilizadores: ServicoDeUtilizadores) {}

  @Get()
  @ApiOkResponse({
    description: 'As pessoas do gabinete, ativas e desativadas, por ordem do nome.',
    standardSchema: respostaUtilizadores,
  })
  listar(@SessaoAtual() sessao: SessaoDoPedido): Promise<RespostaUtilizadores> {
    return this.utilizadores.listar(sessao);
  }

  @Post()
  @ApiCreatedResponse({
    description: 'Criou a pessoa, com a password temporária e sem acessos.',
    standardSchema: respostaUtilizador,
  })
  @ApiPedidoInvalido(
    'Uma recusa do gabinete: o nome de utilizador não tem a forma certa, ou a password temporária não cumpre as regras.',
  )
  @ApiConflito('Já existe uma pessoa com este nome de utilizador no gabinete.')
  criar(
    @SessaoAtual() sessao: SessaoDoPedido,
    @Body({ schema: pedidoCriarUtilizador }) pedido: PedidoCriarUtilizador,
  ): Promise<RespostaUtilizador> {
    return this.utilizadores.criar(sessao, pedido);
  }

  @Patch(':utilizadorId')
  @ApiIdDaRota('utilizadorId', PESSOA)
  @ApiOkResponse({
    description:
      'A pessoa, como ficou. Desativada, as sessões dela terminaram; o histórico fica com o nome dela.',
    standardSchema: respostaUtilizador,
  })
  @ApiPedidoInvalido()
  @ApiPessoaDesconhecida()
  @ApiConflito(
    'O gabinete ficava sem administrador ativo: não se tira o papel nem se desativa o último.',
  )
  editar(
    @SessaoAtual() sessao: SessaoDoPedido,
    @Param('utilizadorId', IdDaRota) utilizadorId: number,
    @Body({ schema: pedidoEditarUtilizador }) pedido: PedidoEditarUtilizador,
  ): Promise<RespostaUtilizador> {
    return this.utilizadores.editar(sessao, utilizadorId, pedido);
  }

  @Post(':utilizadorId/password-temporaria')
  @ApiIdDaRota('utilizadorId', PESSOA)
  @HttpCode(204)
  @ApiNoContentResponse({
    description:
      'Definiu a password temporária: a pessoa muda-a ao entrar, e as sessões dela terminaram.',
  })
  @ApiPedidoInvalido(REGRAS_DA_PASSWORD)
  @ApiPessoaDesconhecida()
  async definirPasswordTemporaria(
    @SessaoAtual() sessao: SessaoDoPedido,
    @Param('utilizadorId', IdDaRota) utilizadorId: number,
    @Body({ schema: pedidoPasswordTemporaria }) pedido: PedidoPasswordTemporaria,
  ): Promise<void> {
    await this.utilizadores.definirPasswordTemporaria(sessao, utilizadorId, pedido.password);
  }
}
