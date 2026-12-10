import { randomBytes } from 'node:crypto';
import net from 'node:net';
import pg from 'pg';
import { describe, expect, inject, it } from 'vitest';
import {
  apagarBase,
  criarBase,
  criarBaseOuDesfazer,
  prepararBase,
  testarLigacao,
} from './preparar-base.ts';

const superutilizador = inject('pgSuperutilizador');

async function consultar<T extends pg.QueryResultRow>(
  texto: string,
  valores: unknown[] = [],
): Promise<T[]> {
  const cliente = new pg.Client(superutilizador);
  await cliente.connect();
  try {
    return (await cliente.query<T>(texto, valores)).rows;
  } finally {
    await cliente.end();
  }
}

describe('prepararBase', () => {
  it('prepararBase é idempotente', async () => {
    await prepararBase(superutilizador);
    await expect(prepararBase(superutilizador)).resolves.toBeUndefined();
  });

  it('prepararBase em paralelo não falha', async () => {
    await expect(
      Promise.all([prepararBase(superutilizador), prepararBase(superutilizador)]),
    ).resolves.toBeDefined();
  });

  it('o utilizador da aplicação não ignora a RLS', async () => {
    const [linha] = await consultar(
      "select rolbypassrls, rolsuper from pg_roles where rolname = 'bate_certo_app'",
    );
    expect(linha).toEqual({ rolbypassrls: false, rolsuper: false });
  });

  it('o administrador ignora a RLS', async () => {
    const [linha] = await consultar(
      "select rolbypassrls from pg_roles where rolname = 'bate_certo_admin'",
    );
    expect(linha).toEqual({ rolbypassrls: true });
  });
});

describe('criarBase e apagarBase', () => {
  it('criarBase recusa um nome perigoso', async () => {
    await expect(criarBase(superutilizador, 'x; drop')).rejects.toBeInstanceOf(RangeError);
  });

  it('criarBase e apagarBase', async () => {
    const nome = `bate_certo_teste_${randomBytes(4).toString('hex')}`;
    await criarBase(superutilizador, nome);
    try {
      const [dono] = await consultar<{ dono: string }>(
        'select r.rolname as dono from pg_database d join pg_roles r on r.oid = d.datdba where d.datname = $1',
        [nome],
      );
      expect(dono?.dono).toBe('bate_certo_admin');
    } finally {
      await apagarBase(superutilizador, nome);
    }
    const depois = await consultar('select 1 from pg_database where datname = $1', [nome]);
    expect(depois).toHaveLength(0);
  });
});

describe('criarBaseOuDesfazer', () => {
  const nomeNovo = () => `bate_certo_teste_${randomBytes(4).toString('hex')}`;
  const existe = async (nome: string) =>
    (await consultar('select 1 from pg_database where datname = $1', [nome])).length === 1;

  it('apaga a base e volta a lançar o erro se o passo seguinte falhar', async () => {
    // Como o arranque dos testes: se as migrações falharem, a base não fica para trás.
    const nome = nomeNovo();
    const falha = new Error('as migrações falharam');
    let existiaNoPasso = false;
    await expect(
      criarBaseOuDesfazer(superutilizador, nome, async () => {
        existiaNoPasso = await existe(nome);
        throw falha;
      }),
    ).rejects.toBe(falha);
    expect(existiaNoPasso).toBe(true);
    expect(await existe(nome)).toBe(false);
  });

  it('deixa a base e devolve o resultado do passo seguinte', async () => {
    const nome = nomeNovo();
    try {
      await expect(
        criarBaseOuDesfazer(superutilizador, nome, () => Promise.resolve(7)),
      ).resolves.toBe(7);
      expect(await existe(nome)).toBe(true);
    } finally {
      await apagarBase(superutilizador, nome);
    }
  });
});

describe('testarLigacao', () => {
  it('aceita uma ligação que existe', async () => {
    await expect(testarLigacao(superutilizador)).resolves.toBeUndefined();
  });

  it('recusa uma ligação sem servidor', async () => {
    // Um destino que o teste controla, num porto livre dado pelo sistema: aceita cada ligação e
    // fecha-a logo, sem PostgreSQL do outro lado. Um porto fixo podia ter um servidor a ouvir.
    // (O `end` fecha com elegância: o `destroy` deixava por ler o pedido do cliente e dava um reset.)
    const abertas = new Set<net.Socket>();
    const servidor = net.createServer((socket) => {
      abertas.add(socket);
      socket.end();
    });
    await new Promise<void>((resolver) => servidor.listen(0, '127.0.0.1', resolver));
    const endereco = servidor.address();
    if (endereco === null || typeof endereco === 'string') throw new Error('Sem porto TCP.');
    try {
      await expect(
        testarLigacao({ ...superutilizador, host: '127.0.0.1', port: endereco.port }),
      ).rejects.toThrow(/Connection terminated/);
    } finally {
      for (const socket of abertas) socket.destroy();
      await new Promise<void>((resolver) => servidor.close(() => resolver()));
    }
  });
});
