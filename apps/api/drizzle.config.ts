import { defineConfig } from 'drizzle-kit';

// O `drizzle-kit migrate` liga como administrador (dono das tabelas).
// O URL vem sempre do ambiente: nunca se versionam ligações nem passwords.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/esquema',
  out: './src/database/migracoes',
  dbCredentials: { url: process.env['BATE_CERTO_PG_ADMIN'] ?? '' },
});
