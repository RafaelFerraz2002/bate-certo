import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { describe, expect, inject, it } from 'vitest';
import { migrarBase } from './migrar.ts';
import { apagarBase, criarBase } from './preparar-base.ts';

const superutilizador = inject('pgSuperutilizador');
const admin = inject('pgAdmin');

describe('migrarBase', () => {
  it('aplica as migrações como administrador numa base nova', async () => {
    const nome = `bate_certo_teste_${randomBytes(4).toString('hex')}`;
    await criarBase(superutilizador, nome);
    try {
      const ligacao = { ...admin, database: nome };
      await migrarBase(ligacao);
      const cliente = new pg.Client(ligacao);
      await cliente.connect();
      try {
        const { rows } = await cliente.query<{ tabela: string | null }>(
          "select to_regclass('drizzle.__drizzle_migrations') as tabela",
        );
        expect(rows[0]?.tabela).toBe('drizzle.__drizzle_migrations');
      } finally {
        await cliente.end();
      }
    } finally {
      await apagarBase(superutilizador, nome);
    }
  });
});
