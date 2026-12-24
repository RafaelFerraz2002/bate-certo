import { sql } from 'drizzle-orm';
import { check, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { bigintSeguro } from './bigint-seguro.ts';
import { gabinete } from './gabinete.ts';

/**
 * Uma empresa cliente do gabinete. Tabela do gabinete: sem RLS por empresa (ADR-003, secção 2);
 * protegem-na a primeira barreira e as permissões: o `bate_certo_app` lê, cria e muda só o nome e o
 * NIF (#52), e nunca a apaga nem a muda de gabinete.
 */
export const empresa = pgTable(
  'empresa',
  {
    id: bigintSeguro('id').primaryKey().generatedAlwaysAsIdentity(),
    gabineteId: bigintSeguro('gabinete_id')
      .notNull()
      .references(() => gabinete.id),
    nome: text('nome').notNull(),
    // A base de dados só confirma a forma (nove algarismos); o dígito de controlo é do domínio.
    nif: text('nif').notNull(),
  },
  (t) => [
    check('empresa_nif_forma', sql`${t.nif} ~ '^[0-9]{9}$'`),
    unique('empresa_gabinete_nif_unico').on(t.gabineteId, t.nif),
    // Alvo da chave estrangeira composta dos acessos (#52): a empresa e o gabinete dela.
    unique('empresa_gabinete_e_id_unico').on(t.gabineteId, t.id),
  ],
);
