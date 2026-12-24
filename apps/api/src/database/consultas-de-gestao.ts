// As consultas da gestão do gabinete (#52; ADR-003, secções 3 e 4): as empresas que cada pessoa pode
// ver, e criar e mudar empresas, pessoas e acessos. Como as do login (consultas-do-gabinete.ts),
// ficam em database/ e os módulos recebem-nas já presas à transação do `doGabinete`. Todas levam o
// gabinete de quem pede: uma pessoa ou uma empresa de outro gabinete é como se não existisse.

import { and, asc, eq, inArray, type SQL } from 'drizzle-orm';
import type { Transacao } from './base-de-dados.ts';
import { acesso, empresa, sessao, utilizador, type Papel } from './esquema/index.ts';

/** O código do PostgreSQL de um valor repetido numa restrição de unicidade. */
const VIOLA_UNICIDADE = '23505';

/** Uma empresa do gabinete. */
export interface EmpresaGuardada {
  readonly id: number;
  readonly nome: string;
  readonly nif: string;
}

/** Uma pessoa do gabinete, sem o hash da password, com as empresas a que tem acesso. */
export interface PessoaDoGabinete {
  readonly id: number;
  readonly nome: string;
  readonly nomeUtilizador: string;
  readonly papel: Papel;
  readonly ativo: boolean;
  readonly passwordTemporaria: boolean;
  /** Os ids das empresas a que tem acesso, por ordem. */
  readonly empresas: number[];
}

/** Quem faz o pedido, para saber que empresas pode ver. */
export interface QuemPede {
  readonly id: number;
  readonly gabineteId: number;
  readonly papel: Papel;
}

export interface ConsultasDeGestao {
  /**
   * As empresas que a pessoa pode ver, por ordem do id: todas as do gabinete, se for administradora;
   * senão, só aquelas a que tem acesso (nenhuma, se não tiver acessos).
   */
  empresasPermitidas(quem: QuemPede): Promise<number[]>;
  /** As empresas do gabinete com estes ids, por ordem do nome. */
  empresas(gabineteId: number, ids: readonly number[]): Promise<EmpresaGuardada[]>;
  /** A empresa do gabinete com este id. */
  empresaPorId(gabineteId: number, id: number): Promise<EmpresaGuardada | undefined>;
  /**
   * A empresa, trancada até ao fim da transação (`for no key update`): duas edições ao mesmo tempo
   * registam cada uma o antes que a outra deixou.
   */
  trancarEmpresa(gabineteId: number, id: number): Promise<EmpresaGuardada | undefined>;
  /** Cria a empresa; sem nada (`undefined`) se o gabinete já tiver uma com o mesmo NIF. */
  criarEmpresa(
    gabineteId: number,
    dados: { readonly nome: string; readonly nif: string },
  ): Promise<EmpresaGuardada | undefined>;
  /** Muda o nome ou o NIF da empresa; `false` se o gabinete já tiver outra com o mesmo NIF. */
  editarEmpresa(
    gabineteId: number,
    id: number,
    dados: { readonly nome?: string; readonly nif?: string },
  ): Promise<boolean>;
  /** As pessoas do gabinete, por ordem do nome. */
  pessoas(gabineteId: number): Promise<PessoaDoGabinete[]>;
  /**
   * A pessoa do gabinete com este id, trancada até ao fim da transação (`for no key update`, como no
   * login): duas mudanças ao mesmo tempo na mesma pessoa não decidem com o mesmo estado.
   */
  pessoaPorId(gabineteId: number, id: number): Promise<PessoaDoGabinete | undefined>;
  /**
   * Os administradores ativos do gabinete, trancados até ao fim da transação, por ordem do id (a
   * mesma ordem em todas as transações, para não se trancarem uma à outra). Duas mudanças ao mesmo
   * tempo que tiram administradores esperam uma pela outra, e a segunda conta sem quem a primeira
   * tirou: o gabinete nunca fica sem administrador.
   */
  trancarAdministradoresAtivos(gabineteId: number): Promise<number[]>;
  /** Cria a pessoa, com password temporária; sem nada se o nome de utilizador já existir. */
  criarPessoa(
    gabineteId: number,
    dados: {
      readonly nome: string;
      readonly nomeUtilizador: string;
      readonly papel: Papel;
      readonly hashPassword: string;
    },
  ): Promise<number | undefined>;
  /** Muda o nome, o papel ou se está ativa. */
  editarPessoa(
    id: number,
    dados: { readonly nome?: string; readonly papel?: Papel; readonly ativo?: boolean },
  ): Promise<void>;
  /** Guarda o hash de uma password temporária: a pessoa muda-a ao entrar; as falhas voltam a zero. */
  definirPasswordTemporaria(id: number, hashPassword: string): Promise<void>;
  /** Apaga todas as sessões da pessoa; devolve quantas. */
  fecharSessoesDe(utilizadorId: number): Promise<number>;
  /** Dá à pessoa o acesso à empresa; `false` se ela já o tinha. */
  darAcesso(dados: {
    readonly gabineteId: number;
    readonly utilizadorId: number;
    readonly empresaId: number;
    readonly dadoPor: number;
  }): Promise<boolean>;
  /** Retira à pessoa o acesso à empresa; `false` se ela não o tinha. */
  retirarAcesso(utilizadorId: number, empresaId: number): Promise<boolean>;
}

/** Se o erro (ou a sua causa, com o Drizzle) é um valor repetido nesta restrição de unicidade. */
function violaUnicidade(erro: unknown, restricao: string): boolean {
  const pg = erro instanceof Error && erro.cause instanceof Error ? erro.cause : erro;
  return (
    pg instanceof Error &&
    (pg as { code?: unknown }).code === VIOLA_UNICIDADE &&
    (pg as { constraint?: unknown }).constraint === restricao
  );
}

const COLUNAS_DA_EMPRESA = { id: empresa.id, nome: empresa.nome, nif: empresa.nif };

const COLUNAS_DA_PESSOA = {
  id: utilizador.id,
  nome: utilizador.nome,
  nomeUtilizador: utilizador.nomeUtilizador,
  papel: utilizador.papel,
  ativo: utilizador.ativo,
  passwordTemporaria: utilizador.passwordTemporaria,
};

/** As consultas presas a uma transação: só valem dentro dela (o `tx` recusa-as depois). */
export function criarConsultasDeGestao(tx: Transacao): ConsultasDeGestao {
  /**
   * Corre a escrita num savepoint: um valor repetido em `restricao` desfaz só a escrita, e a
   * transação continua (para o registo, ou para devolver a recusa). Devolve `undefined` nesse caso.
   */
  async function semRepetir<T>(
    restricao: string,
    escrita: (sp: Transacao) => Promise<T>,
  ): Promise<T | undefined> {
    try {
      return await tx.transaction(escrita);
    } catch (erro) {
      if (violaUnicidade(erro, restricao)) return undefined;
      throw erro;
    }
  }

  /** As empresas de cada pessoa, pelas linhas dos acessos que o `filtro` escolhe. */
  async function empresasDe(filtro: SQL | undefined): Promise<Map<number, number[]>> {
    const linhas = await tx
      .select({ utilizadorId: acesso.utilizadorId, empresaId: acesso.empresaId })
      .from(acesso)
      .where(filtro)
      .orderBy(asc(acesso.empresaId));
    const porPessoa = new Map<number, number[]>();
    for (const { utilizadorId, empresaId } of linhas) {
      porPessoa.set(utilizadorId, [...(porPessoa.get(utilizadorId) ?? []), empresaId]);
    }
    return porPessoa;
  }

  return {
    async empresasPermitidas({ id, gabineteId, papel }) {
      if (papel === 'administrador') {
        const linhas = await tx
          .select({ id: empresa.id })
          .from(empresa)
          .where(eq(empresa.gabineteId, gabineteId))
          .orderBy(asc(empresa.id));
        return linhas.map((l) => l.id);
      }
      const linhas = await tx
        .select({ id: acesso.empresaId })
        .from(acesso)
        .where(and(eq(acesso.gabineteId, gabineteId), eq(acesso.utilizadorId, id)))
        .orderBy(asc(acesso.empresaId));
      return linhas.map((l) => l.id);
    },

    async empresas(gabineteId, ids) {
      if (ids.length === 0) return [];
      return tx
        .select(COLUNAS_DA_EMPRESA)
        .from(empresa)
        .where(and(eq(empresa.gabineteId, gabineteId), inArray(empresa.id, [...ids])))
        .orderBy(asc(empresa.nome), asc(empresa.id));
    },

    async empresaPorId(gabineteId, id) {
      const [linha] = await tx
        .select(COLUNAS_DA_EMPRESA)
        .from(empresa)
        .where(and(eq(empresa.gabineteId, gabineteId), eq(empresa.id, id)));
      return linha;
    },

    async trancarEmpresa(gabineteId, id) {
      const [linha] = await tx
        .select(COLUNAS_DA_EMPRESA)
        .from(empresa)
        .where(and(eq(empresa.gabineteId, gabineteId), eq(empresa.id, id)))
        .for('no key update');
      return linha;
    },

    criarEmpresa: (gabineteId, { nome, nif }) =>
      semRepetir('empresa_gabinete_nif_unico', async (sp) => {
        const [nova] = await sp
          .insert(empresa)
          .values({ gabineteId, nome, nif })
          .returning(COLUNAS_DA_EMPRESA);
        if (nova === undefined) throw new Error('O PostgreSQL não devolveu a empresa criada.');
        return nova;
      }),

    async editarEmpresa(gabineteId, id, dados) {
      const editada = await semRepetir('empresa_gabinete_nif_unico', async (sp) => {
        await sp
          .update(empresa)
          .set(dados)
          .where(and(eq(empresa.gabineteId, gabineteId), eq(empresa.id, id)));
        return true;
      });
      return editada === true;
    },

    async pessoas(gabineteId) {
      const linhas = await tx
        .select(COLUNAS_DA_PESSOA)
        .from(utilizador)
        .where(eq(utilizador.gabineteId, gabineteId))
        .orderBy(asc(utilizador.nome), asc(utilizador.id));
      const empresas = await empresasDe(eq(acesso.gabineteId, gabineteId));
      return linhas.map((p) => ({ ...p, empresas: empresas.get(p.id) ?? [] }));
    },

    async pessoaPorId(gabineteId, id) {
      const [linha] = await tx
        .select(COLUNAS_DA_PESSOA)
        .from(utilizador)
        .where(and(eq(utilizador.gabineteId, gabineteId), eq(utilizador.id, id)))
        .for('no key update');
      if (linha === undefined) return undefined;
      const empresas = await empresasDe(eq(acesso.utilizadorId, id));
      return { ...linha, empresas: empresas.get(id) ?? [] };
    },

    async trancarAdministradoresAtivos(gabineteId) {
      const linhas = await tx
        .select({ id: utilizador.id })
        .from(utilizador)
        .where(
          and(
            eq(utilizador.gabineteId, gabineteId),
            eq(utilizador.papel, 'administrador'),
            eq(utilizador.ativo, true),
          ),
        )
        .orderBy(asc(utilizador.id))
        .for('no key update');
      return linhas.map((l) => l.id);
    },

    criarPessoa: (gabineteId, dados) =>
      semRepetir('utilizador_gabinete_nome_utilizador_unico', async (sp) => {
        const [nova] = await sp
          .insert(utilizador)
          .values({ gabineteId, ...dados, passwordTemporaria: true })
          .returning({ id: utilizador.id });
        if (nova === undefined) throw new Error('O PostgreSQL não devolveu a pessoa criada.');
        return nova.id;
      }),

    async editarPessoa(id, dados) {
      await tx.update(utilizador).set(dados).where(eq(utilizador.id, id));
    },

    async definirPasswordTemporaria(id, hashPassword) {
      await tx
        .update(utilizador)
        .set({ hashPassword, passwordTemporaria: true, falhasSeguidas: 0, ultimaFalha: null })
        .where(eq(utilizador.id, id));
    },

    async fecharSessoesDe(utilizadorId) {
      return (
        await tx
          .delete(sessao)
          .where(eq(sessao.utilizadorId, utilizadorId))
          .returning({ id: sessao.id })
      ).length;
    },

    async darAcesso(dados) {
      const novos = await tx
        .insert(acesso)
        .values(dados)
        .onConflictDoNothing({ target: [acesso.utilizadorId, acesso.empresaId] })
        .returning({ empresaId: acesso.empresaId });
      return novos.length > 0;
    },

    async retirarAcesso(utilizadorId, empresaId) {
      const apagados = await tx
        .delete(acesso)
        .where(and(eq(acesso.utilizadorId, utilizadorId), eq(acesso.empresaId, empresaId)))
        .returning({ empresaId: acesso.empresaId });
      return apagados.length > 0;
    },
  };
}
