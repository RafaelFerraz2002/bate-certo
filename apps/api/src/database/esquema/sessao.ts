import { sql } from 'drizzle-orm';
import { check, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core';
import { bigintSeguro } from './bigint-seguro.ts';
import { utilizador } from './utilizador.ts';

/**
 * Uma sessão aberta (#166; ADR-004, secção 1). O cookie leva um token ao acaso de 256 bits; aqui
 * guarda-se só o seu hash SHA-256, em hexadecimal: quem ler a base não consegue entrar com ele. Sair
 * apaga a linha, e as sessões sobrevivem a um reinício do serviço (decidido com o dono a
 * 2026-12-12). Tabela do gabinete: sem RLS por empresa.
 */
export const sessao = pgTable(
  'sessao',
  {
    id: bigintSeguro('id').primaryKey().generatedAlwaysAsIdentity(),
    utilizadorId: bigintSeguro('utilizador_id')
      .notNull()
      .references(() => utilizador.id),
    tokenHash: text('token_hash').notNull(),
    criadaEm: timestamp('criada_em', { withTimezone: true }).notNull().defaultNow(),
    ultimaAtividade: timestamp('ultima_atividade', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('sessao_token_hash_forma', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check('sessao_atividade_depois_da_criacao', sql`${t.ultimaAtividade} >= ${t.criadaEm}`),
    unique('sessao_token_hash_unico').on(t.tokenHash),
  ],
);

export type Sessao = typeof sessao.$inferSelect;
export type NovaSessao = typeof sessao.$inferInsert;
