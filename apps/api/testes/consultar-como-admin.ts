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

type Cliente = Parameters<Parameters<typeof comLigacao>[1]>[0];

/**
 * Espera até haver `quantas` ligações à espera de um trinco que a ligação `cliente` tem, direta ou
 * indiretamente (na fila atrás de outra que espera por ele), para um teste com transações ao mesmo
 * tempo. Usa o `pg_blocking_pids`, que vê as ligações dos outros utilizadores da base de dados (o
 * `pg_stat_activity` esconde-lhes o estado).
 */
export async function esperarPorTrincos(cliente: Cliente, quantas: number): Promise<void> {
  for (let tentativa = 0; tentativa < 300; tentativa++) {
    // Dentro de uma transação, o PostgreSQL guarda a lista das ligações da primeira consulta:
    // limpa-se antes de cada uma, para ver as que abriram depois (sem largar os trincos).
    await cliente.query('select pg_stat_clear_snapshot()');
    const { rows } = await cliente.query<{ n: number }>(
      `with recursive presas(pid) as (
         select pid from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))
         union
         select a.pid from pg_stat_activity a join presas p on p.pid = any(pg_blocking_pids(a.pid))
       )
       select count(*)::int as n from presas`,
    );
    if ((rows[0]?.n ?? 0) >= quantas) return;
    await new Promise((resolver) => setTimeout(resolver, 10));
  }
  throw new Error(`Nunca houve ${quantas} ligações à espera de um trinco.`);
}
