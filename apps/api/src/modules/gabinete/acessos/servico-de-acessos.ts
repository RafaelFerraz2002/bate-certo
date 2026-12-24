// Dar e retirar o acesso de uma pessoa a uma empresa (#52; ADR-003, secção 3), só pelo
// administrador (o guard confere-o, e também que a empresa é do gabinete dele). Fica no registo do
// gabinete: quem, a quem, que empresa e quando. Quem perde o acesso deixa de ver a empresa logo no
// pedido seguinte (o guard lê os acessos em cada pedido); o histórico do que lá fez fica com o nome
// dela (GL-06). Dar um acesso que já existe, ou retirar um que não existe, não muda nada nem fica no
// registo.

import { Inject, Injectable } from '@nestjs/common';
import {
  BASE_DE_DADOS,
  type BaseDeDados,
  type ConsultasDoGabinete,
} from '../../../database/index.ts';
import type { SessaoDoPedido } from '../../autenticacao/index.ts';
import { trancarComoAdministrador } from '../administrador-ativo.ts';
import { recusar } from '../recusas.ts';

@Injectable()
export class ServicoDeAcessos {
  constructor(@Inject(BASE_DE_DADOS) private readonly base: BaseDeDados) {}

  /** Dá à pessoa (do gabinete) o acesso à empresa; 404 se a pessoa não existir. */
  dar(sessao: SessaoDoPedido, empresaId: number, utilizadorId: number): Promise<void> {
    const { id: dadoPor, gabineteId } = sessao.utilizador;
    return this.mudar(sessao, empresaId, utilizadorId, 'acesso_dado', (c) =>
      c.darAcesso({ gabineteId, utilizadorId, empresaId, dadoPor }),
    );
  }

  /** Retira à pessoa (do gabinete) o acesso à empresa; 404 se a pessoa não existir. */
  retirar(sessao: SessaoDoPedido, empresaId: number, utilizadorId: number): Promise<void> {
    const { gabineteId } = sessao.utilizador;
    return this.mudar(sessao, empresaId, utilizadorId, 'acesso_retirado', (c) =>
      c.retirarAcesso(gabineteId, utilizadorId, empresaId),
    );
  }

  /**
   * Confirma quem pede (ainda administrador ativo) e a pessoa, faz a `escrita` e, se ela mudou alguma
   * coisa, deixa-a no registo.
   */
  private async mudar(
    sessao: SessaoDoPedido,
    empresaId: number,
    utilizadorId: number,
    acao: 'acesso_dado' | 'acesso_retirado',
    escrita: (c: ConsultasDoGabinete) => Promise<boolean>,
  ): Promise<void> {
    const { id: quem, gabineteId } = sessao.utilizador;
    await this.base.doGabinete(async (c) => {
      await trancarComoAdministrador(c, sessao);
      if ((await c.pessoaPorId(gabineteId, utilizadorId)) === undefined) {
        recusar('utilizador_desconhecido');
      }
      if (!(await escrita(c))) return;
      await c.registar({
        gabineteId,
        utilizadorId: quem,
        acao,
        objetoTipo: 'utilizador',
        objetoId: utilizadorId,
        depois: { empresaId },
      });
    });
  }
}
