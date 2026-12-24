// A barreira da base de dados (ADR-003, secção 5; desenho do #49, 4.4 e 4.7): a RLS e as permissões
// provadas no PostgreSQL real, a ligar como `bate_certo_app` com o `pg` direto e o contexto
// definido à mão, sem a função com contexto (Tarefa 3).

import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { drizzle } from 'drizzle-orm/node-postgres';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { beforeAll, describe, expect, inject, it } from 'vitest';
import {
  contaBancaria,
  empresa,
  gabinete,
  registoGabinete,
  sessao,
  utilizador,
  type NovaContaBancaria,
} from './esquema/index.ts';
import { comCliente, erroDe, erroNoSavepoint, ERROS_PG } from './pg-de-teste.ts';

const app = inject('pgApp');
const admin = inject('pgAdmin');

// As tabelas do gabinete, sem RLS por empresa (ADR-003, secção 2). Qualquer outra tabela, em
// qualquer esquema que não seja do sistema, é de negócio e tem de ter RLS ligada e a regra por
// empresa. Os utilizadores, as sessões e o registo do gabinete são do gabinete (#166), e os acessos
// também (#52): o guard lê-os antes de haver contexto, para saber que empresas pôr nele.
const EXCECOES_RLS = [
  'public.acesso',
  'public.empresa',
  'public.gabinete',
  'public.registo_gabinete',
  'public.sessao',
  'public.utilizador',
];

// Os esquemas que não são da aplicação: os do PostgreSQL e o `drizzle` (o registo das migrações,
// só do administrador). Tudo o resto é verificado. Em SQL, para usar nas consultas do catálogo.
const FORA_DO_CATALOGO = `n.nspname not in ('pg_catalog', 'information_schema', 'drizzle')
              and n.nspname not like 'pg\\_toast%'`;

// Uma função SECURITY DEFINER do `bate_certo_admin` corre com os poderes dele (BYPASSRLS) para quem
// a chamar: uma porta à volta da RLS. Nenhuma é aceite sem ser revista e posta aqui, com o motivo.
// Hoje, nenhuma.
const FUNCOES_SECURITY_DEFINER_PERMITIDAS: readonly string[] = [];

// A regra por empresa (desenho do #49, 4.4) como o PostgreSQL a guarda em `pg_policies` (`qual` e
// `with_check`), já normalizada por ele. Tem de ser esta, igual, em USING e em WITH CHECK.
const REGRA_POR_EMPRESA =
  "(empresa_id = ANY ((NULLIF(current_setting('app.empresas'::text, true), ''::text))::bigint[]))";

// Vistas, vistas materializadas e tabelas particionadas (relkind 'v', 'm', 'p') ficam
// fora da verificação da RLS por tabela: uma vista do `bate_certo_admin` (que tem BYPASSRLS) dada ao
// `bate_certo_app` mostrava as linhas de todas as empresas, e uma vista materializada não tem RLS.
// Por isso nenhuma é aceite sem ser revista e posta aqui, com o motivo. Hoje, nenhuma.
const RELACOES_PERMITIDAS: readonly string[] = [];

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

/** Uma regra de RLS como a lê o `pg_policies` (com o esquema no nome da tabela). */
interface Regra {
  tabela: string;
  nome: string;
  permissiva: string;
  roles: string[];
  cmd: string;
  qual: string | null;
  with_check: string | null;
}

/** O que falta a uma tabela de negócio: a RLS ligada e só a regra por empresa para a app. */
function problemasDaTabela(nome: string, rls: boolean, daTabela: readonly Regra[]): string[] {
  const problemas: string[] = [];
  const canonica = (r: Regra) =>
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
  return problemas;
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
    expect(erro.code).toBe(ERROS_PG.semPermissao);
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
    expect(erro.code).toBe(ERROS_PG.semPermissao);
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

  it('R3: nenhuma tabela de nenhum esquema está sem RLS, salvo as exceções', async () => {
    const { tabelas, regras, outras, funcoes } = await comCliente(admin, async (cliente) => {
      const relacoes = await cliente.query<{ nome: string; tipo: string; rls: boolean }>(
        `select n.nspname || '.' || c.relname as nome, c.relkind::text as tipo,
                c.relrowsecurity as rls
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where ${FORA_DO_CATALOGO} and c.relkind in ('r', 'v', 'm', 'p')
          order by 1`,
      );
      const politicas = await cliente.query<Regra>(
        `select schemaname || '.' || tablename as tabela, policyname as nome,
                permissive as permissiva, roles::text[] as roles, cmd, qual, with_check
           from pg_policies`,
      );
      const definidoras = await cliente.query<{ nome: string }>(
        `select n.nspname || '.' || p.proname
                  || '(' || pg_get_function_identity_arguments(p.oid) || ')' as nome
           from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
          where p.prosecdef and p.proowner = 'bate_certo_admin'::regrole
          order by 1`,
      );
      return {
        tabelas: relacoes.rows.filter((r) => r.tipo === 'r'),
        outras: relacoes.rows.filter((r) => r.tipo !== 'r'),
        regras: politicas.rows,
        funcoes: definidoras.rows.map((f) => f.nome),
      };
    });
    // Garante que o teste olha mesmo para as tabelas (e não passa por não encontrar nenhuma).
    expect(tabelas.map((t) => t.nome)).toEqual(expect.arrayContaining(['public.conta_bancaria']));

    const problemas = tabelas
      .filter((t) => !EXCECOES_RLS.includes(t.nome))
      .flatMap(({ nome, rls }) =>
        problemasDaTabela(
          nome,
          rls,
          regras.filter((r) => r.tabela === nome),
        ),
      );
    for (const { nome, tipo } of outras.filter((o) => !RELACOES_PERMITIDAS.includes(o.nome))) {
      problemas.push(
        `${nome}: relação do tipo '${tipo}' (vista, vista materializada ou tabela particionada) fora da lista de relações permitidas`,
      );
    }
    for (const nome of funcoes.filter((f) => !FUNCOES_SECURITY_DEFINER_PERMITIDAS.includes(f))) {
      problemas.push(
        `${nome}: função SECURITY DEFINER do bate_certo_admin fora da lista de funções permitidas`,
      );
    }
    expect(problemas, `Separação por empresa em falta: ${problemas.join('; ')}`).toEqual([]);
  });

  it('R3: o bate_certo_app tem só as permissões de que precisa', async () => {
    const PERMISSOES = [
      'SELECT',
      'INSERT',
      'UPDATE',
      'DELETE',
      'TRUNCATE',
      'REFERENCES',
      'TRIGGER',
    ];
    const { colunasQueMuda, porTabela, criarEm, donoDe } = await comCliente(
      admin,
      async (cliente) => {
        // Todas as relações fora dos esquemas do PostgreSQL (o `drizzle` incluído).
        const tabelas = await cliente.query<{ nome: string; permissoes: string[] }>(
          `select n.nspname || '.' || c.relname as nome,
                array(select p from unnest($1::text[]) as p
                       where has_table_privilege('bate_certo_app', c.oid, p)) as permissoes
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname not in ('pg_catalog', 'information_schema')
            and n.nspname not like 'pg\\_toast%'
            and c.relkind in ('r', 'v', 'm', 'p', 'f')
          order by 1`,
          [PERMISSOES],
        );
        const esquemas = await cliente.query<{ nome: string }>(
          `select n.nspname as nome from pg_namespace n
          where n.nspname not in ('pg_catalog', 'information_schema')
            and n.nspname not like 'pg\\_toast%'
            and has_schema_privilege('bate_certo_app', n.oid, 'CREATE')
          order by 1`,
        );
        const proprias = await cliente.query<{ nome: string }>(
          `select n.nspname || '.' || c.relname as nome
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where c.relowner = 'bate_certo_app'::regrole
          order by 1`,
        );
        // As colunas que o bate_certo_app pode mudar sem ter o UPDATE da tabela toda.
        const porColuna = await cliente.query<{ nome: string; colunas: string[] }>(
          `select n.nspname || '.' || c.relname as nome,
                array_agg(a.attname::text order by a.attname) as colunas
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
          where n.nspname = 'public' and c.relkind = 'r'
            and not has_table_privilege('bate_certo_app', c.oid, 'UPDATE')
            and has_column_privilege('bate_certo_app', c.oid, a.attnum, 'UPDATE')
          group by 1`,
        );
        return {
          colunasQueMuda: new Map(porColuna.rows.map((t) => [t.nome, t.colunas])),
          porTabela: new Map(tabelas.rows.map((t) => [t.nome, t.permissoes])),
          criarEm: esquemas.rows.map((e) => e.nome),
          donoDe: proprias.rows.map((r) => r.nome),
        };
      },
    );

    expect(porTabela.get('public.conta_bancaria')).toEqual([
      'SELECT',
      'INSERT',
      'UPDATE',
      'DELETE',
    ]);
    expect(porTabela.get('public.gabinete')).toEqual(['SELECT']);
    // A empresa cria-se e muda-se só no nome e no NIF (o UPDATE é por coluna, #52): nunca se apaga
    // nem muda de gabinete.
    expect(porTabela.get('public.empresa')).toEqual(['SELECT', 'INSERT']);
    expect([...colunasQueMuda]).toEqual([['public.empresa', ['nif', 'nome']]]);
    // Dar um acesso cria a linha e retirá-lo apaga-a (#52).
    expect(porTabela.get('public.acesso')).toEqual(['SELECT', 'INSERT', 'DELETE']);
    // Os utilizadores desativam-se, nunca se apagam (GL-06); o registo só se acrescenta (ADR-004).
    expect(porTabela.get('public.utilizador')).toEqual(['SELECT', 'INSERT', 'UPDATE']);
    expect(porTabela.get('public.sessao')).toEqual(['SELECT', 'INSERT', 'UPDATE', 'DELETE']);
    expect(porTabela.get('public.registo_gabinete')).toEqual(['SELECT', 'INSERT']);
    const perigosas = [...porTabela].flatMap(([nome, permissoes]) =>
      permissoes.filter((p) => p === 'TRUNCATE' || p === 'REFERENCES').map((p) => `${nome}: ${p}`),
    );
    expect(perigosas, 'TRUNCATE ou REFERENCES dados ao bate_certo_app').toEqual([]);
    expect(criarEm, 'esquemas onde o bate_certo_app pode criar objetos').toEqual([]);
    expect(donoDe, 'relações de que o bate_certo_app é dono').toEqual([]);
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
        expect(erro.code).toBe(ERROS_PG.violaChaveEstrangeira);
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
          expect(erro.code, `IBAN «${invalido}»`).toBe(ERROS_PG.violaVerificacao);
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
        expect(erro.code).toBe(ERROS_PG.violaUnicidade);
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
        expect(erroNif.code).toBe(ERROS_PG.violaVerificacao);
        expect(erroNif.constraint).toBe('empresa_nif_forma');

        const erroSubconta = await erroNoSavepoint(cliente, inserirConta, [
          empresaA,
          ficticio(ibansLivres[0]),
          '2201',
        ]);
        expect(erroSubconta.code).toBe(ERROS_PG.violaVerificacao);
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
    ['registo_gabinete', registoGabinete],
    ['sessao', sessao],
    ['utilizador', utilizador],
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
