// As rotas da sessão (#51): entrar (POST /api/sessao), quem sou (GET), sair (DELETE) e mudar a
// password (POST /api/sessao/password). O token vai só no cookie; o corpo nunca o leva.

import { Body, Controller, Delete, Get, HttpCode, Post, Res } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  pedidoEntrar,
  pedidoInvalido,
  pedidoMudarPassword,
  recusaDaSessao,
  respostaSessao,
  type PedidoEntrar,
  type PedidoMudarPassword,
  type RespostaSessao,
} from '@bate-certo/contratos';
import type { Response } from 'express';
import { z } from 'zod';
import { NOME_DO_COOKIE, OPCOES_DO_COOKIE } from './cookie.ts';
import { ComPasswordTemporaria, Publica, SessaoAtual } from './guarda-da-sessao.ts';
import { excecaoDaRecusa, recusa } from './recusas.ts';
import { ServicoDeSessoes, type SessaoDoPedido } from './servico-de-sessoes.ts';

function resposta({ utilizador, passwordTemporaria }: SessaoDoPedido): RespostaSessao {
  const { id, nome, nomeUtilizador, papel } = utilizador;
  return { utilizador: { id, nome, nomeUtilizador, papel }, passwordTemporaria };
}

const SEM_SESSAO = { description: 'Sem uma sessão válida.', standardSchema: recusaDaSessao };

/** Um corpo que não cumpre o contrato: recusado pela validação, antes da rota (o corpo do Nest). */
const PEDIDO_INVALIDO =
  'O pedido não cumpre o contrato (campos em falta, vazios ou longos demais) ou o JSON está mal formado.';

@Controller('sessao')
export class SessaoController {
  constructor(private readonly sessoes: ServicoDeSessoes) {}

  @Post()
  @Publica()
  @ApiCreatedResponse({
    description: 'Entrou: o cookie da sessão vem no Set-Cookie.',
    standardSchema: respostaSessao,
  })
  @ApiBadRequestResponse({ description: PEDIDO_INVALIDO, standardSchema: pedidoInvalido })
  @ApiUnauthorizedResponse({
    description:
      'Não entrou. A mesma resposta para uma conta que não existe, desativada, à espera depois de ' +
      'falhas ou com a password errada.',
    standardSchema: recusaDaSessao,
  })
  async entrar(
    @Body({ schema: pedidoEntrar }) pedido: PedidoEntrar,
    @Res({ passthrough: true }) http: Response,
  ): Promise<RespostaSessao> {
    const entrou = await this.sessoes.entrar(pedido.nomeUtilizador, pedido.password);
    if (entrou === undefined) throw excecaoDaRecusa(recusa('credenciais_invalidas'));
    http.cookie(NOME_DO_COOKIE, entrou.token, OPCOES_DO_COOKIE);
    return resposta(entrou.sessao);
  }

  @Get()
  @ComPasswordTemporaria()
  @ApiOkResponse({ description: 'A pessoa da sessão.', standardSchema: respostaSessao })
  @ApiUnauthorizedResponse(SEM_SESSAO)
  quemSou(@SessaoAtual() sessao: SessaoDoPedido): RespostaSessao {
    return resposta(sessao);
  }

  @Delete()
  @ComPasswordTemporaria()
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Saiu: a sessão terminou no servidor.' })
  @ApiUnauthorizedResponse(SEM_SESSAO)
  async sair(
    @SessaoAtual() sessao: SessaoDoPedido,
    @Res({ passthrough: true }) http: Response,
  ): Promise<void> {
    await this.sessoes.sair(sessao);
    http.clearCookie(NOME_DO_COOKIE, OPCOES_DO_COOKIE);
  }

  @Post('password')
  @ComPasswordTemporaria()
  @HttpCode(204)
  @ApiNoContentResponse({
    description: 'Mudou a password; as outras sessões da pessoa terminaram.',
  })
  @ApiBadRequestResponse({
    description: `Uma recusa da sessão: a password nova não cumpre as regras ou é igual à atual. Ou: ${PEDIDO_INVALIDO}`,
    standardSchema: z.union([recusaDaSessao, pedidoInvalido]),
  })
  @ApiForbiddenResponse({
    description: 'A password atual não está certa (ou a conta está à espera depois de falhas).',
    standardSchema: recusaDaSessao,
  })
  @ApiUnauthorizedResponse(SEM_SESSAO)
  async mudarPassword(
    @SessaoAtual() sessao: SessaoDoPedido,
    @Body({ schema: pedidoMudarPassword }) pedido: PedidoMudarPassword,
  ): Promise<void> {
    const recusada = await this.sessoes.mudarPassword(
      sessao,
      pedido.passwordAtual,
      pedido.passwordNova,
    );
    if (recusada !== undefined) throw excecaoDaRecusa(recusada);
  }
}
