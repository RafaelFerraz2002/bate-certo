import { bigint, pgTable, text } from 'drizzle-orm/pg-core';

/** O gabinete de contabilidade. Tabela do gabinete: sem RLS por empresa (ADR-003, secção 2). */
export const gabinete = pgTable('gabinete', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  nome: text('nome').notNull(),
});
