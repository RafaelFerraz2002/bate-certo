// Entrar, sair, a sessão de cada pedido e mudar a password (#51; ADR-004, secções 1 e 3).
//
// Confirmar uma password faz-se em três passos, para a espera depois de falhas valer também com
// tentativas ao mesmo tempo e sem prender uma ligação à base de dados durante o hash:
// 1. numa transação, tranca-se a conta (`for no key update`), vê-se se está à espera e, se não estiver,
//    conta-se já a tentativa como falha. Se a API cair antes do passo 3, ou se a gravação dele
//    falhar, a falha fica contada mas sem linha no registo ⚠️ (aceite pelo dono, 2026-12-23);
// 2. fora da transação, calcula-se o hash (sempre um, mesmo quando já se sabe que falha: o tempo de
//    resposta é o do hash, e não denuncia a conta; fica só a diferença de uma escrita pequena na
//    base de dados, de milissegundos, entre uma conta ativa e as outras ⚠️);
// 3. noutra transação, que volta a trancar a conta, uma password certa põe as falhas a zero, se a
//    conta não mudou de password nem foi desativada durante o hash; uma errada fica no registo.

import { Inject, Injectable } from '@nestjs/common';
import type { CodigoDeRecusaDaSessao, RecusaDaSessao } from '@bate-certo/contratos';
import {
  BASE_DE_DADOS,
  type BaseDeDados,
  type ConsultasDoGabinete,
  type SessaoGuardada,
  type UtilizadorParaEntrar,
} from '../../../database/index.ts';
import { calcularHash, confirmarPassword } from '../passwords/hash.ts';
import { normalizarPassword } from '../passwords/normalizar.ts';
import { validarPasswordNova, type ValidacaoPassword } from '../passwords/regras.ts';
import { esperaQueFalta } from './espera.ts';
import { recusa } from './recusas.ts';
import { gerarToken, hashDoToken } from './token.ts';
import { DURACAO_MAXIMA_MS, INATIVIDADE_MAXIMA_MS, sessaoValida } from './validade.ts';

/** A sessão de um pedido, depois de o guard a confirmar. */
export interface SessaoDoPedido {
  readonly id: number;
  readonly utilizador: Omit<SessaoGuardada['utilizador'], 'ativo' | 'passwordTemporaria'>;
  /** Com a password temporária, só se pode mudar a password, sair ou ver quem sou. */
  readonly passwordTemporaria: boolean;
  /**
   * As empresas que a pessoa pode ver neste pedido (#52; ADR-003, secção 4), lidas de novo em cada
   * pedido: um acesso dado ou retirado vale logo no pedido seguinte. Todas as do gabinete, para um
   * administrador; vazia, para um colaborador sem acessos.
   */
  readonly empresas: readonly number[];
}

/** Porque falhou uma tentativa; fica no registo do gabinete. */
type MotivoDaFalha =
  | 'conta_alterada'
  | 'conta_desativada'
  | 'em_espera'
  | 'password_errada'
  | 'utilizador_desconhecido';

/** A recusa de cada regra da password nova. */
const RECUSA_DA_REGRA = {
  curta: 'password_curta',
  // O contrato já recusa uma password longa com 400; esta é a de quem chama o serviço sem ele.
  longa: 'password_longa',
  so_espacos: 'password_so_espacos',
  conhecida: 'password_conhecida',
} as const satisfies Record<
  Extract<ValidacaoPassword, { valida: false }>['motivo'],
  CodigoDeRecusaDaSessao
>;

/** O maior valor da coluna `falhas_seguidas` (integer do PostgreSQL). */
const FALHAS_MAXIMAS = 2 ** 31 - 1;

interface Tentativa {
  readonly utilizador: UtilizadorParaEntrar | undefined;
  /** Já se sabe que falha, antes do hash. */
  readonly motivo: MotivoDaFalha | undefined;
}

/** Uma tentativa que falhou: a conta, se havia, e porquê. */
interface Falha {
  readonly utilizador: UtilizadorParaEntrar | undefined;
  readonly motivo: MotivoDaFalha;
}

type Conferida =
  | { readonly certa: true; readonly utilizador: UtilizadorParaEntrar }
  | { readonly certa: false; readonly falha: Falha };

/** A sessão do pedido, com as empresas que a pessoa pode ver, lidas na mesma transação. */
async function sessaoDe(
  c: ConsultasDoGabinete,
  id: number,
  u: SessaoGuardada['utilizador'],
): Promise<SessaoDoPedido> {
  return {
    id,
    utilizador: {
      id: u.id,
      gabineteId: u.gabineteId,
      nome: u.nome,
      nomeUtilizador: u.nomeUtilizador,
      papel: u.papel,
    },
    passwordTemporaria: u.passwordTemporaria,
    empresas: await c.empresasPermitidas(u),
  };
}

@Injectable()
export class ServicoDeSessoes {
  /** O hash de uma password ao acaso, para fazer o mesmo trabalho quando não há conta. */
  private readonly hashFicticio = calcularHash(gerarToken());

  constructor(@Inject(BASE_DE_DADOS) private readonly base: BaseDeDados) {}

  /**
   * Entra com o nome de utilizador e a password. Devolve o token (só para o cookie) e a sessão, ou
   * `undefined`, sem dizer porquê: uma conta que não existe, desativada, à espera ou com a password
   * errada dão a mesma resposta.
   */
  async entrar(
    nomeUtilizador: string,
    password: string,
  ): Promise<{ token: string; sessao: SessaoDoPedido } | undefined> {
    const tentativa = await this.base.doGabinete(async (c) =>
      this.comecarTentativa(c, await c.utilizadorPorNome(nomeUtilizador)),
    );
    const conferida = await this.conferir(password, tentativa);
    return this.base.doGabinete(async (c) => {
      const final = await this.aindaCerta(c, conferida);
      if (!final.certa) {
        await this.registarFalha(c, 'entrada_falhada', null, final.falha);
        return undefined;
      }
      const u = final.utilizador;
      // A hora depois de trancar a conta outra vez (no aindaCerta).
      const agora = new Date();
      await c.guardarFalhas(u.id, 0, null);
      // As sessões da pessoa que já acabaram e ninguém fechou (o browser fechou-se sem sair).
      await c.fecharSessoesAcabadas(
        u.id,
        new Date(agora.getTime() - DURACAO_MAXIMA_MS),
        new Date(agora.getTime() - INATIVIDADE_MAXIMA_MS),
      );
      const token = gerarToken();
      const id = await c.abrirSessao(u.id, hashDoToken(token), agora);
      await c.registar({
        gabineteId: u.gabineteId,
        utilizadorId: u.id,
        acao: 'entrada',
        objetoTipo: 'sessao',
        objetoId: id,
      });
      return { token, sessao: await sessaoDe(c, id, u) };
    });
  }

  /**
   * A sessão do token do cookie, se ainda valer: renova a última atividade e lê as empresas que a
   * pessoa pode ver (com o papel de agora). Uma sessão acabada, ou de uma pessoa desativada, apaga-se.
   */
  async sessaoDoToken(token: string | undefined): Promise<SessaoDoPedido | undefined> {
    if (token === undefined) return undefined;
    return this.base.doGabinete(async (c) => {
      const guardada = await c.sessaoPorToken(hashDoToken(token));
      if (guardada === undefined) return undefined;
      // A hora depois de trancar a sessão: um pedido que esperou pelo trinco vê a renovação do outro.
      const agora = new Date();
      if (!guardada.utilizador.ativo || !sessaoValida(guardada, agora)) {
        await c.fecharSessao(guardada.id);
        return undefined;
      }
      await c.renovarSessao(guardada.id, agora);
      return sessaoDe(c, guardada.id, guardada.utilizador);
    });
  }

  /** Termina a sessão no servidor e deixa a saída no registo. */
  async sair(sessao: SessaoDoPedido): Promise<void> {
    await this.base.doGabinete(async (c) => {
      await c.fecharSessao(sessao.id);
      await c.registar({
        gabineteId: sessao.utilizador.gabineteId,
        utilizadorId: sessao.utilizador.id,
        acao: 'saida',
        objetoTipo: 'sessao',
        objetoId: sessao.id,
      });
    });
  }

  /**
   * Muda a password da pessoa da sessão, depois de confirmar a atual (com a mesma espera depois de
   * falhas de entrar). Deixa de ser temporária e as outras sessões da pessoa terminam. Devolve a
   * recusa, ou `undefined` se mudou.
   */
  async mudarPassword(
    sessao: SessaoDoPedido,
    atual: string,
    nova: string,
  ): Promise<RecusaDaSessao | undefined> {
    const regras = validarPasswordNova(nova);
    if (!regras.valida) {
      return recusa(RECUSA_DA_REGRA[regras.motivo], regras.mensagem);
    }
    if (normalizarPassword(atual) === normalizarPassword(nova)) return recusa('password_igual');

    const quem = sessao.utilizador.id;
    const tentativa = await this.base.doGabinete(async (c) =>
      this.comecarTentativa(c, await c.utilizadorPorId(quem)),
    );
    const conferida = await this.conferir(atual, tentativa);
    const hashNovo = conferida.certa ? await calcularHash(nova) : undefined;
    return this.base.doGabinete(async (c) => {
      const final = await this.aindaCerta(c, conferida);
      if (!final.certa) {
        await this.registarFalha(c, 'mudanca_de_password_falhada', quem, final.falha);
        return recusa('password_atual_errada');
      }
      const u = final.utilizador;
      // A password atual estava certa: o hash da nova já está calculado.
      await c.guardarPassword(u.id, hashNovo ?? (await calcularHash(nova)));
      const sessoesTerminadas = await c.fecharOutrasSessoes(u.id, sessao.id);
      await c.registar({
        gabineteId: u.gabineteId,
        utilizadorId: u.id,
        acao: 'mudanca_de_password',
        objetoTipo: 'utilizador',
        objetoId: u.id,
        depois: { passwordTemporaria: false, sessoesTerminadas },
      });
      return undefined;
    });
  }

  /**
   * Passo 1, dentro da transação que trancou a conta: vê se ela aceita a tentativa e, se aceitar,
   * conta-a já como falha (uma password certa, no passo 3, põe a contagem a zero). A hora lê-se aqui,
   * depois do trinco: uma tentativa que esperou por outra não compara a falha dessa com uma hora
   * anterior a ela (parecia um relógio para trás, e passava a espera).
   */
  private async comecarTentativa(
    c: ConsultasDoGabinete,
    utilizador: UtilizadorParaEntrar | undefined,
  ): Promise<Tentativa> {
    const agora = new Date();
    if (utilizador === undefined) return { utilizador, motivo: 'utilizador_desconhecido' };
    if (!utilizador.ativo) return { utilizador, motivo: 'conta_desativada' };
    if (esperaQueFalta(utilizador.falhasSeguidas, utilizador.ultimaFalha, agora) > 0) {
      return { utilizador, motivo: 'em_espera' };
    }
    const falhas = Math.min(utilizador.falhasSeguidas + 1, FALHAS_MAXIMAS);
    await c.guardarFalhas(utilizador.id, falhas, agora);
    return { utilizador, motivo: undefined };
  }

  /** Passo 2: confere a password, sempre com um hash, mesmo quando já se sabe que falha. */
  private async conferir(password: string, { utilizador, motivo }: Tentativa): Promise<Conferida> {
    if (motivo !== undefined || utilizador === undefined) {
      await confirmarPassword(password, await this.hashFicticio);
      return { certa: false, falha: { utilizador, motivo: motivo ?? 'utilizador_desconhecido' } };
    }
    return (await confirmarPassword(password, utilizador.hashPassword))
      ? { certa: true, utilizador }
      : { certa: false, falha: { utilizador, motivo: 'password_errada' } };
  }

  /**
   * Passo 3, dentro da transação: volta a trancar a conta confirmada e só a dá como certa se,
   * durante o hash, não mudou de password nem foi desativada. Senão, a password confirmada já não é
   * a da conta (ou a conta já não entra), e a tentativa falha.
   */
  private async aindaCerta(c: ConsultasDoGabinete, conferida: Conferida): Promise<Conferida> {
    if (!conferida.certa) return conferida;
    const relida = await c.utilizadorPorId(conferida.utilizador.id);
    if (relida?.ativo === true && relida.hashPassword === conferida.utilizador.hashPassword) {
      return { certa: true, utilizador: relida };
    }
    return { certa: false, falha: { utilizador: conferida.utilizador, motivo: 'conta_alterada' } };
  }

  /** Deixa a falha no registo do gabinete, sem a password nem o nome escrito. */
  private async registarFalha(
    c: ConsultasDoGabinete,
    acao: 'entrada_falhada' | 'mudanca_de_password_falhada',
    quem: number | null,
    { utilizador, motivo }: Falha,
  ): Promise<void> {
    // Sem conta, o gabinete é o da instalação (se houver só um). O nome escrito não se guarda: às
    // vezes é a password, escrita no campo errado.
    const gabineteId = utilizador?.gabineteId ?? (await c.gabineteDaInstalacao());
    if (gabineteId === undefined) return;
    await c.registar({
      gabineteId,
      utilizadorId: quem,
      acao,
      ...(utilizador === undefined ? {} : { objetoTipo: 'utilizador', objetoId: utilizador.id }),
      depois: { motivo },
    });
  }
}
