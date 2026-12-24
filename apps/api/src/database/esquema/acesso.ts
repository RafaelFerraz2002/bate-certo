import { foreignKey, pgTable, primaryKey, timestamp } from 'drizzle-orm/pg-core';
import { bigintSeguro } from './bigint-seguro.ts';
import { empresa } from './empresa.ts';
import { utilizador } from './utilizador.ts';

/**
 * O acesso de uma pessoa a uma empresa (#52; ADR-003, secção 3): quem tem, que empresa, quem deu e
 * quando. Os administradores veem todas as empresas do gabinete, com ou sem acesso; um colaborador
 * vê só as que aqui tem. Retirar o acesso apaga a linha, e o registo do gabinete guarda quem deu e
 * quem retirou. Tabela do gabinete: sem RLS por empresa (ADR-003, secção 2), porque o guard lê-a
 * antes de haver contexto. As chaves estrangeiras levam o gabinete: a base de dados recusa ligar uma
 * pessoa a uma empresa de outro gabinete, ou um acesso dado por alguém de outro gabinete.
 */
export const acesso = pgTable(
  'acesso',
  {
    gabineteId: bigintSeguro('gabinete_id').notNull(),
    utilizadorId: bigintSeguro('utilizador_id').notNull(),
    empresaId: bigintSeguro('empresa_id').notNull(),
    dadoPor: bigintSeguro('dado_por').notNull(),
    dadoEm: timestamp('dado_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'acesso_pk', columns: [t.utilizadorId, t.empresaId] }),
    foreignKey({
      name: 'acesso_utilizador_do_gabinete_fk',
      columns: [t.gabineteId, t.utilizadorId],
      foreignColumns: [utilizador.gabineteId, utilizador.id],
    }),
    foreignKey({
      name: 'acesso_empresa_do_gabinete_fk',
      columns: [t.gabineteId, t.empresaId],
      foreignColumns: [empresa.gabineteId, empresa.id],
    }),
    foreignKey({
      name: 'acesso_dado_por_do_gabinete_fk',
      columns: [t.gabineteId, t.dadoPor],
      foreignColumns: [utilizador.gabineteId, utilizador.id],
    }),
  ],
);

export type Acesso = typeof acesso.$inferSelect;
