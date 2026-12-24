// As consultas às tabelas do gabinete (#51): utilizadores, sessões e o registo do gabinete. Ficam
// aqui, e não nos módulos, porque só o código de database/ usa o Drizzle (eslint.config.mjs; ponto
// da revisão do #49): os módulos recebem estas funções, já presas à transação, e nunca o `tx`. As da
// gestão das empresas, das pessoas e dos acessos (#52) estão em consultas-de-gestao.ts e juntam-se
// a estas.

import { and, eq, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import type { Transacao } from './base-de-dados.ts';
import { criarConsultasDeGestao, type ConsultasDeGestao } from './consultas-de-gestao.ts';
import {
  gabinete,
  registoGabinete,
  sessao,
  utilizador,
  type NovoRegistoGabinete,
  type Papel,
} from './esquema/index.ts';

/** Um utilizador, com o que é preciso para confirmar a password e a espera depois de falhas. */
export interface UtilizadorParaEntrar {
  readonly id: number;
  readonly gabineteId: number;
  readonly nome: string;
  readonly nomeUtilizador: string;
  readonly papel: Papel;
  readonly hashPassword: string;
  readonly passwordTemporaria: boolean;
  readonly ativo: boolean;
  readonly falhasSeguidas: number;
  readonly ultimaFalha: Date | null;
}

/** Uma sessão guardada, com a pessoa dela (sem o hash da password). */
export interface SessaoGuardada {
  readonly id: number;
  readonly criadaEm: Date;
  readonly ultimaAtividade: Date;
  readonly utilizador: Omit<
    UtilizadorParaEntrar,
    'hashPassword' | 'falhasSeguidas' | 'ultimaFalha'
  >;
}

export interface ConsultasDoGabinete extends ConsultasDeGestao {
  /** O gabinete da instalação, se houver só um (uma instalação serve um só gabinete). */
  gabineteDaInstalacao(): Promise<number | undefined>;
  /**
   * O utilizador com este nome de utilizador, trancado até ao fim da transação (`for no key update`):
   * duas tentativas ao mesmo tempo na mesma conta não passam as duas pela espera. O trinco deixa
   * passar o `key share` das chaves estrangeiras (o registo ou a sessão de outra transação que
   * aponta para a pessoa): com `for update`, sair de uma sessão e mudar a password noutra trancavam-se
   * uma à outra. Com o nome em mais de um gabinete, nenhum: não se sabe qual é.
   */
  utilizadorPorNome(nomeUtilizador: string): Promise<UtilizadorParaEntrar | undefined>;
  /** O utilizador com este id, trancado como no `utilizadorPorNome`. */
  utilizadorPorId(id: number): Promise<UtilizadorParaEntrar | undefined>;
  /** Guarda a contagem das falhas seguidas e a hora da última. */
  guardarFalhas(id: number, falhasSeguidas: number, ultimaFalha: Date | null): Promise<void>;
  /**
   * Guarda o hash de uma password nova e põe as falhas a zero. Por omissão deixa de ser temporária;
   * com `temporaria`, a pessoa muda-a ao entrar (a que o administrador define, #52).
   */
  guardarPassword(id: number, hashPassword: string, temporaria?: boolean): Promise<void>;
  /** Abre uma sessão com o hash do token; devolve o seu id. */
  abrirSessao(utilizadorId: number, tokenHash: string, agora: Date): Promise<number>;
  /**
   * A sessão com este hash do token, com a pessoa dela, trancada até ao fim da transação: dois
   * pedidos ao mesmo tempo não decidem com a mesma última atividade (um apagava a que o outro
   * acabou de renovar).
   */
  sessaoPorToken(tokenHash: string): Promise<SessaoGuardada | undefined>;
  /**
   * Se a sessão ainda existe, trancada contra ser apagada até ao fim da transação (`for key share`).
   */
  sessaoAberta(id: number): Promise<boolean>;
  /** A última atividade passa a `agora`, se for depois da que lá está (o relógio pode recuar). */
  renovarSessao(id: number, agora: Date): Promise<void>;
  /** Apaga a sessão; diz se ela existia. */
  fecharSessao(id: number): Promise<boolean>;
  /** Apaga as sessões da pessoa menos a `exceto`; devolve quantas. */
  fecharOutrasSessoes(utilizadorId: number, exceto: number): Promise<number>;
  /**
   * Apaga as sessões da pessoa abertas até `criadasAte` ou paradas desde `paradasDesde` (as que já
   * acabaram); devolve quantas.
   */
  fecharSessoesAcabadas(
    utilizadorId: number,
    criadasAte: Date,
    paradasDesde: Date,
  ): Promise<number>;
  /** Acrescenta uma linha ao registo do gabinete. Nunca leva passwords, hashes nem tokens. */
  registar(entrada: NovoRegistoGabinete): Promise<void>;
}

/** As colunas da pessoa de uma sessão (sem o hash da password nem as falhas). */
const COLUNAS_DA_PESSOA = {
  id: utilizador.id,
  gabineteId: utilizador.gabineteId,
  nome: utilizador.nome,
  nomeUtilizador: utilizador.nomeUtilizador,
  papel: utilizador.papel,
  passwordTemporaria: utilizador.passwordTemporaria,
  ativo: utilizador.ativo,
};

const COLUNAS_DO_UTILIZADOR = {
  ...COLUNAS_DA_PESSOA,
  hashPassword: utilizador.hashPassword,
  falhasSeguidas: utilizador.falhasSeguidas,
  ultimaFalha: utilizador.ultimaFalha,
};

/** As consultas presas a uma transação: só valem dentro dela (o `tx` recusa-as depois). */
export function criarConsultasDoGabinete(tx: Transacao): ConsultasDoGabinete {
  const umUtilizador = async (filtro: SQL): Promise<UtilizadorParaEntrar | undefined> => {
    const linhas = await tx
      .select(COLUNAS_DO_UTILIZADOR)
      .from(utilizador)
      .where(filtro)
      .limit(2)
      .for('no key update');
    return linhas.length === 1 ? linhas[0] : undefined;
  };

  return {
    ...criarConsultasDeGestao(tx),

    async gabineteDaInstalacao() {
      const linhas = await tx.select({ id: gabinete.id }).from(gabinete).limit(2);
      return linhas.length === 1 ? linhas[0]?.id : undefined;
    },

    utilizadorPorNome: (nomeUtilizador) =>
      umUtilizador(eq(utilizador.nomeUtilizador, nomeUtilizador)),

    utilizadorPorId: (id) => umUtilizador(eq(utilizador.id, id)),

    async guardarFalhas(id, falhasSeguidas, ultimaFalha) {
      await tx.update(utilizador).set({ falhasSeguidas, ultimaFalha }).where(eq(utilizador.id, id));
    },

    async guardarPassword(id, hashPassword, temporaria = false) {
      await tx
        .update(utilizador)
        .set({ hashPassword, passwordTemporaria: temporaria, falhasSeguidas: 0, ultimaFalha: null })
        .where(eq(utilizador.id, id));
    },

    async abrirSessao(utilizadorId, tokenHash, agora) {
      const [nova] = await tx
        .insert(sessao)
        .values({ utilizadorId, tokenHash, criadaEm: agora, ultimaAtividade: agora })
        .returning({ id: sessao.id });
      if (nova === undefined) throw new Error('O PostgreSQL não devolveu a sessão criada.');
      return nova.id;
    },

    async sessaoPorToken(tokenHash) {
      const [linha] = await tx
        .select({
          id: sessao.id,
          criadaEm: sessao.criadaEm,
          ultimaAtividade: sessao.ultimaAtividade,
          utilizador: COLUNAS_DA_PESSOA,
        })
        .from(sessao)
        .innerJoin(utilizador, eq(sessao.utilizadorId, utilizador.id))
        .where(eq(sessao.tokenHash, tokenHash))
        .for('update', { of: sessao });
      return linha;
    },

    async sessaoAberta(id) {
      const linhas = await tx
        .select({ id: sessao.id })
        .from(sessao)
        .where(eq(sessao.id, id))
        .for('key share');
      return linhas.length > 0;
    },

    async renovarSessao(id, agora) {
      await tx
        .update(sessao)
        .set({ ultimaAtividade: sql`greatest(${sessao.ultimaAtividade}, ${agora})` })
        .where(eq(sessao.id, id));
    },

    async fecharSessao(id) {
      const apagadas = await tx
        .delete(sessao)
        .where(eq(sessao.id, id))
        .returning({ id: sessao.id });
      return apagadas.length > 0;
    },

    async fecharOutrasSessoes(utilizadorId, exceto) {
      return (
        await tx
          .delete(sessao)
          .where(and(eq(sessao.utilizadorId, utilizadorId), ne(sessao.id, exceto)))
          .returning({ id: sessao.id })
      ).length;
    },

    async fecharSessoesAcabadas(utilizadorId, criadasAte, paradasDesde) {
      return (
        await tx
          .delete(sessao)
          .where(
            and(
              eq(sessao.utilizadorId, utilizadorId),
              or(lte(sessao.criadaEm, criadasAte), lte(sessao.ultimaAtividade, paradasDesde)),
            ),
          )
          .returning({ id: sessao.id })
      ).length;
    },

    async registar(entrada) {
      await tx.insert(registoGabinete).values(entrada);
    },
  };
}
