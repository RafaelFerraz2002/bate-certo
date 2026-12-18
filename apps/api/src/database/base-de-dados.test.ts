// A entrada única na base de dados (desenho do #49, 4.5 e 4.6): `comEmpresas` abre a transação já
// com o contexto das empresas, como `bate_certo_app`, e o `int8` chega como `number`.

import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { Logger } from '@nestjs/common';
import { eq, is, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { criarBaseDeDados, type BaseDeDados, type Transacao } from './base-de-dados.ts';
import * as esquema from './esquema/index.ts';
import { contaBancaria, empresa, gabinete, type NovaContaBancaria } from './esquema/index.ts';
import { lerInt8, TIPOS_PG } from './tipos-pg.ts';

const app = inject('pgApp');
const admin = inject('pgAdmin');
const superutilizador = inject('pgSuperutilizador');

// Os NIFs e os IBANs vêm sempre do gerador de dados fictícios (nunca escritos à mão).
const [gabineteFicticio] = criarGerador(SEMENTE_DOS_TESTES).gabinetes({ empresasPorGabinete: 4 });
const empresasFicticias = gabineteFicticio?.empresas ?? [];
const ibans = empresasFicticias.flatMap((e) => e.contas.map((c) => c.iban));

function ficticio<T>(valor: T | undefined): T {
  if (valor === undefined)
    throw new Error('O gerador de dados fictícios deu menos do que o teste precisa.');
  return valor;
}

let empresaA: number;
let empresaB: number;
let contaA: number;
let contaB: number;

// As bases abertas pelos testes, fechadas no fim (cada uma tem a sua `Pool`).
const abertas: BaseDeDados[] = [];

function abrir(extra: pg.PoolConfig = {}, ligacao: pg.PoolConfig = app): BaseDeDados {
  const base = criarBaseDeDados({ ...ligacao, ...extra });
  abertas.push(base);
  return base;
}

/**
 * Abre uma base e devolve também a `Pool` que ela cria (apanhada no construtor do `pg`), para ler a
 * ligação por fora do `comEmpresas`. Só nos testes: a `Pool` nunca sai do `base-de-dados.ts`.
 */
function abrirComPool(
  extra: pg.PoolConfig = {},
  ligacao: pg.PoolConfig = app,
): { base: BaseDeDados; pool: pg.Pool } {
  const PoolReal = pg.Pool;
  const criadas: pg.Pool[] = [];
  const espiao = vi.spyOn(pg, 'Pool').mockImplementation(function (config?: pg.PoolConfig) {
    const pool = new PoolReal(config);
    criadas.push(pool);
    return pool;
  });
  try {
    const base = abrir(extra, ligacao);
    return { base, pool: ficticio(criadas[0]) };
  } finally {
    espiao.mockRestore();
  }
}

/** O processo e o contexto da ligação livre da `Pool`, lidos fora de qualquer transação. */
async function contextoDaLigacao(pool: pg.Pool): Promise<{ pid: number; contexto: string | null }> {
  const { rows } = await pool.query<{ pid: number; contexto: string | null }>(
    "select pg_backend_pid() as pid, current_setting('app.empresas', true) as contexto",
  );
  return ficticio(rows[0]);
}

/**
 * A mensagem do erro com que a consulta foi recusada. O Drizzle embrulha o erro da ligação
 * (DrizzleQueryError) e guarda-o na `cause`. Se a consulta passar, devolve o que ela leu.
 */
async function causaDaRecusa(consulta: PromiseLike<unknown>): Promise<string> {
  try {
    return `passou: ${JSON.stringify(await consulta)}`;
  } catch (erro) {
    return erro instanceof Error && erro.cause instanceof Error ? erro.cause.message : String(erro);
  }
}

beforeAll(async () => {
  const [fictA, fictB] = [ficticio(empresasFicticias[0]), ficticio(empresasFicticias[1])];
  const cliente = new pg.Client(admin);
  await cliente.connect();
  try {
    const db = drizzle(cliente);
    const [g] = await db
      .insert(gabinete)
      .values({ nome: ficticio(gabineteFicticio).nome })
      .returning();
    const gabineteId = ficticio(g).id;
    const [a, b] = await db
      .insert(empresa)
      .values([
        { gabineteId, nome: fictA.nome, nif: fictA.nif },
        { gabineteId, nome: fictB.nome, nif: fictB.nif },
      ])
      .returning();
    empresaA = ficticio(a).id;
    empresaB = ficticio(b).id;
    const contas: NovaContaBancaria[] = [
      { empresaId: empresaA, iban: ficticio(ibans[0]), contaContabilistica: '1201' },
      { empresaId: empresaB, iban: ficticio(ibans[1]), contaContabilistica: '1201' },
    ];
    const [ca, cb] = await db.insert(contaBancaria).values(contas).returning();
    contaA = ficticio(ca).id;
    contaB = ficticio(cb).id;
  } finally {
    await cliente.end();
  }
});

afterAll(async () => {
  await Promise.all(abertas.map((b) => b.fechar()));
});

/** As contas que a transação vê e o processo do PostgreSQL que a serve (a ligação). */
async function verContas(
  tx: Transacao,
): Promise<{ contas: number[]; empresas: Set<number>; pid: number }> {
  const linhas = await tx.select().from(contaBancaria);
  const processo = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
  return {
    contas: linhas.map((l) => l.id),
    empresas: new Set(linhas.map((l) => l.empresaId)),
    pid: ficticio(processo.rows[0]).pid,
  };
}

describe('comEmpresas', () => {
  it('R3: comEmpresas([A]) só vê as contas de A', async () => {
    const { contas, empresas } = await abrir().comEmpresas([empresaA], verContas);
    expect(contas).toContain(contaA);
    expect(contas).not.toContain(contaB);
    expect(empresas).toEqual(new Set([empresaA]));
  });

  it('R3: comEmpresas([A, B]) vê as duas', async () => {
    const { contas, empresas } = await abrir().comEmpresas([empresaA, empresaB], verContas);
    expect(contas).toEqual(expect.arrayContaining([contaA, contaB]));
    expect(empresas).toEqual(new Set([empresaA, empresaB]));
  });

  it('R3: o contexto não passa para a transação seguinte', async () => {
    // Com uma só ligação no pool, a segunda transação usa a mesma ligação que a primeira.
    const base = abrir({ max: 1 });
    const comA = await base.comEmpresas([empresaA], verContas);
    const comB = await base.comEmpresas([empresaB], verContas);

    expect(comB.pid).toBe(comA.pid);
    expect(comA.empresas).toEqual(new Set([empresaA]));
    expect(comB.contas).toContain(contaB);
    expect(comB.empresas).toEqual(new Set([empresaB]));
  });

  it('R3: a ligação volta ao pool sem contexto, depois de commit e depois de erro', async () => {
    // Com uma só ligação no pool, a consulta por fora usa a mesma ligação (pid igual) que a
    // transação. Se o set_config fosse de sessão (`false`), o contexto de A ficava nela.
    const { base, pool } = abrirComPool({ max: 1 });
    const vazio = [null, ''];

    const pidCommit = await base.comEmpresas([empresaA], async (tx) => (await verContas(tx)).pid);
    const depoisDoCommit = await contextoDaLigacao(pool);
    expect(depoisDoCommit.pid).toBe(pidCommit);
    expect(vazio).toContain(depoisDoCommit.contexto);

    let pidErro: number | undefined;
    await expect(
      base.comEmpresas([empresaA], async (tx) => {
        pidErro = (await verContas(tx)).pid;
        throw new Error('falha a meio do trabalho');
      }),
    ).rejects.toThrow('falha a meio do trabalho');
    const depoisDoErro = await contextoDaLigacao(pool);
    expect(depoisDoErro.pid).toBe(pidErro);
    expect(vazio).toContain(depoisDoErro.contexto);
  });

  it('R3: um erro no trabalho desfaz a transação e não deixa contexto', async () => {
    const base = abrir({ max: 1 });
    const iban = ficticio(ibans[2]);
    const falha = new Error('falha a meio do trabalho');
    let pidDoErro: number | undefined;

    await expect(
      base.comEmpresas([empresaA], async (tx) => {
        await tx.insert(contaBancaria).values({ empresaId: empresaA, iban });
        // A conta nova vê-se dentro da transação: o desaparecimento a seguir vem do rollback.
        const dentro = await tx.select().from(contaBancaria).where(eq(contaBancaria.iban, iban));
        expect(dentro).toHaveLength(1);
        pidDoErro = (await verContas(tx)).pid;
        throw falha;
      }),
    ).rejects.toBe(falha);

    const cliente = new pg.Client(admin);
    await cliente.connect();
    try {
      const { rowCount } = await cliente.query('select 1 from conta_bancaria where iban = $1', [
        iban,
      ]);
      expect(rowCount).toBe(0);
    } finally {
      await cliente.end();
    }

    const comB = await base.comEmpresas([empresaB], verContas);
    expect(comB.pid).toBe(pidDoErro);
    expect(comB.contas).toContain(contaB);
    expect(comB.empresas).toEqual(new Set([empresaB]));
  });

  it('R3: recusa uma ligação que não está sujeita à RLS (o administrador), sem correr o trabalho', async () => {
    // O administrador é dono das tabelas e tem BYPASSRLS: com ele, a regra por empresa não se
    // aplica e todas as empresas ficavam à vista. O URL errado tem de falhar, e não passar calado.
    const { base, pool } = abrirComPool({ max: 1 }, admin);
    const trabalho = vi.fn(() => Promise.resolve('não devia correr'));

    await expect(base.comEmpresas([empresaA], trabalho)).rejects.toThrow(/não está sujeita à RLS/);
    expect(trabalho).not.toHaveBeenCalled();
    // A transação foi desfeita: a ligação seguinte não está dentro dela nem leva o contexto.
    const depois = await contextoDaLigacao(pool);
    expect([null, '']).toContain(depois.contexto);
  });

  it('R3: um tx guardado e usado depois de a transação acabar é recusado e não mexe nos dados', async () => {
    // Com uma só ligação no pool, a transação seguinte usa a mesma ligação: sem proteção, o tx
    // guardado de A corria nela, já com o contexto de B (uma fuga entre empresas).
    const base = abrir({ max: 1 });
    const iban = ficticio(ibans[5]);
    let guardado: Transacao | undefined;
    const pidA = await base.comEmpresas([empresaA], async (tx) => {
      guardado = tx;
      return (await verContas(tx)).pid;
    });
    const tx = ficticio(guardado);
    const FIM = /transação já acabou/;

    expect(await causaDaRecusa(tx.select().from(contaBancaria))).toMatch(FIM);
    expect(
      await causaDaRecusa(tx.insert(contaBancaria).values({ empresaId: empresaA, iban })),
    ).toMatch(FIM);

    const dentroDeB = await base.comEmpresas([empresaB], async (txB) => {
      const doAntigo = await causaDaRecusa(tx.select().from(contaBancaria));
      return { doAntigo, pid: (await verContas(txB)).pid };
    });
    expect(dentroDeB.pid).toBe(pidA);
    expect(dentroDeB.doAntigo).toMatch(FIM);

    const cliente = new pg.Client(admin);
    await cliente.connect();
    try {
      const { rowCount } = await cliente.query('select 1 from conta_bancaria where iban = $1', [
        iban,
      ]);
      expect(rowCount).toBe(0);
    } finally {
      await cliente.end();
    }
  });

  it('uma ligação partida a meio é deitada fora, e o erro do trabalho é o que chega', async () => {
    // A ligação morre dentro do trabalho: o rollback falha também. A ligação não pode voltar ao
    // pool (a seguinte é outra) e quem chamou recebe o erro do trabalho, não o do rollback.
    const base = abrir({ max: 1 });
    const falha = new Error('a ligação caiu a meio do trabalho');
    let pidMorto: number | undefined;

    await expect(
      base.comEmpresas([empresaA], async (tx) => {
        pidMorto = (await verContas(tx)).pid;
        await tx.execute(sql`select pg_terminate_backend(pg_backend_pid())`).catch(() => undefined);
        throw falha;
      }),
    ).rejects.toBe(falha);

    const seguinte = await base.comEmpresas([empresaB], verContas);
    expect(seguinte.pid).not.toBe(pidMorto);
    expect(seguinte.empresas).toEqual(new Set([empresaB]));
  });

  it('uma ligação parada no pool que o servidor fecha não derruba o processo', async () => {
    // Depois de o comEmpresas a devolver ao pool, o servidor fecha a ligação (reinício, timeout,
    // administrador). O pg-pool deita-a fora e emite `error` na Pool: sem quem o ouça, o processo
    // morria com um erro não tratado (que o Vitest mostra como "Unhandled Errors"). Fica um aviso
    // nos logs, só com o erro (o LoggerDoNest escreve dele só o tipo e o sítio).
    const aviso = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { base, pool } = abrirComPool({ max: 1 });
    const pidAntes = await base.comEmpresas([empresaA], async (tx) => (await verContas(tx)).pid);
    expect(pool.idleCount).toBe(1);

    const cliente = new pg.Client(superutilizador);
    await cliente.connect();
    try {
      await cliente.query('select pg_terminate_backend($1)', [pidAntes]);
    } finally {
      await cliente.end();
    }
    // Espera que o pool dê pela ligação fechada e a tire (até 5 s).
    await vi.waitFor(() => {
      expect(pool.totalCount).toBe(0);
    }, 5_000);

    expect(aviso).toHaveBeenCalledWith(expect.any(Error));
    aviso.mockRestore();

    const depois = await base.comEmpresas([empresaB], verContas);
    expect(depois.pid).not.toBe(pidAntes);
    expect(depois.empresas).toEqual(new Set([empresaB]));
  });

  it('o trabalho que corre sem erro fica gravado e devolve o resultado', async () => {
    const base = abrir();
    const iban = ficticio(ibans[3]);
    const novaId = await base.comEmpresas([empresaB], async (tx) => {
      const [nova] = await tx
        .insert(contaBancaria)
        .values({ empresaId: empresaB, iban })
        .returning();
      return ficticio(nova).id;
    });
    const depois = await base.comEmpresas([empresaB], (tx) =>
      tx.select().from(contaBancaria).where(eq(contaBancaria.id, novaId)),
    );
    expect(depois.map((c) => c.iban)).toEqual([iban]);
  });

  describe('listas de empresas recusadas antes de pedir uma ligação', () => {
    // Uma base sem servidor do outro lado: se pedisse uma ligação, o erro seria de ligação e não
    // um RangeError.
    const semServidor = (): BaseDeDados =>
      abrir({ host: 'localhost', port: 1, connectionTimeoutMillis: 2_000 });

    async function recusada(empresas: readonly number[]): Promise<void> {
      const trabalho = vi.fn(() => Promise.resolve('não devia correr'));
      await expect(semServidor().comEmpresas(empresas, trabalho)).rejects.toBeInstanceOf(
        RangeError,
      );
      expect(trabalho).not.toHaveBeenCalled();
    }

    it('a base sem servidor falha mesmo com um erro de ligação (o controlo dos testes abaixo)', async () => {
      const erro = await semServidor()
        .comEmpresas([1], () => Promise.resolve('não devia correr'))
        .catch((e: unknown) => e);
      expect(erro).toBeInstanceOf(Error);
      expect(erro).not.toBeInstanceOf(RangeError);
    });

    it('recusa a lista vazia', async () => {
      await recusada([]);
    });

    it('recusa a lista com repetidos', async () => {
      await recusada([1, 2, 1]);
    });

    it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN, Number.POSITIVE_INFINITY])(
      'recusa %s',
      async (valor) => {
        await recusada([1, valor]);
      },
    );

    it('recusa um valor que não é um número', async () => {
      await recusada([1, '2' as unknown as number]);
    });
  });
});

describe('bigint como number', () => {
  it('os identificadores chegam como number', async () => {
    const [conta] = await abrir().comEmpresas([empresaA], (tx) =>
      tx.select().from(contaBancaria).where(eq(contaBancaria.id, contaA)),
    );
    expect(typeof conta?.id).toBe('number');
    expect(typeof conta?.empresaId).toBe('number');
    expect(conta?.id).toBe(contaA);
  });

  it('uma conta com um id fora do limite seguro dá RangeError ao ler', async () => {
    const idGrande = '9007199254740993';
    const cliente = new pg.Client(admin);
    await cliente.connect();
    try {
      // Com commit, para o `bate_certo_app` a ver noutra ligação; apaga-se no fim.
      await cliente.query(
        `insert into conta_bancaria (id, empresa_id, iban)
           overriding system value values ($1::int8, $2, $3)`,
        [idGrande, empresaA, ficticio(ibans[4])],
      );
      await expect(
        abrir().comEmpresas([empresaA], (tx) =>
          tx.select().from(contaBancaria).where(eq(contaBancaria.empresaId, empresaA)),
        ),
      ).rejects.toBeInstanceOf(RangeError);
    } finally {
      await cliente.query('delete from conta_bancaria where id = $1::int8', [idGrande]);
      await cliente.end();
    }
  });

  // Todas as colunas `bigint` do esquema, as de hoje e as que vierem: nenhuma converte em silêncio.
  const colunasBigint = Object.values(esquema)
    .filter((tabela) => is(tabela, PgTable))
    .flatMap((tabela) =>
      Object.values(getTableConfig(tabela).columns)
        .filter((coluna) => coluna.getSQLType() === 'bigint')
        .map((coluna) => [`${getTableConfig(tabela).name}.${coluna.name}`, coluna] as const),
    );

  it('o esquema tem colunas bigint para verificar', () => {
    expect(colunasBigint.map(([nome]) => nome)).toEqual(
      expect.arrayContaining(['conta_bancaria.id', 'conta_bancaria.empresa_id', 'empresa.id']),
    );
    // A identidade continua a ser do PostgreSQL (generated always), como na migração.
    expect(contaBancaria.id.generatedIdentity?.type).toBe('always');
  });

  it.each(colunasBigint)('%s recusa escrever e ler fora dos inteiros seguros', (_nome, coluna) => {
    expect(coluna.mapToDriverValue(7)).toBe(7);
    expect(() => coluna.mapToDriverValue(1.5)).toThrow(RangeError);
    expect(() => coluna.mapToDriverValue(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
    expect(coluna.mapFromDriverValue('7')).toBe(7);
    expect(coluna.mapFromDriverValue(7)).toBe(7);
    expect(() => coluna.mapFromDriverValue('9007199254740993')).toThrow(RangeError);
  });

  it('lerInt8 recusa um valor fora do limite seguro', () => {
    expect(lerInt8('5')).toBe(5);
    expect(lerInt8('-5')).toBe(-5);
    expect(lerInt8(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
    expect(lerInt8(String(Number.MIN_SAFE_INTEGER))).toBe(Number.MIN_SAFE_INTEGER);
    expect(() => lerInt8('9007199254740993')).toThrow(RangeError);
    expect(() => lerInt8('-9007199254740993')).toThrow(RangeError);
  });

  it('a Pool lê o int8 com lerInt8', async () => {
    const pool = new pg.Pool({ ...app, max: 1, types: TIPOS_PG });
    try {
      const { rows } = await pool.query<{ n: number }>('select 5::int8 as n');
      expect(rows[0]?.n).toBe(5);
      await expect(pool.query('select 9007199254740993::int8 as n')).rejects.toBeInstanceOf(
        RangeError,
      );
    } finally {
      await pool.end();
    }
  });
});
