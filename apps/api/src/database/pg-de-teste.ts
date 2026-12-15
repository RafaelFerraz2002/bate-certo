// Ajudas dos testes da base de dados com o `pg` direto (os testes da RLS, das tabelas e do
// criar-admin). Ficam aqui porque só o código de apps/api/src/database pode usar o `pg`.

import pg from 'pg';
import type { ClientConfig } from './preparar-base.ts';

/** Códigos de erro do PostgreSQL usados nos testes. */
export const ERROS_PG = Object.freeze({
  semPermissao: '42501',
  violaChaveEstrangeira: '23503',
  violaUnicidade: '23505',
  violaVerificacao: '23514',
});

/** O erro do PostgreSQL, como o `pg` o lança. */
export interface ErroPg {
  code?: string;
  message: string;
  constraint?: string;
}

/** Abre uma ligação, corre o trabalho e fecha-a sempre. */
export async function comCliente<T>(
  ligacao: ClientConfig,
  trabalho: (cliente: pg.Client) => Promise<T>,
): Promise<T> {
  const cliente = new pg.Client(ligacao);
  await cliente.connect();
  try {
    return await trabalho(cliente);
  } finally {
    await cliente.end();
  }
}

/** Corre o trabalho numa transação que acaba sempre em rollback: o teste não deixa rasto. */
export async function semDeixarRasto<T>(
  cliente: pg.Client,
  trabalho: () => Promise<T>,
): Promise<T> {
  await cliente.query('begin');
  try {
    return await trabalho();
  } finally {
    await cliente.query('rollback');
  }
}

/** O erro de uma instrução que tem de falhar; falha o teste se ela passar. */
export async function erroDe(promessa: Promise<unknown>): Promise<ErroPg> {
  try {
    await promessa;
  } catch (erro) {
    return erro as ErroPg;
  }
  throw new Error('Esperava-se um erro do PostgreSQL, mas a instrução passou.');
}

/** Corre a instrução num savepoint e devolve o erro, deixando a transação utilizável. */
export async function erroNoSavepoint(
  cliente: pg.Client,
  texto: string,
  valores: readonly unknown[],
): Promise<ErroPg> {
  await cliente.query('savepoint antes');
  const erro = await erroDe(cliente.query(texto, [...valores]));
  await cliente.query('rollback to savepoint antes');
  return erro;
}
