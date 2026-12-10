import { randomBytes } from 'node:crypto';
import { userInfo } from 'node:os';
import type { TestProject } from 'vitest/node';
import { migrarBase } from '../src/database/migrar.ts';
import {
  apagarBase,
  criarBaseOuDesfazer,
  prepararBase,
  testarLigacao,
  type ClientConfig,
} from '../src/database/preparar-base.ts';

const MENSAGEM_INSTALACAO =
  'Não foi possível ligar ao PostgreSQL como superutilizador. Instala-o e arranca-o com: ' +
  'brew install postgresql@15 && brew services start postgresql@15 ' +
  '(ou define BATE_CERTO_PG_SUPERUTILIZADOR com o URL de um servidor acessível).';

function lerLigacao(url: string, utilizador?: string, senha?: string): ClientConfig {
  const u = new URL(url);
  const porta = u.port === '' ? 5432 : Number(u.port);
  return {
    host: u.hostname === '' ? 'localhost' : u.hostname,
    port: porta,
    user: utilizador ?? (decodeURIComponent(u.username) || userInfo().username),
    ...(senha !== undefined
      ? { password: senha }
      : u.password !== ''
        ? { password: decodeURIComponent(u.password) }
        : {}),
    database: u.pathname.slice(1) || 'postgres',
  };
}

let superutilizador: ClientConfig | undefined;
let nomeBase: string | undefined;

export async function setup(project: TestProject): Promise<void> {
  const env = process.env;
  const su = lerLigacao(
    env['BATE_CERTO_PG_SUPERUTILIZADOR'] ?? 'postgres://localhost:5432/postgres',
  );
  try {
    await testarLigacao(su);
  } catch (causa) {
    throw new Error(MENSAGEM_INSTALACAO, { cause: causa });
  }

  const senhaAdmin = env['BATE_CERTO_PG_SENHA_ADMIN'];
  const senhaApp = env['BATE_CERTO_PG_SENHA_APP'];
  await prepararBase(su, {
    ...(senhaAdmin ? { admin: senhaAdmin } : {}),
    ...(senhaApp ? { app: senhaApp } : {}),
  });

  const nome = `bate_certo_teste_${randomBytes(4).toString('hex')}`;
  const base = { host: su.host, port: su.port, database: nome };
  const pgAdmin: ClientConfig = {
    ...base,
    user: 'bate_certo_admin',
    ...(senhaAdmin ? { password: senhaAdmin } : {}),
  };
  const pgApp: ClientConfig = {
    ...base,
    user: 'bate_certo_app',
    ...(senhaApp ? { password: senhaApp } : {}),
  };

  // Se as migrações falharem, a base é apagada logo aqui (sem depender do teardown).
  await criarBaseOuDesfazer(su, nome, () => migrarBase(pgAdmin));
  superutilizador = su;
  nomeBase = nome;

  project.provide('pgApp', pgApp);
  project.provide('pgAdmin', pgAdmin);
  project.provide('pgSuperutilizador', su);
}

export async function teardown(): Promise<void> {
  if (superutilizador && nomeBase) await apagarBase(superutilizador, nomeBase);
}
