// Entrar, sair, a sessão de cada pedido e mudar a password (#51; ADR-004, secções 1 e 3).
//
// Confirmar uma password faz-se em três passos, para a espera depois de falhas valer também com
// tentativas ao mesmo tempo e sem prender uma ligação à base de dados durante o hash:
// 1. numa transação, tranca-se a conta (`for update`), vê-se se está à espera e, se não estiver,
//    conta-se já a tentativa como falha;
// 2. fora da transação, calcula-se o hash (sempre um, mesmo quando já se sabe que falha: o tempo de
//    resposta não denuncia a conta);
// 3. noutra transação, uma password certa põe as falhas a zero; uma errada fica no registo.

import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { RecusaDaSessao } from '@bate-certo/contratos';
import {
  BASE_DE_DADOS,
  type BaseDeDados,
  type ConsultasDoGabinete,
  type Papel,
  type UtilizadorParaEntrar,
} from '../../../database/index.ts';
import { calcularHash, confirmarPassword } from '../passwords/hash.ts';
import { normalizarPassword } from '../passwords/normalizar.ts';
import { validarPasswordNova } from '../passwords/regras.ts';
import { esperaQueFalta } from './espera.ts';
import { recusa } from './recusas.ts';
import { gerarToken, hashDoToken } from './token.ts';
import { DURACAO_MAXIMA_MS, INATIVIDADE_MAXIMA_MS, sessaoValida } from './validade.ts';

/** A sessão de um pedido, depois de o guard a confirmar. */
export interface SessaoDoPedido {
  readonly id: number;
  readonly utilizador: {
    readonly id: number;
    readonly gabineteId: number;
    readonly nome: string;
    readonly nomeUtilizador: string;
    readonly papel: Papel;
  };
  /** Com a password temporária, só se pode mudar a password ou sair. */
  readonly passwordTemporaria: boolean;
}

/** Porque falhou uma tentativa; fica no registo do gabinete. */
type MotivoDaFalha =
  'conta_desativada' | 'em_espera' | 'password_errada' | 'utilizador_desconhecido';

/** O maior valor da coluna `falhas_seguidas` (integer do PostgreSQL). */
const FALHAS_MAXIMAS = 2 ** 31 - 1;

interface Tentativa {
  readonly utilizador: UtilizadorParaEntrar | undefined;
  /** Já se sabe que falha, antes do hash. */
  readonly motivo: MotivoDaFalha | undefined;
}

function sessaoDe(id: number, u: SessaoDoPedido['utilizador'] & { passwordTemporaria: boolean }) {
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
  } satisfies SessaoDoPedido;
}

@Injectable()
export class ServicoDeSessoes implements OnModuleInit {
  /** O hash de uma password ao acaso, para fazer o mesmo trabalho quando não há conta. */
  private hashFicticio: string | undefined;

  constructor(@Inject(BASE_DE_DADOS) private readonly base: BaseDeDados) {}

  async onModuleInit(): Promise<void> {
    this.hashFicticio = await calcularHash(gerarToken());
  }

  /**
   * Entra com o nome de utilizador e a password. Devolve o token (só para o cookie) e a sessão, ou
   * `undefined`, sem dizer porquê: uma conta que não existe, desativada, à espera ou com a password
   * errada dão a mesma resposta.
   */
  async entrar(
    nomeUtilizador: string,
    password: string,
  ): Promise<{ token: string; sessao: SessaoDoPedido } | undefined> {
    const agora = new Date();
    const tentativa = await this.base.doGabinete(async (c) =>
      this.comecarTentativa(c, await c.utilizadorPorNome(nomeUtilizador), agora),
    );
    const motivo = await this.conferir(password, tentativa);
    const u = tentativa.utilizador;
    return this.base.doGabinete(async (c) => {
      if (motivo !== undefined || u === undefined) {
        await this.registarFalha(c, 'entrada_falhada', null, tentativa, motivo);
        return undefined;
      }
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
      return { token, sessao: sessaoDe(id, u) };
    });
  }

  /**
   * A sessão do token do cookie, se ainda valer: renova a última atividade. Uma sessão acabada, ou
   * de uma pessoa desativada, apaga-se.
   */
  async sessaoDoToken(token: string | undefined): Promise<SessaoDoPedido | undefined> {
    if (token === undefined) return undefined;
    const agora = new Date();
    return this.base.doGabinete(async (c) => {
      const guardada = await c.sessaoPorToken(hashDoToken(token));
      if (guardada === undefined) return undefined;
      if (!guardada.utilizador.ativo || !sessaoValida(guardada, agora)) {
        await c.fecharSessao(guardada.id);
        return undefined;
      }
      await c.renovarSessao(guardada.id, agora);
      return sessaoDe(guardada.id, guardada.utilizador);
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
      return recusa(
        regras.motivo === 'curta' ? 'password_curta' : 'password_conhecida',
        regras.mensagem,
      );
    }
    if (normalizarPassword(atual) === normalizarPassword(nova)) return recusa('password_igual');

    const agora = new Date();
    const quem = sessao.utilizador.id;
    const tentativa = await this.base.doGabinete(async (c) =>
      this.comecarTentativa(c, await c.utilizadorPorId(quem), agora),
    );
    const motivo = await this.conferir(atual, tentativa);
    const u = tentativa.utilizador;
    const hashNovo = motivo === undefined ? await calcularHash(nova) : undefined;
    return this.base.doGabinete(async (c) => {
      if (u === undefined || hashNovo === undefined) {
        await this.registarFalha(c, 'mudanca_de_password_falhada', quem, tentativa, motivo);
        return recusa('password_atual_errada');
      }
      await c.guardarPassword(u.id, hashNovo);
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
   * conta-a já como falha (uma password certa, no passo 3, põe a contagem a zero).
   */
  private async comecarTentativa(
    c: ConsultasDoGabinete,
    utilizador: UtilizadorParaEntrar | undefined,
    agora: Date,
  ): Promise<Tentativa> {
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
  private async conferir(
    password: string,
    tentativa: Tentativa,
  ): Promise<MotivoDaFalha | undefined> {
    const { utilizador, motivo } = tentativa;
    const guardado =
      motivo === undefined && utilizador !== undefined
        ? utilizador.hashPassword
        : this.hashFicticio;
    if (guardado === undefined) throw new Error('O ServicoDeSessoes ainda não arrancou.');
    const certa = await confirmarPassword(password, guardado);
    return motivo ?? (certa ? undefined : 'password_errada');
  }

  /** Deixa a falha no registo do gabinete, sem a password nem o nome escrito. */
  private async registarFalha(
    c: ConsultasDoGabinete,
    acao: 'entrada_falhada' | 'mudanca_de_password_falhada',
    quem: number | null,
    { utilizador }: Tentativa,
    motivo: MotivoDaFalha | undefined,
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
      depois: { motivo: motivo ?? 'password_errada' },
    });
  }
}
