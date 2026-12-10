// A barreira da base de dados (ADR-003, secção 5; desenho do #49, 4.4 e 4.7): a RLS e as permissões
// provadas no PostgreSQL real, a ligar como `bate_certo_app` com o `pg` direto e o contexto
// definido à mão, sem a função com contexto (Tarefa 3).

import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { drizzle } from 'drizzle-orm/node-postgres';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { beforeAll, describe, expect, inject, it } from 'vitest';
import { contaBancaria, empresa, gabinete, type NovaContaBancaria } from './esquema/index.ts';
import type { ClientConfig } from './preparar-base.ts';

const app = inject('pgApp');
const admin = inject('pgAdmin');

// As tabelas do gabinete, sem RLS por empresa (ADR-003, secção 2). Qualquer outra tabela do
// esquema `public` é de negócio e tem de ter RLS ligada e a regra por empresa.
const EXCECOES_RLS = ['empresa', 'gabinete'];

// A regra por empresa (desenho do #49, 4.4) como o PostgreSQL a guarda em `pg_policies` (`qual` e
// `with_check`), já normalizada por ele. Tem de ser esta, igual, em USING e em WITH CHECK.
const REGRA_POR_EMPRESA =
  "(empresa_id = ANY ((NULLIF(current_setting('app.empresas'::text, true), ''::text))::bigint[]))";

// Vistas, vistas materializadas e tabelas particionadas no `public` (relkind 'v', 'm', 'p') ficam
// fora da verificação da RLS por tabela: uma vista do `bate_certo_admin` (que tem BYPASSRLS) dada ao
// `bate_certo_app` mostrava as linhas de todas as empresas, e uma vista materializada não tem RLS.
// Por isso nenhuma é aceite sem ser revista e posta aqui, com o motivo. Hoje, nenhuma.
const RELACOES_PERMITIDAS: readonly string[] = [];

// Códigos de erro do PostgreSQL.
const SEM_PERMISSAO = '42501';
const VIOLA_CHAVE_ESTRANGEIRA = '23503';
const VIOLA_UNICIDADE = '23505';
const VIOLA_VERIFICACAO = '23514';

// Os NIFs e os IBANs vêm sempre do gerador de dados fictícios (nunca escritos à mão).
const [gabineteFicticio] = criarGerador(SEMENTE_DOS_TESTES).gabinetes({ empresasPorGabinete: 4 });
const empresasFicticias = gabineteFicticio?.empresas ?? [];
const ibans = empresasFicticias.flatMap((e) => e.contas.map((c) => c.iban));

function ficticio<T>(valor: T | undefined): T {
  if (valor === undefined)
    throw new Error('O gerador de dados fictícios deu menos do que o teste precisa.');
  return valor;
}

const ibanA = ficticio(ibans[0]);
const ibanB = ficticio(ibans[1]);
const ibansLivres = ibans.slice(2);

interface ErroPg {
  code?: string;
  message: string;
  constraint?: string;
}

async function comCliente<T>(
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

/** Abre uma transação com o contexto das empresas dado, como na Tarefa 3, e faz sempre rollback. */
async function comContexto<T>(
  cliente: pg.Client,
  empresas: readonly number[],
  trabalho: () => Promise<T>,
): Promise<T> {
  await cliente.query('begin');
  try {
    await cliente.query("select set_config('app.empresas', $1, true)", [`{${empresas.join(',')}}`]);
    return await trabalho();
  } finally {
    await cliente.query('rollback');
  }
}

async function erroDe(promessa: Promise<unknown>): Promise<ErroPg> {
  try {
    await promessa;
  } catch (erro) {
    return erro as ErroPg;
  }
  throw new Error('Esperava-se um erro do PostgreSQL, mas a instrução passou.');
}

/** Corre a instrução num savepoint e devolve o erro, deixando a transação utilizável. */
async function erroNoSavepoint(
  cliente: pg.Client,
  texto: string,
  valores: readonly unknown[],
): Promise<ErroPg> {
  await cliente.query('savepoint antes');
  const erro = await erroDe(cliente.query(texto, [...valores]));
  await cliente.query('rollback to savepoint antes');
  return erro;
}

let empresaA: number;
let empresaB: number;
let contaA: number;
let contaB: number;

beforeAll(async () => {
  const [fictA, fictB] = [ficticio(empresasFicticias[0]), ficticio(empresasFicticias[1])];
  await comCliente(admin, async (cliente) => {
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
      { empresaId: empresaA, iban: ibanA, contaContabilistica: '1201' },
      { empresaId: empresaB, iban: ibanB, contaContabilistica: '1201' },
    ];
    const [ca, cb] = await db.insert(contaBancaria).values(contas).returning();
    contaA = ficticio(ca).id;
    contaB = ficticio(cb).id;
  });
});

describe('RLS na conta_bancaria', () => {
  it('R3: com o contexto de A, só se veem as contas de A', async () => {
    const linhas = await comCliente(app, (cliente) =>
      comContexto(cliente, [empresaA], async () => {
        const { rows } = await cliente.query<{ id: string; empresa_id: string }>(
          'select id, empresa_id from conta_bancaria',
        );
        return rows;
      }),
    );
    expect(linhas.map((l) => Number(l.id))).toContain(contaA);
    expect(linhas.map((l) => Number(l.id))).not.toContain(contaB);
    expect(new Set(linhas.map((l) => Number(l.empresa_id)))).toEqual(new Set([empresaA]));
  });

  it('R3: com o contexto de A, não se altera nem se apaga uma conta de B', async () => {
    const consultarB = (cliente: pg.Client) =>
      cliente.query('select * from conta_bancaria where id = $1', [contaB]);
    const antes = await comCliente(admin, consultarB);

    const [alteradas, apagadas] = await comCliente(app, async (cliente) => {
      await cliente.query('begin');
      try {
        await cliente.query("select set_config('app.empresas', $1, true)", [`{${empresaA}}`]);
        const alteracao = await cliente.query(
          "update conta_bancaria set conta_contabilistica = '1299' where id = $1",
          [contaB],
        );
        const remocao = await cliente.query('delete from conta_bancaria where id = $1', [contaB]);
        await cliente.query('commit');
        return [alteracao.rowCount, remocao.rowCount];
      } catch (erro) {
        await cliente.query('rollback');
        throw erro;
      }
    });

    expect(alteradas).toBe(0);
    expect(apagadas).toBe(0);
    const depois = await comCliente(admin, consultarB);
    expect(depois.rows).toEqual(antes.rows);
    expect(depois.rows).toHaveLength(1);
  });

  it('R3: com o contexto de A, uma conta nova da empresa B é recusada', async () => {
    const erro = await comCliente(app, (cliente) =>
      comContexto(cliente, [empresaA], () =>
        erroDe(
          cliente.query('insert into conta_bancaria (empresa_id, iban) values ($1, $2)', [
            empresaB,
            ficticio(ibansLivres[0]),
          ]),
        ),
      ),
    );
    expect(erro.code).toBe(SEM_PERMISSAO);
    expect(erro.message).toMatch(/new row violates row-level security policy/);
  });

  it('R3: não se muda uma conta para outra empresa', async () => {
    const erro = await comCliente(app, (cliente) =>
      comContexto(cliente, [empresaA], () =>
        erroDe(
          cliente.query('update conta_bancaria set empresa_id = $1 where id = $2', [
            empresaB,
            contaA,
          ]),
        ),
      ),
    );
    expect(erro.code).toBe(SEM_PERMISSAO);
    expect(erro.message).toMatch(/new row violates row-level security policy/);
  });

  it('R3: com o contexto de A, escreve-se nas contas de A', async () => {
    // A outra face das recusas: uma regra mais apertada do que a certa (WITH CHECK (false), por
    // exemplo) também recusava tudo; aqui prova-se que o bate_certo_app escreve na sua empresa.
    const { novaId, alteradas, apagadas } = await comCliente(app, (cliente) =>
      comContexto(cliente, [empresaA], async () => {
        const nova = await cliente.query<{ id: string }>(
          'insert into conta_bancaria (empresa_id, iban) values ($1, $2) returning id',
          [empresaA, ficticio(ibansLivres[0])],
        );
        const alteracao = await cliente.query(
          "update conta_bancaria set conta_contabilistica = '1298' where id = $1",
          [contaA],
        );
        const remocao = await cliente.query('delete from conta_bancaria where id = $1', [
          ficticio(nova.rows[0]).id,
        ]);
        return {
          novaId: Number(ficticio(nova.rows[0]).id),
          alteradas: alteracao.rowCount,
          apagadas: remocao.rowCount,
        };
      }),
    );
    expect(Number.isSafeInteger(novaId) && novaId > 0).toBe(true);
    expect(alteradas).toBe(1);
    expect(apagadas).toBe(1);
  });

  it('R3: sem contexto, numa ligação nova, zero contas', async () => {
    const { rows } = await comCliente(app, (cliente) =>
      cliente.query<{ n: string }>('select count(*) as n from conta_bancaria'),
    );
    expect(rows[0]?.n).toBe('0');
  });

  it('R3: sem contexto, numa ligação reaproveitada depois de outra transação com contexto, zero contas', async () => {
    await comCliente(app, async (cliente) => {
      await cliente.query('begin');
      await cliente.query("select set_config('app.empresas', $1, true)", [`{${empresaA}}`]);
      const comA = await cliente.query('select id from conta_bancaria');
      await cliente.query('commit');
      // Confirma que a transação anterior via alguma coisa: o zero a seguir vem da falta de contexto.
      expect(comA.rowCount).toBeGreaterThan(0);

      const { rows } = await cliente.query<{ n: string; contexto: string | null }>(
        "select count(*) as n, current_setting('app.empresas', true) as contexto from conta_bancaria",
      );
      // Numa ligação reaproveitada, a variável fica definida como '' (e não NULL): o NULLIF trata-a.
      expect(rows[0]?.contexto).toBe('');
      expect(rows[0]?.n).toBe('0');
    });
  });

  it('R3: nenhuma tabela do esquema public está sem RLS, salvo as exceções', async () => {
    const { tabelas, regras, outras } = await comCliente(admin, async (cliente) => {
      const relacoes = await cliente.query<{ nome: string; tipo: string; rls: boolean }>(
        `select c.relname as nome, c.relkind::text as tipo, c.relrowsecurity as rls
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')
          order by c.relname`,
      );
      const politicas = await cliente.query<{
        tabela: string;
        nome: string;
        permissiva: string;
        roles: string[];
        cmd: string;
        qual: string | null;
        with_check: string | null;
      }>(
        `select tablename as tabela, policyname as nome, permissive as permissiva,
                roles::text[] as roles, cmd, qual, with_check
           from pg_policies
          where schemaname = 'public'`,
      );
      return {
        tabelas: relacoes.rows.filter((r) => r.tipo === 'r'),
        outras: relacoes.rows.filter((r) => r.tipo !== 'r'),
        regras: politicas.rows,
      };
    });
    // Garante que o teste olha mesmo para as tabelas (e não passa por não encontrar nenhuma).
    expect(tabelas.map((t) => t.nome)).toEqual(expect.arrayContaining(['conta_bancaria']));

    const problemas: string[] = [];
    for (const { nome, rls } of tabelas.filter((t) => !EXCECOES_RLS.includes(t.nome))) {
      const daTabela = regras.filter((r) => r.tabela === nome);
      const canonica = (r: (typeof regras)[number]) =>
        r.cmd === 'ALL' && r.qual === REGRA_POR_EMPRESA && r.with_check === REGRA_POR_EMPRESA;
      if (!rls) problemas.push(`${nome}: RLS desligada`);
      if (!daTabela.some((r) => r.roles.includes('bate_certo_app') && canonica(r))) {
        problemas.push(
          `${nome}: sem uma regra FOR ALL para o bate_certo_app com a regra por empresa em USING e WITH CHECK (${daTabela.length} regras)`,
        );
      }
      // As regras permissivas somam-se (OR): uma a mais, que chegue ao bate_certo_app, abria a porta.
      for (const r of daTabela) {
        const chegaAApp = r.roles.includes('bate_certo_app') || r.roles.includes('public');
        if (r.permissiva === 'PERMISSIVE' && chegaAApp && !canonica(r)) {
          problemas.push(`${nome}: a regra permissiva ${r.nome} não é a regra por empresa`);
        }
      }
    }
    for (const { nome, tipo } of outras.filter((o) => !RELACOES_PERMITIDAS.includes(o.nome))) {
      problemas.push(
        `${nome}: relação do tipo '${tipo}' (vista, vista materializada ou tabela particionada) fora da lista de relações permitidas`,
      );
    }
    expect(problemas, `Separação por empresa em falta: ${problemas.join('; ')}`).toEqual([]);
  });

  it('R3: a chave composta recusa ligar uma conta de A a uma linha de B', async () => {
    await comCliente(admin, async (cliente) => {
      await cliente.query('begin');
      try {
        await cliente.query(
          `create table filha_teste (
             empresa_id bigint not null,
             conta_id bigint not null,
             foreign key (empresa_id, conta_id) references conta_bancaria (empresa_id, id)
           )`,
        );
        // A mesma empresa passa: a recusa a seguir vem da empresa errada, não da tabela.
        await cliente.query('insert into filha_teste (empresa_id, conta_id) values ($1, $2)', [
          empresaA,
          contaA,
        ]);
        const erro = await erroDe(
          cliente.query('insert into filha_teste (empresa_id, conta_id) values ($1, $2)', [
            empresaB,
            contaA,
          ]),
        );
        expect(erro.code).toBe(VIOLA_CHAVE_ESTRANGEIRA);
      } finally {
        await cliente.query('rollback');
      }
    });
  });
});

describe('verificações da conta_bancaria', () => {
  const inserirConta =
    'insert into conta_bancaria (empresa_id, iban, conta_contabilistica) values ($1, $2, $3)';

  it('a forma do IBAN é verificada', async () => {
    const iban = ficticio(ibansLivres[0]);
    const comEspacos = iban.replace(/(.{4})/g, '$1 ').trim();
    const comMinusculas = iban.toLowerCase();
    const curto = iban.slice(0, 10);

    await comCliente(admin, async (cliente) => {
      await cliente.query('begin');
      try {
        for (const invalido of [comEspacos, comMinusculas, curto]) {
          const erro = await erroNoSavepoint(cliente, inserirConta, [empresaA, invalido, null]);
          expect(erro.code, `IBAN «${invalido}»`).toBe(VIOLA_VERIFICACAO);
          expect(erro.constraint).toBe('conta_bancaria_iban_forma');
        }
        const { rowCount } = await cliente.query(inserirConta, [empresaA, iban, null]);
        expect(rowCount).toBe(1);
      } finally {
        await cliente.query('rollback');
      }
    });
  });

  it('a subconta da 12 é opcional e única na empresa', async () => {
    const [i1, i2, i3, i4, i5] = ibansLivres.map((i) => ficticio(i));
    await comCliente(admin, async (cliente) => {
      await cliente.query('begin');
      try {
        // Duas contas sem subconta na mesma empresa.
        await cliente.query(inserirConta, [empresaA, i1, null]);
        await cliente.query(inserirConta, [empresaA, i2, null]);

        // A mesma subconta duas vezes na mesma empresa (com IBANs diferentes).
        await cliente.query(inserirConta, [empresaA, i3, '1299']);
        const erro = await erroNoSavepoint(cliente, inserirConta, [empresaA, i4, '1299']);
        expect(erro.code).toBe(VIOLA_UNICIDADE);
        expect(erro.constraint).toBe('conta_bancaria_empresa_conta_contabilistica_unica');

        // A mesma subconta noutra empresa.
        const { rowCount } = await cliente.query(inserirConta, [empresaB, i5, '1299']);
        expect(rowCount).toBe(1);
      } finally {
        await cliente.query('rollback');
      }
    });
  });

  it('a forma do NIF e da subconta da 12 é verificada', async () => {
    const fict = ficticio(empresasFicticias[2]);
    const gabineteId = await comCliente(admin, async (cliente) => {
      const { rows } = await cliente.query<{ gabinete_id: string }>(
        'select gabinete_id from empresa where id = $1',
        [empresaA],
      );
      return ficticio(rows[0]).gabinete_id;
    });
    await comCliente(admin, async (cliente) => {
      await cliente.query('begin');
      try {
        const erroNif = await erroNoSavepoint(
          cliente,
          'insert into empresa (gabinete_id, nome, nif) values ($1, $2, $3)',
          [gabineteId, fict.nome, fict.nif.slice(0, 8)],
        );
        expect(erroNif.code).toBe(VIOLA_VERIFICACAO);
        expect(erroNif.constraint).toBe('empresa_nif_forma');

        const erroSubconta = await erroNoSavepoint(cliente, inserirConta, [
          empresaA,
          ficticio(ibansLivres[0]),
          '2201',
        ]);
        expect(erroSubconta.code).toBe(VIOLA_VERIFICACAO);
        expect(erroSubconta.constraint).toBe('conta_bancaria_conta_contabilistica_forma');
      } finally {
        await cliente.query('rollback');
      }
    });
  });
});

describe('esquema do Drizzle', () => {
  // O esquema do Drizzle gera a migração das tabelas; aqui confirma-se que as restrições que ele
  // declara são as que existem na base migrada (sem a chave primária, que não tem nome no esquema).
  it.each([
    ['gabinete', gabinete],
    ['empresa', empresa],
    ['conta_bancaria', contaBancaria],
  ] as [string, PgTable][])('as restrições de %s são as da base de dados', async (nome, tabela) => {
    const config = getTableConfig(tabela);
    const noEsquema = [
      ...config.checks.map((c) => c.name),
      ...config.uniqueConstraints.map((u) => u.getName()),
      ...config.foreignKeys.map((f) => f.getName()),
    ].sort();

    const { rows } = await comCliente(admin, (cliente) =>
      cliente.query<{ conname: string }>(
        `select conname from pg_constraint
          where conrelid = to_regclass($1) and contype in ('c', 'u', 'f')
          order by conname`,
        [`public.${nome}`],
      ),
    );
    expect(config.name).toBe(nome);
    expect(noEsquema).toEqual(rows.map((r) => r.conname).sort());
  });
});
