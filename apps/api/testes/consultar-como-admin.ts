// Consultas como administrador da base de dados, para os testes ponta a ponta dos módulos prepararem
// os dados de partida e lerem o que a app escreveu (#51). Os módulos não usam o `pg` (só o código de
// apps/api/src/database o usa); daqui, só pelo preparar-base.ts.

import { comLigacao, type ClientConfig } from '../src/database/preparar-base.ts';

/** Uma ligação como `admin`, para um teste que precisa de uma transação sua (trancar uma linha). */
export { comLigacao as comClienteComoAdmin };

/** Corre uma instrução SQL como `admin` e devolve as linhas. */
export async function consultarComoAdmin<T extends Record<string, unknown>>(
  admin: ClientConfig,
  texto: string,
  valores: readonly unknown[] = [],
): Promise<T[]> {
  return comLigacao(admin, async (cliente) => (await cliente.query<T>(texto, [...valores])).rows);
}
