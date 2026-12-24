// As empresas do gabinete (#52; ADR-003, secção 3): ver as que a pessoa pode ver, e criar e editar
// (só o administrador; o guard confere-o). Uma empresa nova só fica visível para os administradores
// até um deles a atribuir a alguém (ADR-003, secção 3): não se dá nenhum acesso ao criá-la.

import { Inject, Injectable } from '@nestjs/common';
import type { PedidoCriarEmpresa, PedidoEditarEmpresa } from '@bate-certo/contratos';
import { BASE_DE_DADOS, type BaseDeDados, type EmpresaGuardada } from '../../../database/index.ts';
import type { SessaoDoPedido } from '../../autenticacao/index.ts';
import { recusar } from '../recusas.ts';
import { nifDaEmpresa } from './nif-da-empresa.ts';

/** O NIF como se guarda, ou a recusa. */
function nifOuRecusa(texto: string): string {
  return nifDaEmpresa(texto) ?? recusar('nif_invalido');
}

@Injectable()
export class ServicoDeEmpresas {
  constructor(@Inject(BASE_DE_DADOS) private readonly base: BaseDeDados) {}

  /** As empresas que a pessoa pode ver (as da sessão), por ordem do nome. */
  async listar(sessao: SessaoDoPedido): Promise<EmpresaGuardada[]> {
    if (sessao.empresas.length === 0) return [];
    return this.base.doGabinete((c) => c.empresas(sessao.utilizador.gabineteId, sessao.empresas));
  }

  /** A empresa (o guard já confirmou que a pessoa a pode ver). */
  async ver(sessao: SessaoDoPedido, empresaId: number): Promise<EmpresaGuardada | undefined> {
    return this.base.doGabinete((c) => c.empresaPorId(sessao.utilizador.gabineteId, empresaId));
  }

  /** Cria a empresa no gabinete de quem pede, sem acessos, e deixa-a no registo. */
  async criar(sessao: SessaoDoPedido, pedido: PedidoCriarEmpresa): Promise<EmpresaGuardada> {
    const nif = nifOuRecusa(pedido.nif);
    const { id: quem, gabineteId } = sessao.utilizador;
    return this.base.doGabinete(async (c) => {
      const nova =
        (await c.criarEmpresa(gabineteId, { nome: pedido.nome, nif })) ?? recusar('nif_repetido');
      await c.registar({
        gabineteId,
        utilizadorId: quem,
        acao: 'empresa_criada',
        objetoTipo: 'empresa',
        objetoId: nova.id,
      });
      return nova;
    });
  }

  /**
   * Muda o nome ou o NIF; o que muda fica no registo, com o antes e o depois. Devolve a empresa
   * como ficou, ou `undefined` se ela não existir no gabinete.
   */
  async editar(
    sessao: SessaoDoPedido,
    empresaId: number,
    pedido: PedidoEditarEmpresa,
  ): Promise<EmpresaGuardada | undefined> {
    const nif = pedido.nif === undefined ? undefined : nifOuRecusa(pedido.nif);
    const { id: quem, gabineteId } = sessao.utilizador;
    return this.base.doGabinete(async (c) => {
      const antes = await c.trancarEmpresa(gabineteId, empresaId);
      if (antes === undefined) return undefined;
      const depois = { ...antes, ...(pedido.nome === undefined ? {} : { nome: pedido.nome }) };
      if (nif !== undefined) depois.nif = nif;
      const mudou = (['nome', 'nif'] as const).filter((campo) => antes[campo] !== depois[campo]);
      if (mudou.length === 0) return antes;
      const mudancas = Object.fromEntries(mudou.map((campo) => [campo, depois[campo]]));
      if (!(await c.editarEmpresa(gabineteId, empresaId, mudancas))) recusar('nif_repetido');
      await c.registar({
        gabineteId,
        utilizadorId: quem,
        acao: 'empresa_editada',
        objetoTipo: 'empresa',
        objetoId: empresaId,
        antes: Object.fromEntries(mudou.map((campo) => [campo, antes[campo]])),
        depois: mudancas,
      });
      return depois;
    });
  }
}
