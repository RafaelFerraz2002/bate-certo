// A única entrada do resto da API na base de dados (desenho do #49, 4.1 e 4.5; ADR-003): cada
// trabalho corre numa transação que já leva a lista das empresas permitidas, e a RLS só deixa ver e
// escrever as linhas dessas empresas. O trabalho do gabinete (login, sessões, registo do gabinete;
// #51) corre numa transação sem empresas, só com as consultas do gabinete. A `Pool` e a ligação nunca
// saem daqui.

import { Logger } from '@nestjs/common';
import { sql, type ExtractTablesWithRelations } from 'drizzle-orm';
import { drizzle, type NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgTransaction } from 'drizzle-orm/pg-core';
import pg from 'pg';
import type { PoolConfig } from 'pg';
import { criarConsultasDoGabinete, type ConsultasDoGabinete } from './consultas-do-gabinete.ts';
import * as esquema from './esquema/index.ts';
import { TIPOS_PG } from './tipos-pg.ts';

type Esquema = typeof esquema;

/** A transação do Drizzle com o esquema, já com o contexto das empresas. */
export type Transacao = PgTransaction<
  NodePgQueryResultHKT,
  Esquema,
  ExtractTablesWithRelations<Esquema>
>;

export interface BaseDeDados {
  /**
   * Corre o `trabalho` numa transação que só vê e escreve as linhas das `empresas`. Faz `commit` se
   * o trabalho acabar bem e `rollback` se lançar um erro (que volta a lançar). Recusa uma ligação
   * que não esteja sujeita à RLS, e o `tx` só vale dentro do `trabalho`: depois, lança um erro.
   */
  comEmpresas<T>(empresas: readonly number[], trabalho: (tx: Transacao) => Promise<T>): Promise<T>;
  /**
   * Corre o `trabalho` numa transação sem empresas, com as consultas às tabelas do gabinete
   * (utilizadores, sessões, registo do gabinete). As tabelas de negócio não dão nenhuma linha (a RLS
   * sem contexto). Faz `commit` ou `rollback` como o `comEmpresas`, e recusa a mesma ligação.
   */
  doGabinete<T>(trabalho: (consultas: ConsultasDoGabinete) => Promise<T>): Promise<T>;
  /** Fecha as ligações da base de dados. */
  fechar(): Promise<void>;
}

/**
 * Confirma a lista e devolve-a como texto de array do PostgreSQL (`{1,2}`). Só aceita inteiros
 * seguros positivos, sem repetidos: o texto vai como parâmetro, mas assim nunca leva outra coisa.
 */
function contextoDasEmpresas(empresas: readonly number[]): string {
  if (empresas.length === 0) {
    throw new RangeError('A lista de empresas está vazia.');
  }
  for (const id of empresas) {
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new RangeError(`Identificador de empresa inválido: ${String(id)}`);
    }
  }
  if (new Set(empresas).size !== empresas.length) {
    throw new RangeError('A lista de empresas tem identificadores repetidos.');
  }
  return `{${empresas.join(',')}}`;
}

// Uma tabela com a regra por empresa, para confirmar em cada transação que a ligação lhe está
// sujeita. Com o administrador (dono das tabelas, BYPASSRLS) ou um superutilizador, a RLS não se
// aplica e todas as empresas ficavam à vista: falha-se em vez de seguir calado.
const TABELA_COM_RLS = 'public.conta_bancaria';

const MENSAGEM_SEM_RLS =
  'A ligação não está sujeita à RLS (superutilizador, BYPASSRLS ou dono das tabelas): a base de ' +
  'dados da aplicação usa-se só com o utilizador bate_certo_app.';

const logger = new Logger('BaseDeDados');

const MENSAGEM_FIM =
  'A transação já acabou: o tx só se usa dentro do trabalho (comEmpresas ou doGabinete; falta um await?).';

/**
 * A ligação vista pelo Drizzle: a mesma, mas que recusa consultas depois de a transação acabar. Um
 * tx guardado (ou uma promessa sem await) corria numa ligação já devolvida ao pool, talvez dentro
 * da transação de outro pedido, com o contexto de outras empresas.
 */
function soDuranteATransacao(cliente: pg.PoolClient, ativa: () => boolean): pg.PoolClient {
  return new Proxy(cliente, {
    get(alvo, propriedade) {
      if (propriedade !== 'query') return Reflect.get(alvo, propriedade, alvo) as unknown;
      const consultar = alvo.query.bind(alvo) as (...argumentos: unknown[]) => unknown;
      return (...argumentos: unknown[]): unknown => {
        if (!ativa()) throw new Error(MENSAGEM_FIM);
        return consultar(...argumentos);
      };
    },
  });
}

/** Cria a base de dados da aplicação; a `ligacao` é a do `bate_certo_app` (sem BYPASSRLS). */
export function criarBaseDeDados(ligacao: PoolConfig): BaseDeDados {
  const pool = new pg.Pool({ ...ligacao, types: TIPOS_PG });
  // Uma ligação parada no pool que o servidor fecha (reinício, timeout): o pg-pool já a deitou fora
  // e avisa aqui. Sem quem ouça, o aviso derrubava o processo. Fica um aviso nos logs, só com o tipo
  // e o sítio do erro (#50), e o pedido seguinte abre uma ligação nova.
  pool.on('error', (erro) => {
    logger.warn(erro);
  });

  /**
   * Corre o trabalho numa transação. Com `contexto`, só vê e escreve as linhas dessas empresas; sem
   * ele, as tabelas de negócio não dão nenhuma linha. Recusa uma ligação que não esteja sujeita à RLS.
   */
  async function emTransacao<T>(
    contexto: string | undefined,
    trabalho: (tx: Transacao) => Promise<T>,
  ): Promise<T> {
    // A ligação é nossa do princípio ao fim (e não do Drizzle): assim sabe-se quando a transação
    // acaba e em que estado a ligação volta ao pool.
    const cliente = await pool.connect();
    let ativa = true;
    // Enquanto a ligação é nossa, o pool não a escuta: um erro dela (o servidor fechou-a, por
    // exemplo) sem ninguém a ouvir derrubava o processo. Fica guardado e a ligação deita-se fora.
    let erroDaLigacao: Error | undefined;
    const aoErro = (erro: Error): void => {
      erroDaLigacao = erro;
    };
    cliente.on('error', aoErro);
    const devolver = (erro?: unknown): void => {
      ativa = false;
      cliente.removeListener('error', aoErro);
      const partida = erroDaLigacao ?? erro;
      if (partida === undefined) cliente.release();
      else cliente.release(partida instanceof Error ? partida : true);
    };
    // O Drizzle sobre uma só ligação: faz o begin, o commit e o rollback nela e não a devolve ao
    // pool. O `tx` continua a ser uma transação do Drizzle (o tx.transaction usa savepoints).
    const db = drizzle({ client: soDuranteATransacao(cliente, () => ativa), schema: esquema });
    let erroDoTrabalho: { erro: unknown } | undefined;
    try {
      const resultado = await db.transaction(async (tx) => {
        // O `true` faz o valor durar só até ao fim da transação (commit ou rollback): a ligação
        // volta ao pool sem contexto.
        const { rows } = await tx.execute<{ rls: boolean }>(
          contexto === undefined
            ? sql`select row_security_active(${TABELA_COM_RLS}) as rls`
            : sql`select set_config('app.empresas', ${contexto}, true),
                           row_security_active(${TABELA_COM_RLS}) as rls`,
        );
        if (rows[0]?.rls !== true) throw new Error(MENSAGEM_SEM_RLS);
        try {
          return await trabalho(tx);
        } catch (erro) {
          erroDoTrabalho = { erro };
          throw erro;
        }
      });
      devolver();
      return resultado;
    } catch (erro) {
      // O Drizzle volta a lançar o erro do trabalho depois de um rollback que correu bem: aí a
      // ligação está limpa e volta ao pool. Qualquer outro erro (begin, contexto, commit ou o
      // próprio rollback) deixa a ligação num estado incerto: o pool deita-a fora.
      const limpa = erroDoTrabalho !== undefined && erro === erroDoTrabalho.erro;
      devolver(limpa ? undefined : erro);
      // Se o rollback falhou, quem chamou recebe o erro do trabalho, e não o do rollback.
      throw erroDoTrabalho === undefined ? erro : erroDoTrabalho.erro;
    }
  }

  return {
    // Antes de pedir uma ligação: uma lista inválida nem chega a abrir a transação (e rejeita a
    // promessa, em vez de lançar antes de a devolver).
    async comEmpresas(empresas, trabalho) {
      return emTransacao(contextoDasEmpresas(empresas), trabalho);
    },
    doGabinete: (trabalho) =>
      emTransacao(undefined, (tx) => trabalho(criarConsultasDoGabinete(tx))),
    fechar: () => pool.end(),
  };
}
