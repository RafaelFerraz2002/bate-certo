import { sql } from 'drizzle-orm';
import { check, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { bigintSeguro } from './bigint-seguro.ts';
import { empresa } from './empresa.ts';

/**
 * Uma conta bancária de uma empresa: a primeira tabela de negócio, com RLS por empresa (a regra
 * está na migração `rls-e-permissoes`).
 */
export const contaBancaria = pgTable(
  'conta_bancaria',
  {
    empresaId: bigintSeguro('empresa_id')
      .notNull()
      .references(() => empresa.id),
    id: bigintSeguro('id').primaryKey().generatedAlwaysAsIdentity(),
    // Guarda-se normalizado (maiúsculas, sem espaços). A base de dados só confirma a forma, não o
    // dígito de controlo: esse confirma-se no domínio (#77).
    iban: text('iban').notNull(),
    // A subconta da 12 (depósitos à ordem). Opcional: a conta pode chegar primeiro por um extrato,
    // antes de estar ligada à contabilidade (#95). ⚠️ A confirmar com o gabinete.
    contaContabilistica: text('conta_contabilistica'),
  },
  (t) => [
    check('conta_bancaria_iban_forma', sql`${t.iban} ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'`),
    check(
      'conta_bancaria_conta_contabilistica_forma',
      sql`${t.contaContabilistica} ~ '^12[0-9]*$'`,
    ),
    // Alvo das chaves estrangeiras compostas das tabelas filhas (ADR-003, secção 2).
    unique('conta_bancaria_empresa_e_id_unico').on(t.empresaId, t.id),
    // Único por empresa, e não no gabinete: uma recusa não revela que outra empresa tem a conta.
    unique('conta_bancaria_empresa_iban_unico').on(t.empresaId, t.iban),
    unique('conta_bancaria_empresa_conta_contabilistica_unica').on(
      t.empresaId,
      t.contaContabilistica,
    ),
  ],
);

export type ContaBancaria = typeof contaBancaria.$inferSelect;
export type NovaContaBancaria = typeof contaBancaria.$inferInsert;
