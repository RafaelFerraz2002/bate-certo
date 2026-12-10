import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { ClientConfig } from 'pg';

const PASTA_MIGRACOES = fileURLToPath(new URL('./migracoes', import.meta.url));

/** Aplica as migrações como administrador (o dono das tabelas). */
export async function migrarBase(admin: ClientConfig): Promise<void> {
  const cliente = new pg.Client(admin);
  await cliente.connect();
  try {
    await migrate(drizzle(cliente), { migrationsFolder: PASTA_MIGRACOES });
  } finally {
    await cliente.end();
  }
}
