import { pgTable, text } from 'drizzle-orm/pg-core';
import { bigintSeguro } from './bigint-seguro.ts';

/** O gabinete de contabilidade. Tabela do gabinete: sem RLS por empresa (ADR-003, secção 2). */
export const gabinete = pgTable('gabinete', {
  id: bigintSeguro('id').primaryKey().generatedAlwaysAsIdentity(),
  nome: text('nome').notNull(),
});
