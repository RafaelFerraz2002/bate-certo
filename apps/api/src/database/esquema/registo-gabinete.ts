import { sql } from 'drizzle-orm';
import { check, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { bigintSeguro } from './bigint-seguro.ts';
import { gabinete } from './gabinete.ts';
import { utilizador } from './utilizador.ts';

/**
 * As ações do registo do gabinete que já existem. Cada ticket acrescenta as suas. As do login (#51;
 * ADR-004, secção 3): as entradas, bem-sucedidas e falhadas, as saídas e as mudanças de password (a
 * falhada é a da password atual errada). As da gestão do gabinete (#52; ADR-003, secção 3): dar e
 * retirar acessos, criar e editar empresas e pessoas, mudar o papel, desativar e voltar a ativar, e
 * definir uma password temporária.
 */
export const ACOES_DO_REGISTO_GABINETE = [
  'acesso_dado',
  'acesso_retirado',
  'administrador_criado',
  'empresa_criada',
  'empresa_editada',
  'entrada',
  'entrada_falhada',
  'gabinete_criado',
  'mudanca_de_password',
  'mudanca_de_password_falhada',
  'papel_mudado',
  'password_temporaria_definida',
  'saida',
  'utilizador_criado',
  'utilizador_desativado',
  'utilizador_editado',
  'utilizador_reativado',
] as const;
export type AcaoDoRegistoGabinete = (typeof ACOES_DO_REGISTO_GABINETE)[number];

/**
 * O registo do gabinete (#166; ADR-004, secção 3): quem, quando, que ação, que objeto e, quando
 * houver, o antes e o depois. Sem empresa e sem RLS; só o administrador o vê, na app. Só se
 * acrescenta: o `bate_certo_app` tem `INSERT` e `SELECT`, e nunca `UPDATE` nem `DELETE`. Nunca leva
 * passwords nem hashes.
 */
export const registoGabinete = pgTable(
  'registo_gabinete',
  {
    id: bigintSeguro('id').primaryKey().generatedAlwaysAsIdentity(),
    gabineteId: bigintSeguro('gabinete_id')
      .notNull()
      .references(() => gabinete.id),
    // Quem fez. Vazio quando a ação não vem de uma pessoa na app (o comando criar-admin, no servidor).
    utilizadorId: bigintSeguro('utilizador_id').references(() => utilizador.id),
    quando: timestamp('quando', { withTimezone: true }).notNull().defaultNow(),
    acao: text('acao', { enum: ACOES_DO_REGISTO_GABINETE }).notNull(),
    // O objeto da ação (por exemplo, `utilizador` e o seu id), ou nenhum.
    objetoTipo: text('objeto_tipo'),
    objetoId: bigintSeguro('objeto_id'),
    antes: jsonb('antes').$type<Record<string, unknown>>(),
    depois: jsonb('depois').$type<Record<string, unknown>>(),
  },
  (t) => [
    check('registo_gabinete_acao_forma', sql`${t.acao} ~ '^[a-z][a-z0-9_]*$'`),
    check(
      'registo_gabinete_objeto_completo',
      sql`(${t.objetoTipo} is null) = (${t.objetoId} is null)`,
    ),
  ],
);

export type RegistoGabinete = typeof registoGabinete.$inferSelect;
export type NovoRegistoGabinete = typeof registoGabinete.$inferInsert;
