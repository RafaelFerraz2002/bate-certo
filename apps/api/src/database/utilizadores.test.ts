// As tabelas do login e do registo do gabinete (#166; ADR-003, secções 1 e 3; ADR-004, secção 3),
// provadas no PostgreSQL real: as verificações, a unicidade do nome de utilizador no gabinete e as
// permissões do `bate_certo_app` (o registo só se acrescenta; os utilizadores nunca se apagam).

import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import type pg from 'pg';
import { beforeAll, describe, expect, inject, it } from 'vitest';
import { CASOS_DO_NOME_DE_UTILIZADOR } from '../../testes/nomes-de-utilizador.ts';
import { calcularHash, FORMA_DO_NOME_DE_UTILIZADOR } from '../modules/autenticacao/index.ts';
import {
  comCliente,
  erroDe,
  erroNoSavepoint,
  ERROS_PG,
  semDeixarRasto,
  type ErroPg,
} from './pg-de-teste.ts';

const app = inject('pgApp');
const admin = inject('pgAdmin');

const [gabineteFicticioA, gabineteFicticioB] = criarGerador(SEMENTE_DOS_TESTES).gabinetes({
  empresasPorGabinete: 2,
});

// Uma password inventada para os testes.
const PASSWORD = 'pinheiro-manso-junto-ao-rio';
// Um SHA-256 em hexadecimal (64 algarismos) de um token inventado.
const HASH_DE_TOKEN = 'a'.repeat(64);

let hash: string;
let gabineteA: number;
let gabineteB: number;

const INSERIR_UTILIZADOR = `insert into utilizador (gabinete_id, nome, nome_utilizador, hash_password, papel)
  values ($1, $2, $3, $4, $5) returning id`;

function esperarRecusa(
  erro: ErroPg,
  restricao: string,
  codigo: string = ERROS_PG.violaVerificacao,
): void {
  expect(erro.code, erro.message).toBe(codigo);
  expect(erro.constraint).toBe(restricao);
}

async function inserirUtilizador(
  cliente: pg.Client,
  nomeUtilizador: string,
  gabinete = gabineteA,
): Promise<number> {
  const { rows } = await cliente.query<{ id: string }>(INSERIR_UTILIZADOR, [
    gabinete,
    'Ana Fictícia',
    nomeUtilizador,
    hash,
    'colaborador',
  ]);
  return Number.parseInt(rows[0]?.id ?? '', 10);
}

beforeAll(async () => {
  hash = await calcularHash(PASSWORD);
  await comCliente(admin, async (cliente) => {
    const { rows } = await cliente.query<{ id: string }>(
      'insert into gabinete (nome) values ($1), ($2) returning id',
      [gabineteFicticioA?.nome, gabineteFicticioB?.nome],
    );
    [gabineteA, gabineteB] = rows.map((r) => Number.parseInt(r.id, 10)) as [number, number];
  });
});

describe('utilizador', () => {
  it('o nome de utilizador tem a forma da validarNomeDeUtilizador', async () => {
    await comCliente(admin, (cliente) =>
      semDeixarRasto(cliente, async () => {
        for (const nome of CASOS_DO_NOME_DE_UTILIZADOR.invalidos) {
          const erro = await erroNoSavepoint(cliente, INSERIR_UTILIZADOR, [
            gabineteA,
            'Ana Fictícia',
            nome,
            hash,
            'colaborador',
          ]);
          esperarRecusa(erro, 'utilizador_nome_utilizador_forma');
        }
        for (const nome of CASOS_DO_NOME_DE_UTILIZADOR.validos) {
          expect(await inserirUtilizador(cliente, nome)).toBeGreaterThan(0);
        }
      }),
    );
  });

  it('a verificação do nome de utilizador é a mesma expressão da FORMA_DO_NOME_DE_UTILIZADOR', async () => {
    const { rows } = await comCliente(admin, (cliente) =>
      cliente.query<{ definicao: string }>(
        `select pg_get_constraintdef(oid) as definicao from pg_constraint
          where conname = 'utilizador_nome_utilizador_forma'`,
      ),
    );
    expect(rows[0]?.definicao).toContain(`'${FORMA_DO_NOME_DE_UTILIZADOR.source}'`);
  });

  it('o nome de utilizador é único no gabinete, e pode repetir-se noutro gabinete', async () => {
    await comCliente(admin, (cliente) =>
      semDeixarRasto(cliente, async () => {
        await inserirUtilizador(cliente, 'ana.silva');
        const erro = await erroNoSavepoint(cliente, INSERIR_UTILIZADOR, [
          gabineteA,
          'Outra Pessoa Fictícia',
          'ana.silva',
          hash,
          'administrador',
        ]);
        esperarRecusa(erro, 'utilizador_gabinete_nome_utilizador_unico', ERROS_PG.violaUnicidade);
        expect(await inserirUtilizador(cliente, 'ana.silva', gabineteB)).toBeGreaterThan(0);
      }),
    );
  });

  it('o nome não fica vazio nem só com espaços', async () => {
    await comCliente(admin, (cliente) =>
      semDeixarRasto(cliente, async () => {
        for (const nome of ['', '   ', '\t\n']) {
          const erro = await erroNoSavepoint(cliente, INSERIR_UTILIZADOR, [
            gabineteA,
            nome,
            'nome.vazio',
            hash,
            'colaborador',
          ]);
          esperarRecusa(erro, 'utilizador_nome_preenchido');
        }
      }),
    );
  });

  it('o papel é administrador ou colaborador', async () => {
    await comCliente(admin, (cliente) =>
      semDeixarRasto(cliente, async () => {
        for (const papel of ['', 'Administrador', 'cliente']) {
          const erro = await erroNoSavepoint(cliente, INSERIR_UTILIZADOR, [
            gabineteA,
            'Ana Fictícia',
            'papel.errado',
            hash,
            papel,
          ]);
          esperarRecusa(erro, 'utilizador_papel_valido');
        }
      }),
    );
  });

  it('só se guarda um hash Argon2id, nunca a password', async () => {
    await comCliente(admin, (cliente) =>
      semDeixarRasto(cliente, async () => {
        for (const guardado of [PASSWORD, '', '$argon2i$v=19$m=19456,t=2,p=1$abc$def']) {
          const erro = await erroNoSavepoint(cliente, INSERIR_UTILIZADOR, [
            gabineteA,
            'Ana Fictícia',
            'sem.hash',
            guardado,
            'colaborador',
          ]);
          esperarRecusa(erro, 'utilizador_hash_password_forma');
        }
      }),
    );
  });

  it('um utilizador novo começa ativo, com password temporária e sem falhas', async () => {
    const linha = await comCliente(admin, (cliente) =>
      semDeixarRasto(cliente, async () => {
        const id = await inserirUtilizador(cliente, 'novo.utilizador');
        const { rows } = await cliente.query<Record<string, unknown>>(
          `select ativo, password_temporaria, falhas_seguidas, ultima_falha
             from utilizador where id = $1`,
          [id],
        );
        return rows[0];
      }),
    );
    expect(linha).toEqual({
      ativo: true,
      password_temporaria: true,
      falhas_seguidas: 0,
      ultima_falha: null,
    });
  });

  it('a contagem de falhas não é negativa', async () => {
    await comCliente(admin, (cliente) =>
      semDeixarRasto(cliente, async () => {
        const id = await inserirUtilizador(cliente, 'conta.falhas');
        const erro = await erroNoSavepoint(
          cliente,
          'update utilizador set falhas_seguidas = -1 where id = $1',
          [id],
        );
        esperarRecusa(erro, 'utilizador_falhas_seguidas_nao_negativas');
        const { rowCount } = await cliente.query(
          'update utilizador set falhas_seguidas = 0, ultima_falha = now() where id = $1',
          [id],
        );
        expect(rowCount).toBe(1);
      }),
    );
  });

  it('o bate_certo_app cria, lê e altera utilizadores, mas não os apaga (GL-06)', async () => {
    await comCliente(app, (cliente) =>
      semDeixarRasto(cliente, async () => {
        const id = await inserirUtilizador(cliente, 'pela.app');
        const alteracao = await cliente.query(
          'update utilizador set ativo = false, falhas_seguidas = 3 where id = $1',
          [id],
        );
        expect(alteracao.rowCount).toBe(1);
        const erro = await erroDe(cliente.query('delete from utilizador where id = $1', [id]));
        expect(erro.code).toBe(ERROS_PG.semPermissao);
      }),
    );
  });
});

describe('sessao', () => {
  const INSERIR_SESSAO = 'insert into sessao (utilizador_id, token_hash) values ($1, $2)';

  it('guarda só o hash SHA-256 do token, em hexadecimal, e único', async () => {
    await comCliente(admin, (cliente) =>
      semDeixarRasto(cliente, async () => {
        const id = await inserirUtilizador(cliente, 'com.sessao');
        for (const invalido of ['a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'g'.repeat(64)]) {
          const erro = await erroNoSavepoint(cliente, INSERIR_SESSAO, [id, invalido]);
          esperarRecusa(erro, 'sessao_token_hash_forma');
        }
        await cliente.query(INSERIR_SESSAO, [id, HASH_DE_TOKEN]);
        const repetido = await erroNoSavepoint(cliente, INSERIR_SESSAO, [id, HASH_DE_TOKEN]);
        esperarRecusa(repetido, 'sessao_token_hash_unico', ERROS_PG.violaUnicidade);
      }),
    );
  });

  it('a última atividade não é anterior à criação (no mesmo instante, pode)', async () => {
    await comCliente(admin, (cliente) =>
      semDeixarRasto(cliente, async () => {
        const id = await inserirUtilizador(cliente, 'datas.sessao');
        const inserir = `insert into sessao (utilizador_id, token_hash, criada_em, ultima_atividade)
          values ($1, $2, $3, $4)`;
        const instante = '2026-12-31T23:59:59.999Z';
        const antes = '2026-12-31T23:59:59.998Z';
        const erro = await erroNoSavepoint(cliente, inserir, [id, HASH_DE_TOKEN, instante, antes]);
        esperarRecusa(erro, 'sessao_atividade_depois_da_criacao');
        const { rowCount } = await cliente.query(inserir, [id, HASH_DE_TOKEN, instante, instante]);
        expect(rowCount).toBe(1);
      }),
    );
  });

  it('o bate_certo_app cria, lê, renova e termina sessões', async () => {
    await comCliente(app, (cliente) =>
      semDeixarRasto(cliente, async () => {
        const id = await inserirUtilizador(cliente, 'sessao.app');
        await cliente.query(INSERIR_SESSAO, [id, HASH_DE_TOKEN]);
        const renovada = await cliente.query(
          'update sessao set ultima_atividade = now() where token_hash = $1',
          [HASH_DE_TOKEN],
        );
        const terminada = await cliente.query('delete from sessao where token_hash = $1', [
          HASH_DE_TOKEN,
        ]);
        expect([renovada.rowCount, terminada.rowCount]).toEqual([1, 1]);
      }),
    );
  });
});

describe('registo_gabinete', () => {
  const INSERIR_REGISTO = `insert into registo_gabinete
      (gabinete_id, utilizador_id, acao, objeto_tipo, objeto_id, antes, depois)
    values ($1, $2, $3, $4, $5, $6, $7) returning id`;

  async function registar(cliente: pg.Client): Promise<string> {
    const { rows } = await cliente.query<{ id: string }>(INSERIR_REGISTO, [
      gabineteA,
      null,
      'administrador_criado',
      'utilizador',
      1,
      null,
      { papel: 'administrador' },
    ]);
    return rows[0]?.id ?? '';
  }

  it('ADR-004: o bate_certo_app acrescenta e lê, mas não altera nem apaga o registo', async () => {
    const { id, erros } = await comCliente(app, async (cliente) => {
      // O registo fica (commit): a prova é que continua igual depois das tentativas.
      const id = await registar(cliente);
      const tentativas = [
        ["update registo_gabinete set acao = 'outra_acao' where id = $1", [id]],
        ['update registo_gabinete set depois = null where id = $1', [id]],
        ['delete from registo_gabinete where id = $1', [id]],
        ['truncate registo_gabinete', []],
      ] as const;
      const erros: (string | undefined)[] = [];
      for (const [texto, valores] of tentativas) {
        erros.push((await erroDe(cliente.query(texto, [...valores]))).code);
      }
      return { id, erros };
    });
    expect(erros).toEqual(Array(4).fill(ERROS_PG.semPermissao));

    const { rows } = await comCliente(app, (cliente) =>
      cliente.query<{ acao: string; depois: unknown; quando: Date }>(
        'select acao, depois, quando from registo_gabinete where id = $1',
        [id],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.acao).toBe('administrador_criado');
    expect(rows[0]?.depois).toEqual({ papel: 'administrador' });
    expect(rows[0]?.quando).toBeInstanceOf(Date);
  });

  it('a ação tem a forma de um identificador, e o objeto vem com o tipo e o id, ou sem nenhum', async () => {
    await comCliente(admin, (cliente) =>
      semDeixarRasto(cliente, async () => {
        for (const acao of ['', ' ', 'Administrador Criado', '_criado', 'criado-por']) {
          const erro = await erroNoSavepoint(cliente, INSERIR_REGISTO, [
            gabineteA,
            null,
            acao,
            null,
            null,
            null,
            null,
          ]);
          esperarRecusa(erro, 'registo_gabinete_acao_forma');
        }
        for (const [tipo, id] of [
          ['utilizador', null],
          [null, 1],
        ] as const) {
          const erro = await erroNoSavepoint(cliente, INSERIR_REGISTO, [
            gabineteA,
            null,
            'administrador_criado',
            tipo,
            id,
            null,
            null,
          ]);
          esperarRecusa(erro, 'registo_gabinete_objeto_completo');
        }
        const sem = await cliente.query(INSERIR_REGISTO, [
          gabineteA,
          null,
          'gabinete_criado',
          null,
          null,
          null,
          null,
        ]);
        expect(sem.rowCount).toBe(1);
      }),
    );
  });
});
