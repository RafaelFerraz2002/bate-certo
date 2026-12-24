// O guard da sessão (#51; ADR-004, secção 1): global, lê a sessão do cookie em cada pedido e recusa
// com 401 sem uma sessão válida. Uma rota sem sessão marca-se com `@Publica()`. Com a password
// temporária, só passam as rotas marcadas com `@ComPasswordTemporaria()` (mudar a password, sair e
// quem sou).
//
// É também a primeira barreira da separação por empresa (#52; ADR-003, secção 4): a sessão traz as
// empresas que a pessoa pode ver, lidas em cada pedido. Uma rota `@SoAdministrador()` recusa um
// colaborador com 403, e uma `@RotaDeEmpresa()` recusa com 403 a empresa do caminho (`:empresaId`)
// que não esteja nessa lista, antes de o controlador correr e de abrir a transação da empresa. O
// controlador recebe com `@EmpresasDoPedido()` a lista para o `comEmpresas`: só a empresa do
// caminho, numa rota de empresa; senão, todas as que a pessoa pode ver (vazia, sem nenhuma). A
// empresa do caminho, já confirmada, chega ao controlador com `@EmpresaDaRota()`.

import {
  applyDecorators,
  createParamDecorator,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ApiIdDaRota, lerIdDaRota } from '../acessos/id-da-rota.ts';
import { tokenDoCookie } from './cookie.ts';
import { excecaoDaRecusa, recusa } from './recusas.ts';
import { ServicoDeSessoes, type SessaoDoPedido } from './servico-de-sessoes.ts';

const PUBLICA = Symbol('publica');
const COM_PASSWORD_TEMPORARIA = Symbol('comPasswordTemporaria');
const SO_ADMINISTRADOR = Symbol('soAdministrador');
const ROTA_DE_EMPRESA = Symbol('rotaDeEmpresa');

/** O parâmetro do caminho com a empresa de uma `@RotaDeEmpresa()`. */
export const PARAMETRO_DA_EMPRESA = 'empresaId';

/** A rota não precisa de sessão (entrar, a saúde do servidor). */
export const Publica = (): MethodDecorator & ClassDecorator => SetMetadata(PUBLICA, true);

/** A rota aceita uma sessão com a password temporária (mudar a password, sair, quem sou). */
export const ComPasswordTemporaria = (): MethodDecorator & ClassDecorator =>
  SetMetadata(COM_PASSWORD_TEMPORARIA, true);

/** Só um administrador do gabinete pode usar a rota (criar empresas, gerir pessoas e acessos). */
export const SoAdministrador = (): MethodDecorator & ClassDecorator =>
  SetMetadata(SO_ADMINISTRADOR, true);

/**
 * A rota é de uma empresa, a do parâmetro `:empresaId` do caminho: só passa quem a pode ver. Uma
 * empresa sem acesso, de outro gabinete ou que não existe dá o mesmo 403.
 */
export const RotaDeEmpresa = (): MethodDecorator & ClassDecorator =>
  applyDecorators(
    SetMetadata(ROTA_DE_EMPRESA, true),
    // O controlador recebe-a com `@EmpresaDaRota()`, e não com `@Param`: documenta-se aqui.
    ApiIdDaRota(PARAMETRO_DA_EMPRESA, 'A empresa; sem acesso a ela, 403.'),
  );

/** O pedido do Express, com a sessão e as empresas do pedido que o guard lá deixa. */
type PedidoComSessao = Request & {
  sessao?: SessaoDoPedido;
  empresaDaRota?: number;
  empresasDoPedido?: readonly number[];
};

/** A sessão do pedido, num parâmetro do controlador: `@SessaoAtual() sessao: SessaoDoPedido`. */
export const SessaoAtual = createParamDecorator(
  (_dados: unknown, contexto: ExecutionContext): SessaoDoPedido => {
    const { sessao } = contexto.switchToHttp().getRequest<PedidoComSessao>();
    // Só numa rota sem `@Publica()`: aí o guard já pôs a sessão.
    if (sessao === undefined) throw excecaoDaRecusa(recusa('sem_sessao'));
    return sessao;
  },
);

/**
 * As empresas do pedido, num parâmetro do controlador, para o contexto da transação
 * (`base.comEmpresas(empresas, …)`): numa `@RotaDeEmpresa()`, só a do caminho; noutra rota, todas
 * as que a pessoa pode ver. Vazia, se não puder ver nenhuma: o `comEmpresas` recusa-a, e o
 * controlador responde sem abrir a transação.
 */
export const EmpresasDoPedido = createParamDecorator(
  (_dados: unknown, contexto: ExecutionContext): readonly number[] => {
    const { empresasDoPedido } = contexto.switchToHttp().getRequest<PedidoComSessao>();
    if (empresasDoPedido === undefined) throw excecaoDaRecusa(recusa('sem_sessao'));
    return empresasDoPedido;
  },
);

/**
 * A empresa do caminho de uma `@RotaDeEmpresa()`, já confirmada pelo guard, num parâmetro do
 * controlador: `@EmpresaDaRota() empresaId: number`. Numa rota sem `@RotaDeEmpresa()`, 403.
 */
export const EmpresaDaRota = createParamDecorator(
  (_dados: unknown, contexto: ExecutionContext): number => {
    const { empresaDaRota } = contexto.switchToHttp().getRequest<PedidoComSessao>();
    return empresaDaRota ?? recusarSemAcessoAEmpresa();
  },
);

/**
 * O 403 de uma empresa que a pessoa não pode ver: o mesmo para uma empresa sem acesso, de outro
 * gabinete ou que não existe.
 */
export function recusarSemAcessoAEmpresa(): never {
  throw excecaoDaRecusa(recusa('sem_acesso_a_empresa'));
}

/** O 403 de uma rota só do administrador, a quem não o é. */
export function recusarSemPermissao(): never {
  throw excecaoDaRecusa(recusa('sem_permissao'));
}

/** A empresa do caminho, se a pessoa a puder ver; senão, 403 (antes de qualquer transação). */
function empresaDaRota(pedido: PedidoComSessao, permitidas: readonly number[]): number {
  const id = lerIdDaRota(pedido.params[PARAMETRO_DA_EMPRESA]);
  return id !== undefined && permitidas.includes(id) ? id : recusarSemAcessoAEmpresa();
}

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
    if (
      this.reflector.getAllAndOverride<boolean>(SO_ADMINISTRADOR, alvos) === true &&
      sessao.utilizador.papel !== 'administrador'
    ) {
      recusarSemPermissao();
    }
    if (this.reflector.getAllAndOverride<boolean>(ROTA_DE_EMPRESA, alvos) === true) {
      pedido.empresaDaRota = empresaDaRota(pedido, sessao.empresas);
      pedido.empresasDoPedido = [pedido.empresaDaRota];
    } else {
      pedido.empresasDoPedido = sessao.empresas;
    }
    pedido.sessao = sessao;
    return true;
  }
}
