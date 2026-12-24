// Quem pede uma mudança de pessoas ou de acessos ainda é administrador ativo (#52; ADR-003,
// secção 3)? O guard confirma-o à entrada do pedido, mas uma despromoção ou uma desativação gravada
// enquanto o pedido esperava pelo trinco do gabinete não chegava à transação: o pedido gravava uma
// promoção, um acesso ou uma password temporária de quem já não podia (revisão do CodeRabbit).

import type { ConsultasDoGabinete } from '../../database/index.ts';
import { recusarSemPermissao, type SessaoDoPedido } from '../autenticacao/index.ts';

/**
 * Toma o trinco das mudanças de pessoas do gabinete (o mesmo de quem despromove ou desativa) e,
 * depois dele, confirma que quem pede ainda é administrador ativo; senão, o 403 do guard. Devolve os
 * administradores ativos.
 */
export async function trancarComoAdministrador(
  c: ConsultasDoGabinete,
  { utilizador }: SessaoDoPedido,
): Promise<number[]> {
  const administradores = await c.trancarAdministradoresAtivos(utilizador.gabineteId);
  if (!administradores.includes(utilizador.id)) recusarSemPermissao();
  return administradores;
}
