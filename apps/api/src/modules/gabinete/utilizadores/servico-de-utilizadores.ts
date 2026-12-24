// As pessoas do gabinete (#52; ADR-003, secção 3; ADR-004, secção 1), geridas só pelo administrador
// (o guard confere-o): criar, mudar o nome e o papel, desativar e voltar a ativar, e definir uma
// password temporária («esqueci-me da password»).
//
// - Uma pessoa desativa-se, nunca se apaga: o histórico fica com o nome dela (GL-06). Desativar
//   termina as sessões dela.
// - O gabinete tem sempre pelo menos um administrador ativo: não se tira o papel nem se desativa o
//   último. Cada mudança toma primeiro o trinco das pessoas do gabinete, e duas mudanças ao mesmo
//   tempo esperam uma pela outra: a segunda já conta sem quem a primeira tirou, e é recusada se
//   quem a pede deixou de ser administrador ativo.
// - A password temporária segue as regras do #165; as sessões da pessoa terminam e as falhas
//   seguidas voltam a zero (pode entrar logo). Nunca vai para o registo nem para as mensagens.
// - Tudo fica no registo do gabinete: quem fez, a quem, o quê, e o antes e o depois.

import { Inject, Injectable } from '@nestjs/common';
import type { Papel, PedidoCriarUtilizador, PedidoEditarUtilizador } from '@bate-certo/contratos';
import {
  BASE_DE_DADOS,
  type BaseDeDados,
  type ConsultasDoGabinete,
  type PessoaDoGabinete,
} from '../../../database/index.ts';
import {
  calcularHash,
  codigoDaRegra,
  type SessaoDoPedido,
  validarNomeDeUtilizador,
  validarPasswordNova,
} from '../../autenticacao/index.ts';
import { trancarComoAdministrador } from '../administrador-ativo.ts';
import { recusar } from '../recusas.ts';

/** O hash da password temporária, depois de conferir as regras (#165). */
async function hashDaPasswordTemporaria(password: string): Promise<string> {
  const regras = validarPasswordNova(password);
  if (!regras.valida) recusar(codigoDaRegra(regras.motivo), regras.mensagem);
  return calcularHash(password);
}

/** O que muda numa pessoa: só os campos com um valor diferente do que ela tem. */
interface Mudancas {
  nome?: string;
  papel?: Papel;
  ativo?: boolean;
}

function mudancasDe(pessoa: PessoaDoGabinete, pedido: PedidoEditarUtilizador): Mudancas {
  const mudancas: Mudancas = {};
  if (pedido.nome !== undefined && pedido.nome !== pessoa.nome) mudancas.nome = pedido.nome;
  if (pedido.papel !== undefined && pedido.papel !== pessoa.papel) mudancas.papel = pedido.papel;
  if (pedido.ativo !== undefined && pedido.ativo !== pessoa.ativo) mudancas.ativo = pedido.ativo;
  return mudancas;
}

/** Se, com as mudanças, a pessoa deixa de ser um administrador ativo. */
function deixaDeSerAdministradorAtivo(pessoa: PessoaDoGabinete, mudancas: Mudancas): boolean {
  const eraAdministradorAtivo = pessoa.papel === 'administrador' && pessoa.ativo;
  return eraAdministradorAtivo && (mudancas.papel !== undefined || mudancas.ativo === false);
}

@Injectable()
export class ServicoDeUtilizadores {
  constructor(@Inject(BASE_DE_DADOS) private readonly base: BaseDeDados) {}

  /** As pessoas do gabinete, ativas e desativadas, com as empresas a que têm acesso. */
  async listar(sessao: SessaoDoPedido): Promise<PessoaDoGabinete[]> {
    return this.base.doGabinete((c) => c.pessoas(sessao.utilizador.gabineteId));
  }

  /** Cria a pessoa, com a password temporária (muda-a ao entrar) e sem acessos. */
  async criar(sessao: SessaoDoPedido, pedido: PedidoCriarUtilizador): Promise<PessoaDoGabinete> {
    const nomeValido = validarNomeDeUtilizador(pedido.nomeUtilizador);
    if (!nomeValido.valido) recusar('nome_de_utilizador_invalido', nomeValido.mensagem);
    const hashPassword = await hashDaPasswordTemporaria(pedido.password);
    const { id: quem, gabineteId } = sessao.utilizador;
    return this.base.doGabinete(async (c) => {
      await trancarComoAdministrador(c, sessao);
      const id =
        (await c.criarPessoa(gabineteId, {
          nome: pedido.nome,
          nomeUtilizador: pedido.nomeUtilizador,
          papel: pedido.papel,
          hashPassword,
        })) ?? recusar('nome_de_utilizador_repetido');
      await c.registar({
        gabineteId,
        utilizadorId: quem,
        acao: 'utilizador_criado',
        objetoTipo: 'utilizador',
        objetoId: id,
        depois: { papel: pedido.papel },
      });
      return this.pessoa(c, gabineteId, id);
    });
  }

  /**
   * Muda o nome, o papel ou se a pessoa está ativa. Recusa tirar o último administrador ativo.
   * Desativar termina as sessões da pessoa.
   */
  async editar(
    sessao: SessaoDoPedido,
    utilizadorId: number,
    pedido: PedidoEditarUtilizador,
  ): Promise<PessoaDoGabinete> {
    const { id: quem, gabineteId } = sessao.utilizador;
    return this.base.doGabinete(async (c) => {
      // Primeiro o trinco do gabinete e só depois a pessoa: a mesma ordem em todas as mudanças.
      const administradores = await trancarComoAdministrador(c, sessao);
      const pessoa = await this.pessoa(c, gabineteId, utilizadorId);
      const mudancas = mudancasDe(pessoa, pedido);
      if (
        deixaDeSerAdministradorAtivo(pessoa, mudancas) &&
        !administradores.some((id) => id !== utilizadorId)
      ) {
        recusar('ultimo_administrador');
      }
      if (Object.keys(mudancas).length === 0) return pessoa;
      await c.editarPessoa(gabineteId, utilizadorId, mudancas);
      const registar = (
        acao:
          'papel_mudado' | 'utilizador_desativado' | 'utilizador_editado' | 'utilizador_reativado',
        antes?: Record<string, unknown>,
        depois?: Record<string, unknown>,
      ) =>
        c.registar({
          gabineteId,
          utilizadorId: quem,
          acao,
          objetoTipo: 'utilizador',
          objetoId: utilizadorId,
          antes,
          depois,
        });
      if (mudancas.nome !== undefined) {
        await registar('utilizador_editado', { nome: pessoa.nome }, { nome: mudancas.nome });
      }
      if (mudancas.papel !== undefined) {
        await registar('papel_mudado', { papel: pessoa.papel }, { papel: mudancas.papel });
      }
      if (mudancas.ativo === false) {
        const sessoesTerminadas = await c.fecharSessoesDe(gabineteId, utilizadorId);
        await registar('utilizador_desativado', undefined, { sessoesTerminadas });
      }
      if (mudancas.ativo === true) await registar('utilizador_reativado');
      return { ...pessoa, ...mudancas };
    });
  }

  /**
   * Define uma password temporária: a pessoa muda-a ao entrar, as sessões dela terminam e as falhas
   * seguidas voltam a zero. Fica no registo, sem a password.
   */
  async definirPasswordTemporaria(
    sessao: SessaoDoPedido,
    utilizadorId: number,
    password: string,
  ): Promise<void> {
    const hashPassword = await hashDaPasswordTemporaria(password);
    const { id: quem, gabineteId } = sessao.utilizador;
    await this.base.doGabinete(async (c) => {
      await trancarComoAdministrador(c, sessao);
      await this.pessoa(c, gabineteId, utilizadorId);
      await c.guardarPassword(utilizadorId, hashPassword, true);
      const sessoesTerminadas = await c.fecharSessoesDe(gabineteId, utilizadorId);
      await c.registar({
        gabineteId,
        utilizadorId: quem,
        acao: 'password_temporaria_definida',
        objetoTipo: 'utilizador',
        objetoId: utilizadorId,
        depois: { passwordTemporaria: true, sessoesTerminadas },
      });
    });
  }

  /** A pessoa do gabinete, trancada; se não existir (ou for de outro gabinete), 404. */
  private async pessoa(
    c: ConsultasDoGabinete,
    gabineteId: number,
    id: number,
  ): Promise<PessoaDoGabinete> {
    return (await c.pessoaPorId(gabineteId, id)) ?? recusar('utilizador_desconhecido');
  }
}
