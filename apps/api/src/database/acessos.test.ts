// A tabela dos acessos e as permissões da empresa (#52; ADR-003, secções 2 e 3), provadas no
// PostgreSQL real: um acesso só liga uma pessoa a uma empresa do mesmo gabinete (e dado por alguém
// desse gabinete), cada par só tem um acesso, e o `bate_certo_app` cria e muda empresas sem as poder
// apagar nem mudar de gabinete. Os nomes e os NIFs vêm do gerador de dados fictícios.

import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { calcularHash } from '../modules/autenticacao/index.ts';
import { criarBaseDeDados, type BaseDeDados } from './base-de-dados.ts';
import { comCliente, erroNoSavepoint, ERROS_PG, semDeixarRasto } from './pg-de-teste.ts';

const app = inject('pgApp');
const admin = inject('pgAdmin');

const [gabineteFicticioA, gabineteFicticioB] = criarGerador(SEMENTE_DOS_TESTES).gabinetes({
  empresasPorGabinete: 2,
});

// Uma password inventada para os testes.
const PASSWORD = 'castanheiro-velho-na-serra';

interface Gabinete {
  readonly id: number;
  readonly pessoa: number;
  readonly outraPessoa: number;
  readonly empresa: number;
}

let a: Gabinete;
let b: Gabinete;

const INSERIR_ACESSO =
  'insert into acesso (gabinete_id, utilizador_id, empresa_id, dado_por) values ($1, $2, $3, $4)';

async function id(cliente: pg.Client, texto: string, valores: unknown[]): Promise<number> {
  const { rows } = await cliente.query<{ id: string }>(texto, valores);
  return Number.parseInt(rows[0]?.id ?? '', 10);
}

async function criarGabinete(
  cliente: pg.Client,
  ficticio: typeof gabineteFicticioA,
  hash: string,
): Promise<Gabinete> {
  const empresa = ficticio?.empresas[0];
  const gabinete = await id(cliente, 'insert into gabinete (nome) values ($1) returning id', [
    ficticio?.nome,
  ]);
  const pessoa = (nomeUtilizador: string) =>
    id(
      cliente,
      `insert into utilizador (gabinete_id, nome, nome_utilizador, hash_password, papel)
       values ($1, 'Pessoa Inventada', $2, $3, 'colaborador') returning id`,
      [gabinete, `${nomeUtilizador}.${gabinete}`, hash],
    );
  return {
    id: gabinete,
    pessoa: await pessoa('ana'),
    outraPessoa: await pessoa('rui'),
    empresa: await id(
      cliente,
      'insert into empresa (gabinete_id, nome, nif) values ($1, $2, $3) returning id',
      [gabinete, empresa?.nome, empresa?.nif],
    ),
  };
}

beforeAll(async () => {
  const hash = await calcularHash(PASSWORD);
  await comCliente(admin, async (cliente) => {
    a = await criarGabinete(cliente, gabineteFicticioA, hash);
    b = await criarGabinete(cliente, gabineteFicticioB, hash);
  });
});

describe('acesso', () => {
  it('R3: liga uma pessoa a uma empresa do mesmo gabinete, uma só vez', async () => {
    await comCliente(app, (cliente) =>
      semDeixarRasto(cliente, async () => {
        await cliente.query(INSERIR_ACESSO, [a.id, a.pessoa, a.empresa, a.outraPessoa]);
        const repetido = await erroNoSavepoint(cliente, INSERIR_ACESSO, [
          a.id,
          a.pessoa,
          a.empresa,
          a.outraPessoa,
        ]);
        expect(repetido.code).toBe(ERROS_PG.violaUnicidade);
        expect(repetido.constraint).toBe('acesso_pk');
        const { rows } = await cliente.query<{ dado_em: Date }>(
          'select dado_em from acesso where utilizador_id = $1',
          [a.pessoa],
        );
        expect(rows).toHaveLength(1);
        expect(rows[0]?.dado_em).toBeInstanceOf(Date);
      }),
    );
  });

  it('R3: recusa ligar uma pessoa a uma empresa de outro gabinete, mesmo dizendo o gabinete de uma delas', async () => {
    await comCliente(app, (cliente) =>
      semDeixarRasto(cliente, async () => {
        const casos: [number, number, number, number, string][] = [
          // A empresa é de B.
          [a.id, a.pessoa, b.empresa, a.outraPessoa, 'acesso_empresa_do_gabinete_fk'],
          // A pessoa é de A.
          [b.id, a.pessoa, b.empresa, b.outraPessoa, 'acesso_utilizador_do_gabinete_fk'],
          // Quem deu é de B.
          [a.id, a.pessoa, a.empresa, b.outraPessoa, 'acesso_dado_por_do_gabinete_fk'],
        ];
        for (const [gabinete, pessoa, empresa, dadoPor, restricao] of casos) {
          const erro = await erroNoSavepoint(cliente, INSERIR_ACESSO, [
            gabinete,
            pessoa,
            empresa,
            dadoPor,
          ]);
          expect(erro.code, erro.message).toBe(ERROS_PG.violaChaveEstrangeira);
          expect(erro.constraint).toBe(restricao);
        }
      }),
    );
  });

  it('o bate_certo_app dá e retira acessos, mas não os altera', async () => {
    await comCliente(app, (cliente) =>
      semDeixarRasto(cliente, async () => {
        await cliente.query(INSERIR_ACESSO, [a.id, a.pessoa, a.empresa, a.outraPessoa]);
        const erro = await erroNoSavepoint(
          cliente,
          'update acesso set empresa_id = empresa_id where utilizador_id = $1',
          [a.pessoa],
        );
        expect(erro.code).toBe(ERROS_PG.semPermissao);
        const { rowCount } = await cliente.query('delete from acesso where utilizador_id = $1', [
          a.pessoa,
        ]);
        expect(rowCount).toBe(1);
      }),
    );
  });
});

describe('empresa', () => {
  it('o bate_certo_app cria empresas e muda-lhes o nome e o NIF, mas não as apaga nem as muda de gabinete', async () => {
    const ficticia = gabineteFicticioA?.empresas[1];
    await comCliente(app, (cliente) =>
      semDeixarRasto(cliente, async () => {
        const nova = await id(
          cliente,
          'insert into empresa (gabinete_id, nome, nif) values ($1, $2, $3) returning id',
          [a.id, ficticia?.nome, ficticia?.nif],
        );
        await cliente.query('update empresa set nome = $2, nif = $3 where id = $1', [
          nova,
          `${ficticia?.nome} Lda`,
          ficticia?.nif,
        ]);
        const erros = [
          await erroNoSavepoint(cliente, 'update empresa set gabinete_id = $2 where id = $1', [
            nova,
            b.id,
          ]),
          await erroNoSavepoint(cliente, 'delete from empresa where id = $1', [nova]),
        ];
        expect(erros.map((e) => e.code)).toEqual([ERROS_PG.semPermissao, ERROS_PG.semPermissao]);
      }),
    );
  });

  it('o NIF é único no gabinete, e pode repetir-se noutro gabinete', async () => {
    const nif = gabineteFicticioA?.empresas[0]?.nif;
    await comCliente(app, (cliente) =>
      semDeixarRasto(cliente, async () => {
        const erro = await erroNoSavepoint(
          cliente,
          'insert into empresa (gabinete_id, nome, nif) values ($1, $2, $3)',
          [a.id, 'Outra Empresa Inventada', nif],
        );
        expect(erro.code).toBe(ERROS_PG.violaUnicidade);
        expect(erro.constraint).toBe('empresa_gabinete_nif_unico');
        await cliente.query('insert into empresa (gabinete_id, nome, nif) values ($1, $2, $3)', [
          b.id,
          'Outra Empresa Inventada',
          nif,
        ]);
      }),
    );
  });
});

describe('consultas da gestão (#52)', () => {
  let base: BaseDeDados;

  beforeAll(() => {
    base = criarBaseDeDados(app);
  });

  afterAll(async () => {
    await base.fechar();
  });

  it('R3: com o gabinete de outro, não mudam a pessoa, não lhe fecham as sessões nem lhe retiram acessos', async () => {
    await comCliente(admin, async (cliente) => {
      await cliente.query(INSERIR_ACESSO, [a.id, a.pessoa, a.empresa, a.outraPessoa]);
      await cliente.query(
        "insert into sessao (utilizador_id, token_hash) values ($1, repeat('b', 64))",
        [a.pessoa],
      );
    });
    try {
      const resultado = await base.doGabinete(async (c) => {
        await c.editarPessoa(b.id, a.pessoa, { nome: 'Nome De Outro Gabinete', ativo: false });
        return {
          sessoes: await c.fecharSessoesDe(b.id, a.pessoa),
          retirado: await c.retirarAcesso(b.id, a.pessoa, a.empresa),
        };
      });
      expect(resultado).toEqual({ sessoes: 0, retirado: false });
      const [pessoa] = await comCliente(admin, async (cliente) => {
        const { rows } = await cliente.query<{ nome: string; ativo: boolean }>(
          'select nome, ativo from utilizador where id = $1',
          [a.pessoa],
        );
        return rows;
      });
      expect(pessoa).toEqual({ nome: 'Pessoa Inventada', ativo: true });
    } finally {
      await comCliente(admin, async (cliente) => {
        await cliente.query('delete from sessao where utilizador_id = $1', [a.pessoa]);
        await cliente.query('delete from acesso where utilizador_id = $1', [a.pessoa]);
      });
    }
  });
});
