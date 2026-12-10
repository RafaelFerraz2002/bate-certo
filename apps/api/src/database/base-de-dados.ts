// A única entrada do resto da API na base de dados (desenho do #49, 4.1 e 4.5; ADR-003): cada
// trabalho corre numa transação que já leva a lista das empresas permitidas, e a RLS só deixa ver e
// escrever as linhas dessas empresas. A `Pool` e a ligação nunca saem daqui.

import { sql, type ExtractTablesWithRelations } from 'drizzle-orm';
import { drizzle, type NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgTransaction } from 'drizzle-orm/pg-core';
import pg from 'pg';
import type { PoolConfig } from 'pg';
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
   * o trabalho acabar bem e `rollback` se lançar um erro (que volta a lançar).
   */
  comEmpresas<T>(empresas: readonly number[], trabalho: (tx: Transacao) => Promise<T>): Promise<T>;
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

/** Cria a base de dados da aplicação; a `ligacao` é a do `bate_certo_app` (sem BYPASSRLS). */
export function criarBaseDeDados(ligacao: PoolConfig): BaseDeDados {
  const pool = new pg.Pool({ ...ligacao, types: TIPOS_PG });
  const db = drizzle({ client: pool, schema: esquema });

  return {
    async comEmpresas(empresas, trabalho) {
      // Antes de pedir uma ligação: uma lista inválida nem chega a abrir a transação.
      const contexto = contextoDasEmpresas(empresas);
      return db.transaction(async (tx) => {
        // O `true` faz o valor durar só até ao fim da transação (commit ou rollback): a ligação
        // volta ao pool sem contexto.
        await tx.execute(sql`select set_config('app.empresas', ${contexto}, true)`);
        return trabalho(tx);
      });
    },
    fechar: () => pool.end(),
  };
}
