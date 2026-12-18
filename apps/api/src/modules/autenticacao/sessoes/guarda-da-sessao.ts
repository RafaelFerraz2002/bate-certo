// O guard da sessão (#51; ADR-004, secção 1): global, lê a sessão do cookie em cada pedido e recusa
// com 401 sem uma sessão válida. Uma rota sem sessão marca-se com `@Publica()`. Com a password
// temporária, só passam as rotas marcadas com `@ComPasswordTemporaria()` (mudar a password, sair e
// quem sou). O #52 acrescenta-lhe as empresas da pessoa.

import {
  createParamDecorator,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { tokenDoCookie } from './cookie.ts';
import { excecaoDaRecusa, recusa } from './recusas.ts';
import { ServicoDeSessoes, type SessaoDoPedido } from './servico-de-sessoes.ts';

const PUBLICA = Symbol('publica');
const COM_PASSWORD_TEMPORARIA = Symbol('comPasswordTemporaria');

/** A rota não precisa de sessão (entrar, a saúde do servidor). */
export const Publica = (): MethodDecorator & ClassDecorator => SetMetadata(PUBLICA, true);

/** A rota aceita uma sessão com a password temporária (mudar a password, sair, quem sou). */
export const ComPasswordTemporaria = (): MethodDecorator & ClassDecorator =>
  SetMetadata(COM_PASSWORD_TEMPORARIA, true);

/** O pedido do Express, com a sessão que o guard lá deixa. */
type PedidoComSessao = Request & { sessao?: SessaoDoPedido };

/** A sessão do pedido, num parâmetro do controlador: `@SessaoAtual() sessao: SessaoDoPedido`. */
export const SessaoAtual = createParamDecorator(
  (_dados: unknown, contexto: ExecutionContext): SessaoDoPedido => {
    const { sessao } = contexto.switchToHttp().getRequest<PedidoComSessao>();
    // Só numa rota sem `@Publica()`: aí o guard já pôs a sessão.
    if (sessao === undefined) throw excecaoDaRecusa(recusa('sem_sessao'));
    return sessao;
  },
);

@Injectable()
export class GuardaDaSessao implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessoes: ServicoDeSessoes,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const alvos = [contexto.getHandler(), contexto.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLICA, alvos) === true) return true;
    const pedido = contexto.switchToHttp().getRequest<PedidoComSessao>();
    const sessao = await this.sessoes.sessaoDoToken(tokenDoCookie(pedido.headers.cookie));
    if (sessao === undefined) throw excecaoDaRecusa(recusa('sem_sessao'));
    if (
      sessao.passwordTemporaria &&
      this.reflector.getAllAndOverride<boolean>(COM_PASSWORD_TEMPORARIA, alvos) !== true
    ) {
      throw excecaoDaRecusa(recusa('password_temporaria'));
    }
    pedido.sessao = sessao;
    return true;
  }
}
