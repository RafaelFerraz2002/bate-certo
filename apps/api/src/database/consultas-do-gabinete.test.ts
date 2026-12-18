// A transação do gabinete (`doGabinete`) e as suas consultas (#51), no PostgreSQL real, como
// `bate_certo_app`: utilizadores, sessões e registo do gabinete, sem contexto de empresas.

import { randomBytes } from 'node:crypto';
import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { calcularHash } from '../modules/autenticacao/index.ts';
import { criarBaseDeDados, type BaseDeDados } from './base-de-dados.ts';
import { migrarBase } from './migrar.ts';
import { comCliente } from './pg-de-teste.ts';
import { apagarBase, criarBaseOuDesfazer } from './preparar-base.ts';

const app = inject('pgApp');
const admin = inject('pgAdmin');
const superutilizador = inject('pgSuperutilizador');

const [gabineteFicticioA, gabineteFicticioB] = criarGerador(SEMENTE_DOS_TESTES).gabinetes({
  empresasPorGabinete: 2,
});

// Uma password inventada para os testes.
const PASSWORD = 'castanheiro-velho-na-serra';
const HORA = new Date('2031-05-20T08:00:00.000Z');
const MINUTO = 60_000;
const depois = (ms: number): Date => new Date(HORA.getTime() + ms);
const hashDeToken = (): string => randomBytes(32).toString('hex');
/** Um nome de utilizador que nenhum outro teste usa (a base é a mesma em toda a corrida). */
const nomeNovo = (prefixo: string): string => `${prefixo}.${randomBytes(4).toString('hex')}`;

let base: BaseDeDados;
let hash: string;
let gabineteA: number;
let gabineteB: number;

async function inserirUtilizador(nomeUtilizador: string, gabinete = gabineteA): Promise<number> {
  return comCliente(admin, async (cliente) => {
    const { rows } = await cliente.query<{ id: string }>(
      `insert into utilizador (gabinete_id, nome, nome_utilizador, hash_password, papel)
       values ($1, 'Pessoa Fictícia', $2, $3, 'colaborador') returning id`,
      [gabinete, nomeUtilizador, hash],
    );
    return Number.parseInt(rows[0]?.id ?? '', 10);
  });
}

beforeAll(async () => {
  hash = await calcularHash(PASSWORD);
  base = criarBaseDeDados(app);
  await comCliente(admin, async (cliente) => {
    const { rows } = await cliente.query<{ id: string }>(
      'insert into gabinete (nome) values ($1), ($2) returning id',
      [gabineteFicticioA?.nome, gabineteFicticioB?.nome],
    );
    [gabineteA, gabineteB] = rows.map((r) => Number.parseInt(r.id, 10)) as [number, number];
  });
});

afterAll(async () => {
  await base.fechar();
});

describe('doGabinete', () => {
  it('recusa uma ligação que não está sujeita à RLS (o administrador), sem correr o trabalho', async () => {
    const comAdmin = criarBaseDeDados(admin);
    try {
      const trabalho = vi.fn(() => Promise.resolve('não devia correr'));
      await expect(comAdmin.doGabinete(trabalho)).rejects.toThrow(/não está sujeita à RLS/);
      expect(trabalho).not.toHaveBeenCalled();
    } finally {
      await comAdmin.fechar();
    }
  });

  it('um erro no trabalho desfaz o que ele escreveu', async () => {
    const id = await inserirUtilizador(nomeNovo('desfeito'));
    const falha = new Error('falhou a meio');
    await expect(
      base.doGabinete(async (c) => {
        await c.guardarFalhas(id, 3, HORA);
        throw falha;
      }),
    ).rejects.toBe(falha);
    const lido = await base.doGabinete((c) => c.utilizadorPorId(id));
    expect(lido?.falhasSeguidas).toBe(0);
  });

  it('as consultas só valem dentro da transação', async () => {
    const guardadas = await base.doGabinete((c) => Promise.resolve(c));
    await expect(guardadas.gabineteDaInstalacao()).rejects.toThrow();
  });
});

describe('consultas do gabinete', () => {
  it('encontra o utilizador pelo nome de utilizador e pelo id, com o que é preciso para entrar', async () => {
    const nome = nomeNovo('ana');
    const id = await inserirUtilizador(nome);
    const pelaNome = await base.doGabinete((c) => c.utilizadorPorNome(nome));
    expect(pelaNome).toEqual({
      id,
      gabineteId: gabineteA,
      nome: 'Pessoa Fictícia',
      nomeUtilizador: nome,
      papel: 'colaborador',
      hashPassword: hash,
      passwordTemporaria: true,
      ativo: true,
      falhasSeguidas: 0,
      ultimaFalha: null,
    });
    expect(await base.doGabinete((c) => c.utilizadorPorId(id))).toEqual(pelaNome);
  });

  it('um nome que não existe, vazio, só com espaços ou um id que não existe não dão ninguém', async () => {
    await base.doGabinete(async (c) => {
      for (const nome of [nomeNovo('ninguem'), '', '   ']) {
        expect(await c.utilizadorPorNome(nome)).toBeUndefined();
      }
      expect(await c.utilizadorPorId(Number.MAX_SAFE_INTEGER)).toBeUndefined();
    });
  });

  it('o utilizador fica trancado até ao fim da transação: outra que o procure espera', async () => {
    const nome = nomeNovo('trinco');
    const id = await inserirUtilizador(nome);
    const ordem: string[] = [];
    let soltar: () => void = () => undefined;
    const solta = new Promise<void>((resolver) => {
      soltar = resolver;
    });
    let leu: () => void = () => undefined;
    const lida = new Promise<void>((resolver) => {
      leu = resolver;
    });
    const primeira = base.doGabinete(async (c) => {
      await c.utilizadorPorNome(nome);
      leu();
      await solta;
      ordem.push('a primeira acabou');
    });
    await lida;
    const segunda = base
      .doGabinete((c) => c.utilizadorPorId(id))
      .then(() => ordem.push('a segunda leu'));
    await new Promise((resolver) => setTimeout(resolver, 200));
    expect(ordem).toEqual([]);
    soltar();
    await Promise.all([primeira, segunda]);
    expect(ordem).toEqual(['a primeira acabou', 'a segunda leu']);
  });

  it('sair de uma sessão e mudar a password noutra, ao mesmo tempo, acabam as duas (sem deadlock)', async () => {
    // A ordem dos trincos do `sair` (sessão B, depois o registo, cuja chave estrangeira pede um
    // `key share` à pessoa) contra a do `mudarPassword` (a pessoa, depois apagar as outras sessões,
    // entre elas a B). Com a pessoa trancada em `for update`, o PostgreSQL acabava com uma delas.
    const id = await inserirUtilizador(nomeNovo('deadlock'));
    const [sessaoA, sessaoB] = await base.doGabinete(async (c) => [
      await c.abrirSessao(id, hashDeToken(), HORA),
      await c.abrirSessao(id, hashDeToken(), HORA),
    ]);
    let fechouB: () => void = () => undefined;
    const bFechada = new Promise<void>((resolver) => {
      fechouB = resolver;
    });
    let trancou: () => void = () => undefined;
    const pessoaTrancada = new Promise<void>((resolver) => {
      trancou = resolver;
    });
    const sair = base.doGabinete(async (c) => {
      await c.fecharSessao(sessaoB ?? 0);
      fechouB();
      await pessoaTrancada;
      await c.registar({ gabineteId: gabineteA, utilizadorId: id, acao: 'saida' });
    });
    const mudar = base.doGabinete(async (c) => {
      await bFechada;
      await c.utilizadorPorId(id);
      trancou();
      return c.fecharOutrasSessoes(id, sessaoA ?? 0);
    });
    // A B já tinha saído: a mudança da password não tem outra sessão para fechar.
    await expect(Promise.all([sair, mudar])).resolves.toEqual([undefined, 0]);
  });

  it('o mesmo nome de utilizador em dois gabinetes não dá nenhum: não se sabe qual é', async () => {
    const nome = nomeNovo('repetido');
    await inserirUtilizador(nome, gabineteA);
    await inserirUtilizador(nome, gabineteB);
    expect(await base.doGabinete((c) => c.utilizadorPorNome(nome))).toBeUndefined();
  });

  it('guarda as falhas e a password nova (deixa de ser temporária e as falhas voltam a zero)', async () => {
    const id = await inserirUtilizador(nomeNovo('falhas'));
    await base.doGabinete((c) => c.guardarFalhas(id, 7, HORA));
    let lido = await base.doGabinete((c) => c.utilizadorPorId(id));
    expect([lido?.falhasSeguidas, lido?.ultimaFalha]).toEqual([7, HORA]);

    const novo = await calcularHash('outra-password-inventada-longa');
    await base.doGabinete((c) => c.guardarPassword(id, novo));
    lido = await base.doGabinete((c) => c.utilizadorPorId(id));
    expect(lido).toMatchObject({
      hashPassword: novo,
      passwordTemporaria: false,
      falhasSeguidas: 0,
      ultimaFalha: null,
    });
  });

  it('abre, encontra pelo hash do token, renova e fecha uma sessão', async () => {
    const utilizadorId = await inserirUtilizador(nomeNovo('sessao'));
    const token = hashDeToken();
    const id = await base.doGabinete((c) => c.abrirSessao(utilizadorId, token, HORA));
    const lida = await base.doGabinete((c) => c.sessaoPorToken(token));
    expect(lida).toEqual({
      id,
      criadaEm: HORA,
      ultimaAtividade: HORA,
      utilizador: expect.objectContaining({ id: utilizadorId, ativo: true }) as unknown,
    });
    expect(lida?.utilizador).not.toHaveProperty('hashPassword');

    await base.doGabinete((c) => c.renovarSessao(id, depois(5 * MINUTO)));
    // O relógio recua: a última atividade não volta para trás (nem para antes da criação).
    await base.doGabinete((c) => c.renovarSessao(id, depois(-MINUTO)));
    expect((await base.doGabinete((c) => c.sessaoPorToken(token)))?.ultimaAtividade).toEqual(
      depois(5 * MINUTO),
    );

    expect(await base.doGabinete((c) => c.fecharSessao(id))).toBe(true);
    expect(await base.doGabinete((c) => c.fecharSessao(id))).toBe(false);
    expect(await base.doGabinete((c) => c.sessaoPorToken(token))).toBeUndefined();
  });

  it('a sessão fica trancada até ao fim da transação: outra que a procure espera', async () => {
    const utilizadorId = await inserirUtilizador(nomeNovo('sessao.trinco'));
    const token = hashDeToken();
    await base.doGabinete((c) => c.abrirSessao(utilizadorId, token, HORA));
    const ordem: string[] = [];
    let soltar: () => void = () => undefined;
    const solta = new Promise<void>((resolver) => {
      soltar = resolver;
    });
    let leu: () => void = () => undefined;
    const lida = new Promise<void>((resolver) => {
      leu = resolver;
    });
    const primeira = base.doGabinete(async (c) => {
      await c.sessaoPorToken(token);
      leu();
      await solta;
      ordem.push('a primeira acabou');
    });
    await lida;
    const segunda = base
      .doGabinete((c) => c.sessaoPorToken(token))
      .then(() => ordem.push('a segunda leu'));
    await new Promise((resolver) => setTimeout(resolver, 200));
    expect(ordem).toEqual([]);
    soltar();
    await Promise.all([primeira, segunda]);
    expect(ordem).toEqual(['a primeira acabou', 'a segunda leu']);
  });

  it('fecha as outras sessões da pessoa e as que já acabaram, e não mexe nas de outra pessoa', async () => {
    const ana = await inserirUtilizador(nomeNovo('ana'));
    const rui = await inserirUtilizador(nomeNovo('rui'));
    const [atual, , , outra, doRui] = await base.doGabinete(async (c) => [
      await c.abrirSessao(ana, hashDeToken(), depois(9 * 60 * MINUTO)),
      await c.abrirSessao(ana, hashDeToken(), HORA),
      await c.abrirSessao(ana, hashDeToken(), depois(8 * 60 * MINUTO)),
      await c.abrirSessao(ana, hashDeToken(), depois(9 * 60 * MINUTO)),
      await c.abrirSessao(rui, hashDeToken(), HORA),
    ]);
    const ids = async (): Promise<number[]> =>
      comCliente(admin, async (cliente) => {
        const { rows } = await cliente.query<{ id: string }>(
          'select id from sessao where utilizador_id = any($1) order by id',
          [[ana, rui]],
        );
        return rows.map((r) => Number.parseInt(r.id, 10));
      });

    // Às 9 h 10: a `velha` passou as 8 horas, a `parada` está há 70 minutos sem atividade.
    const agora = depois(9 * 60 * MINUTO + 10 * MINUTO);
    const acabadas = await base.doGabinete((c) =>
      c.fecharSessoesAcabadas(
        ana,
        new Date(agora.getTime() - 8 * 60 * MINUTO),
        new Date(agora.getTime() - 30 * MINUTO),
      ),
    );
    expect(acabadas).toBe(2);
    expect(await ids()).toEqual([atual, outra, doRui]);

    expect(await base.doGabinete((c) => c.fecharOutrasSessoes(ana, atual ?? 0))).toBe(1);
    expect(await ids()).toEqual([atual, doRui]);
  });

  it('acrescenta ao registo do gabinete', async () => {
    const id = await inserirUtilizador(nomeNovo('registo'));
    await base.doGabinete((c) =>
      c.registar({
        gabineteId: gabineteA,
        acao: 'entrada_falhada',
        objetoTipo: 'utilizador',
        objetoId: id,
        depois: { motivo: 'password_errada' },
      }),
    );
    const linhas = await comCliente(admin, async (cliente) => {
      const { rows } = await cliente.query<{ acao: string; depois: unknown }>(
        "select acao, depois from registo_gabinete where objeto_tipo = 'utilizador' and objeto_id = $1",
        [id],
      );
      return rows;
    });
    expect(linhas).toEqual([{ acao: 'entrada_falhada', depois: { motivo: 'password_errada' } }]);
  });

  it('com mais de um gabinete, não há gabinete da instalação', async () => {
    expect(await base.doGabinete((c) => c.gabineteDaInstalacao())).toBeUndefined();
  });

  it('numa instalação com um só gabinete, é esse; sem nenhum, não há', async () => {
    // Uma base só para este teste: a da corrida tem os gabinetes de todos os testes.
    const nome = `bate_certo_teste_${randomBytes(4).toString('hex')}`;
    const ligacao = { ...admin, database: nome };
    await criarBaseOuDesfazer(superutilizador, nome, () => migrarBase(ligacao));
    const sozinha = criarBaseDeDados({ ...app, database: nome });
    try {
      expect(await sozinha.doGabinete((c) => c.gabineteDaInstalacao())).toBeUndefined();
      const id = await comCliente(ligacao, async (cliente) => {
        const { rows } = await cliente.query<{ id: string }>(
          'insert into gabinete (nome) values ($1) returning id',
          [gabineteFicticioA?.nome],
        );
        return Number.parseInt(rows[0]?.id ?? '', 10);
      });
      expect(await sozinha.doGabinete((c) => c.gabineteDaInstalacao())).toBe(id);
    } finally {
      await sozinha.fechar();
      await apagarBase(superutilizador, nome);
    }
  });
});
