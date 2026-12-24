import { PAPEIS } from '@bate-certo/contratos';
import { sql } from 'drizzle-orm';
import { boolean, check, integer, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core';
import { bigintSeguro } from './bigint-seguro.ts';
import { gabinete } from './gabinete.ts';

// Os papéis (ADR-003, secção 3) vêm do contrato (#52): a coluna, a sessão e os utilizadores dizem o
// mesmo.
export { PAPEIS, type Papel } from '@bate-certo/contratos';

/**
 * Uma pessoa do gabinete, com a sua conta (#166; ADR-003, secções 1 e 3; ADR-004, secção 1). Tabela
 * do gabinete: sem RLS por empresa. Desativa-se, nunca se apaga: o histórico fica com o nome
 * (GL-06), e o `bate_certo_app` não tem `DELETE`.
 */
export const utilizador = pgTable(
  'utilizador',
  {
    id: bigintSeguro('id').primaryKey().generatedAlwaysAsIdentity(),
    gabineteId: bigintSeguro('gabinete_id')
      .notNull()
      .references(() => gabinete.id),
    nome: text('nome').notNull(),
    // A forma é a da `validarNomeDeUtilizador` (modules/autenticacao) ⚠️.
    nomeUtilizador: text('nome_utilizador').notNull(),
    // A cadeia PHC do `calcularHash` (#165): nunca a password.
    hashPassword: text('hash_password').notNull(),
    papel: text('papel', { enum: PAPEIS }).notNull(),
    // Obriga a mudar a password ao entrar (#51). Um utilizador novo começa sempre assim.
    passwordTemporaria: boolean('password_temporaria').notNull().default(true),
    ativo: boolean('ativo').notNull().default(true),
    // Para a espera depois de falhas seguidas (#51).
    falhasSeguidas: integer('falhas_seguidas').notNull().default(0),
    ultimaFalha: timestamp('ultima_falha', { withTimezone: true }),
  },
  (t) => [
    check('utilizador_nome_preenchido', sql`btrim(${t.nome}, E' \\t\\n\\r') <> ''`),
    check('utilizador_nome_utilizador_forma', sql`${t.nomeUtilizador} ~ '^[a-z0-9.-]{3,32}$'`),
    check('utilizador_hash_password_forma', sql`${t.hashPassword} like '$argon2id$%'`),
    // O `enum` do `text` só vale no TypeScript: a base de dados confere a mesma lista.
    check(
      'utilizador_papel_valido',
      sql`${t.papel} in (${sql.raw(PAPEIS.map((papel) => `'${papel}'`).join(', '))})`,
    ),
    check('utilizador_falhas_seguidas_nao_negativas', sql`${t.falhasSeguidas} >= 0`),
    // Único no gabinete ⚠️ (decidido com o dono a 2026-12-12).
    unique('utilizador_gabinete_nome_utilizador_unico').on(t.gabineteId, t.nomeUtilizador),
    // Alvo das chaves estrangeiras compostas dos acessos (#52): a pessoa e o gabinete dela.
    unique('utilizador_gabinete_e_id_unico').on(t.gabineteId, t.id),
  ],
);

export type Utilizador = typeof utilizador.$inferSelect;
export type NovoUtilizador = typeof utilizador.$inferInsert;
