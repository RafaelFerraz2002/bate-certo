// As rotas das pessoas do gabinete (#52; ADR-003, secção 3; ADR-004, secções 1 e 3; ADR-005,
// secção 6), de ponta a ponta: a app inteira, com o PostgreSQL real e dois gabinetes. Cada rota com
// os três casos do ADR-005 (o normal, sem permissão e outro gabinete), o último administrador
// (também com dois pedidos ao mesmo tempo), desativar com sessões abertas e a password temporária.
// Os nomes e as passwords são inventados; os gabinetes vêm do gerador de dados fictícios.

import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import type { HttpException } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import {
  abrirApiDeTeste,
  abrirSessao,
  criarEmpresa,
  criarGabinete,
  criarPessoa,
  darAcesso,
  registoSobre,
  type ApiDeTeste,
  type PessoaDeTeste,
} from '../../../testes/api-de-teste.ts';
import {
  comClienteComoAdmin,
  consultarComoAdmin,
  esperarPorTrincos,
} from '../../../testes/consultar-como-admin.ts';
import { confirmarPassword, type SessaoDoPedido } from '../autenticacao/index.ts';
import { ServicoDeAcessos } from './acessos/servico-de-acessos.ts';
import { ServicoDeUtilizadores } from './utilizadores/servico-de-utilizadores.ts';

const admin = inject('pgAdmin');
const [ficticioA, ficticioB] = criarGerador(SEMENTE_DOS_TESTES).gabinetes();

// Passwords inventadas para os testes.
const TEMPORARIA = 'figueira-da-foz-ao-entardecer';
const CONHECIDA = '1q2w3e4r5t6y7u8i9o0p';

interface Gabinete {
  readonly id: number;
  readonly administrador: PessoaDeTeste;
  readonly tokenDoAdministrador: string;
  readonly colaborador: PessoaDeTeste;
  readonly tokenDoColaborador: string;
  readonly empresa: number;
}

let api: ApiDeTeste;
let a: Gabinete;
let b: Gabinete;

async function gabinete(ficticio: typeof ficticioA): Promise<Gabinete> {
  const empresa = ficticio?.empresas[0];
  if (ficticio === undefined || empresa === undefined)
    throw new Error('Falta o gabinete fictício.');
  const id = await criarGabinete(admin, ficticio.nome);
  const administrador = await criarPessoa(admin, id, { papel: 'administrador' });
  const colaborador = await criarPessoa(admin, id, { papel: 'colaborador' });
  const empresaId = await criarEmpresa(admin, id, empresa);
  await darAcesso(admin, {
    gabineteId: id,
    utilizadorId: colaborador.id,
    empresaId,
    dadoPor: administrador.id,
  });
  return {
    id,
    administrador,
    tokenDoAdministrador: await abrirSessao(admin, administrador.id),
    colaborador,
    tokenDoColaborador: await abrirSessao(admin, colaborador.id),
    empresa: empresaId,
  };
}

interface Linha {
  nome: string;
  papel: string;
  ativo: boolean;
  password_temporaria: boolean;
  hash_password: string;
  falhas_seguidas: number;
}

async function naBase(id: number): Promise<Linha | undefined> {
  const [linha] = await consultarComoAdmin<Linha & Record<string, unknown>>(
    admin,
    `select nome, papel, ativo, password_temporaria, hash_password, falhas_seguidas
       from utilizador where id = $1`,
    [id],
  );
  return linha;
}

async function administradoresAtivos(gabineteId: number): Promise<unknown[]> {
  return consultarComoAdmin(
    admin,
    "select id from utilizador where gabinete_id = $1 and papel = 'administrador' and ativo",
    [gabineteId],
  );
}

async function sessoesDe(id: number): Promise<number> {
  return (await consultarComoAdmin(admin, 'select id from sessao where utilizador_id = $1', [id]))
    .length;
}

beforeAll(async () => {
  api = await abrirApiDeTeste(inject('pgApp'));
});

afterAll(async () => {
  await api.fechar();
});

beforeEach(async () => {
  a = await gabinete(ficticioA);
  b = await gabinete(ficticioB);
});

const SEM_PERMISSAO = {
  codigo: 'sem_permissao',
  mensagem: 'Só um administrador do gabinete pode fazer isto.',
};
const DESCONHECIDO = {
  codigo: 'utilizador_desconhecido',
  mensagem: 'O utilizador não existe no gabinete.',
};
const ULTIMO_ADMINISTRADOR = {
  codigo: 'ultimo_administrador',
  mensagem:
    'O gabinete tem de ter sempre um administrador ativo: dê primeiro o papel de administrador a outra pessoa.',
};

describe('GET /api/utilizadores', () => {
  it('R3: o administrador vê as pessoas do seu gabinete, com as empresas de cada uma, e nenhuma de outro', async () => {
    const resposta = await api.pedir('GET', 'utilizadores', { token: a.tokenDoAdministrador });
    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toEqual(
      [
        {
          id: a.administrador.id,
          nome: 'Pessoa Inventada',
          nomeUtilizador: a.administrador.nomeUtilizador,
          papel: 'administrador',
          ativo: true,
          passwordTemporaria: false,
          empresas: [],
        },
        {
          id: a.colaborador.id,
          nome: 'Pessoa Inventada',
          nomeUtilizador: a.colaborador.nomeUtilizador,
          papel: 'colaborador',
          ativo: true,
          passwordTemporaria: false,
          empresas: [a.empresa],
        },
      ].sort((x, y) => x.id - y.id),
    );
  });

  it('um colaborador não vê a lista (403)', async () => {
    expect(await api.pedir('GET', 'utilizadores', { token: a.tokenDoColaborador })).toEqual({
      status: 403,
      corpo: SEM_PERMISSAO,
    });
  });
});

describe('POST /api/utilizadores', () => {
  const nova = (nomeUtilizador: string, papel = 'colaborador') => ({
    nome: '  Rita Inventada  ',
    nomeUtilizador,
    papel,
    password: TEMPORARIA,
  });

  it('cria a pessoa no gabinete de quem pede, com a password temporária, sem acessos, e fica no registo', async () => {
    const nome = `rita.${a.id}`;
    const resposta = await api.pedir('POST', 'utilizadores', {
      token: a.tokenDoAdministrador,
      corpo: nova(nome),
    });
    expect(resposta.status).toBe(201);
    const { id } = resposta.corpo as { id: number };
    expect(resposta.corpo).toEqual({
      id,
      nome: 'Rita Inventada',
      nomeUtilizador: nome,
      papel: 'colaborador',
      ativo: true,
      passwordTemporaria: true,
      empresas: [],
    });
    const linha = await naBase(id);
    expect(linha?.password_temporaria).toBe(true);
    expect(await confirmarPassword(TEMPORARIA, linha?.hash_password ?? '')).toBe(true);
    const [gabineteDela] = await consultarComoAdmin(
      admin,
      'select gabinete_id from utilizador where id = $1',
      [id],
    );
    expect(gabineteDela).toEqual({ gabinete_id: String(a.id) });
    const registo = await registoSobre(admin, id);
    expect(registo).toEqual([
      {
        acao: 'utilizador_criado',
        utilizador_id: String(a.administrador.id),
        antes: null,
        depois: { papel: 'colaborador' },
      },
    ]);
    expect(JSON.stringify(registo)).not.toContain(TEMPORARIA);

    // Entra com a password temporária, e tem de a mudar.
    const entrada = await api.pedir('POST', 'sessao', {
      corpo: { nomeUtilizador: nome, password: TEMPORARIA },
    });
    expect(entrada.status).toBe(201);
    expect((entrada.corpo as { passwordTemporaria: boolean }).passwordTemporaria).toBe(true);
  });

  it('um colaborador não cria pessoas (403, nada na base)', async () => {
    const nome = `rui.${a.id}`;
    const resposta = await api.pedir('POST', 'utilizadores', {
      token: a.tokenDoColaborador,
      corpo: nova(nome, 'administrador'),
    });
    expect(resposta).toEqual({ status: 403, corpo: SEM_PERMISSAO });
    expect(
      await consultarComoAdmin(admin, 'select id from utilizador where nome_utilizador = $1', [
        nome,
      ]),
    ).toEqual([]);
  });

  it('o nome de utilizador repetido no gabinete é recusado (409); noutro gabinete, aceita-se', async () => {
    const nome = `ines.${a.id}`;
    const pedido = { token: a.tokenDoAdministrador, corpo: nova(nome) };
    expect((await api.pedir('POST', 'utilizadores', pedido)).status).toBe(201);
    const repetido = await api.pedir('POST', 'utilizadores', pedido);
    expect(repetido.status).toBe(409);
    expect((repetido.corpo as { codigo: string }).codigo).toBe('nome_de_utilizador_repetido');
    const noOutro = await api.pedir('POST', 'utilizadores', {
      token: b.tokenDoAdministrador,
      corpo: nova(nome),
    });
    expect(noOutro.status).toBe(201);
  });

  it('o nome de utilizador sem a forma certa e a password fora das regras são recusados (400), sem nada na base', async () => {
    const casos: [Record<string, unknown>, string][] = [
      [nova('Ana Silva'), 'nome_de_utilizador_invalido'],
      [nova('ab'), 'nome_de_utilizador_invalido'],
      [{ ...nova(`ana.${a.id}`), password: 'curta-demais' }, 'password_curta'],
      [{ ...nova(`ana.${a.id}`), password: ' '.repeat(20) }, 'password_so_espacos'],
      [{ ...nova(`ana.${a.id}`), password: CONHECIDA }, 'password_conhecida'],
    ];
    for (const [corpo, codigo] of casos) {
      const resposta = await api.pedir('POST', 'utilizadores', {
        token: a.tokenDoAdministrador,
        corpo,
      });
      expect(resposta.status, codigo).toBe(400);
      expect((resposta.corpo as { codigo: string }).codigo).toBe(codigo);
      expect(JSON.stringify(resposta.corpo)).not.toContain(String(corpo['password']));
    }
    expect(
      await consultarComoAdmin(admin, 'select id from utilizador where gabinete_id = $1', [a.id]),
    ).toHaveLength(2);
  });

  it('o nome só com espaços, o papel desconhecido e os campos em falta dão o 400 do contrato', async () => {
    for (const corpo of [
      { ...nova(`ana.${a.id}`), nome: '   ' },
      { ...nova(`ana.${a.id}`), papel: 'cliente' },
      { nome: 'Ana', nomeUtilizador: `ana.${a.id}`, papel: 'colaborador' },
    ]) {
      const resposta = await api.pedir('POST', 'utilizadores', {
        token: a.tokenDoAdministrador,
        corpo,
      });
      expect(resposta.status).toBe(400);
      expect((resposta.corpo as { statusCode: number }).statusCode).toBe(400);
    }
  });
});

describe('PATCH /api/utilizadores/{utilizadorId}', () => {
  it('muda o nome e o papel, e cada mudança fica no registo com o antes e o depois', async () => {
    const resposta = await api.pedir('PATCH', `utilizadores/${a.colaborador.id}`, {
      token: a.tokenDoAdministrador,
      corpo: { nome: 'Rita Renomeada', papel: 'administrador' },
    });
    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toMatchObject({
      id: a.colaborador.id,
      nome: 'Rita Renomeada',
      papel: 'administrador',
      empresas: [a.empresa],
    });
    expect(await naBase(a.colaborador.id)).toMatchObject({
      nome: 'Rita Renomeada',
      papel: 'administrador',
    });
    const quem = String(a.administrador.id);
    expect(await registoSobre(admin, a.colaborador.id)).toEqual([
      {
        acao: 'utilizador_editado',
        utilizador_id: quem,
        antes: { nome: 'Pessoa Inventada' },
        depois: { nome: 'Rita Renomeada' },
      },
      {
        acao: 'papel_mudado',
        utilizador_id: quem,
        antes: { papel: 'colaborador' },
        depois: { papel: 'administrador' },
      },
    ]);
  });

  it('sem mudança nenhuma (os mesmos valores), nada fica no registo', async () => {
    const resposta = await api.pedir('PATCH', `utilizadores/${a.colaborador.id}`, {
      token: a.tokenDoAdministrador,
      corpo: { nome: 'Pessoa Inventada', papel: 'colaborador', ativo: true },
    });
    expect(resposta.status).toBe(200);
    expect(await registoSobre(admin, a.colaborador.id)).toEqual([]);
  });

  it('desativar termina as sessões da pessoa e fica no registo; voltar a ativar também', async () => {
    await abrirSessao(admin, a.colaborador.id);
    expect(await sessoesDe(a.colaborador.id)).toBe(2);
    const desativar = await api.pedir('PATCH', `utilizadores/${a.colaborador.id}`, {
      token: a.tokenDoAdministrador,
      corpo: { ativo: false },
    });
    expect(desativar.status).toBe(200);
    expect((desativar.corpo as { ativo: boolean }).ativo).toBe(false);
    expect(await sessoesDe(a.colaborador.id)).toBe(0);
    expect((await api.pedir('GET', 'sessao', { token: a.tokenDoColaborador })).status).toBe(401);
    // Nunca se apaga: continua na lista, desativada, com os acessos.
    const lista = await api.pedir('GET', 'utilizadores', { token: a.tokenDoAdministrador });
    expect(lista.corpo).toContainEqual(
      expect.objectContaining({ id: a.colaborador.id, ativo: false, empresas: [a.empresa] }),
    );
    const reativar = await api.pedir('PATCH', `utilizadores/${a.colaborador.id}`, {
      token: a.tokenDoAdministrador,
      corpo: { ativo: true },
    });
    expect((reativar.corpo as { ativo: boolean }).ativo).toBe(true);
    expect(await registoSobre(admin, a.colaborador.id)).toEqual([
      {
        acao: 'utilizador_desativado',
        utilizador_id: String(a.administrador.id),
        antes: null,
        depois: { sessoesTerminadas: 2 },
      },
      {
        acao: 'utilizador_reativado',
        utilizador_id: String(a.administrador.id),
        antes: null,
        depois: null,
      },
    ]);
  });

  it('um colaborador não muda ninguém, nem a si próprio (403, nada muda)', async () => {
    for (const id of [a.colaborador.id, a.administrador.id]) {
      const resposta = await api.pedir('PATCH', `utilizadores/${id}`, {
        token: a.tokenDoColaborador,
        corpo: { papel: 'administrador' },
      });
      expect(resposta).toEqual({ status: 403, corpo: SEM_PERMISSAO });
    }
    expect((await naBase(a.colaborador.id))?.papel).toBe('colaborador');
  });

  it('R3: uma pessoa de outro gabinete, ou que não existe, dá 404 e nada muda', async () => {
    for (const id of [b.colaborador.id, 999_999_999]) {
      const resposta = await api.pedir('PATCH', `utilizadores/${id}`, {
        token: a.tokenDoAdministrador,
        corpo: { ativo: false },
      });
      expect(resposta).toEqual({ status: 404, corpo: DESCONHECIDO });
    }
    expect((await naBase(b.colaborador.id))?.ativo).toBe(true);
    expect(await sessoesDe(b.colaborador.id)).toBe(1);
  });

  it('um id estragado ou um pedido sem campos dão o 400 do contrato', async () => {
    for (const [caminho, corpo] of [
      ['utilizadores/abc', { ativo: false }],
      ['utilizadores/01', { ativo: false }],
      ['utilizadores/-1', { ativo: false }],
      [`utilizadores/${'9'.repeat(16)}`, { ativo: false }],
      [`utilizadores/${a.colaborador.id}`, {}],
      [`utilizadores/${a.colaborador.id}`, { nome: '  ' }],
    ] as const) {
      const resposta = await api.pedir('PATCH', caminho, { token: a.tokenDoAdministrador, corpo });
      expect(resposta.status, `${caminho} ${JSON.stringify(corpo)}`).toBe(400);
      expect((resposta.corpo as { statusCode: number }).statusCode).toBe(400);
    }
  });
});

describe('o último administrador (ADR-003, secção 3)', () => {
  it('não perde o papel nem se desativa, nem pelo próprio (409, nada muda)', async () => {
    for (const corpo of [{ papel: 'colaborador' }, { ativo: false }]) {
      const resposta = await api.pedir('PATCH', `utilizadores/${a.administrador.id}`, {
        token: a.tokenDoAdministrador,
        corpo,
      });
      expect(resposta).toEqual({ status: 409, corpo: ULTIMO_ADMINISTRADOR });
    }
    expect(await naBase(a.administrador.id)).toMatchObject({ papel: 'administrador', ativo: true });
    expect(await registoSobre(admin, a.administrador.id)).toEqual([]);
  });

  it('um administrador desativado não conta: o ativo continua a ser o último', async () => {
    const desativado = await criarPessoa(admin, a.id, { papel: 'administrador', ativo: false });
    const resposta = await api.pedir('PATCH', `utilizadores/${a.administrador.id}`, {
      token: a.tokenDoAdministrador,
      corpo: { papel: 'colaborador' },
    });
    expect(resposta.status).toBe(409);
    // Ao desativado pode tirar-se o papel: não muda quantos ativos há.
    const doDesativado = await api.pedir('PATCH', `utilizadores/${desativado.id}`, {
      token: a.tokenDoAdministrador,
      corpo: { papel: 'colaborador' },
    });
    expect(doDesativado.status).toBe(200);
  });

  it('com outro administrador ativo, pode tirar-se o papel a si próprio', async () => {
    await criarPessoa(admin, a.id, { papel: 'administrador' });
    const resposta = await api.pedir('PATCH', `utilizadores/${a.administrador.id}`, {
      token: a.tokenDoAdministrador,
      corpo: { papel: 'colaborador' },
    });
    expect(resposta.status).toBe(200);
    // Logo no pedido seguinte, deixa de poder gerir o gabinete.
    expect((await api.pedir('GET', 'utilizadores', { token: a.tokenDoAdministrador })).status).toBe(
      403,
    );
  });

  it('os administradores de outro gabinete não contam', async () => {
    const resposta = await api.pedir('PATCH', `utilizadores/${a.administrador.id}`, {
      token: a.tokenDoAdministrador,
      corpo: { ativo: false },
    });
    expect(resposta.status).toBe(409);
  });

  it('dois pedidos ao mesmo tempo, cada um a tirar o outro: um passa, o outro é recusado, e fica um administrador', async () => {
    const outro = await criarPessoa(admin, a.id, { papel: 'administrador' });
    const tokenDoOutro = await abrirSessao(admin, outro.id);
    const respostas = await Promise.all([
      api.pedir('PATCH', `utilizadores/${outro.id}`, {
        token: a.tokenDoAdministrador,
        corpo: { papel: 'colaborador' },
      }),
      api.pedir('PATCH', `utilizadores/${a.administrador.id}`, {
        token: tokenDoOutro,
        corpo: { papel: 'colaborador' },
      }),
    ]);
    // O que perde é recusado pelo guard (já não é administrador, 403) ou pela regra (409), conforme
    // a ordem em que chegam.
    const estados = respostas.map((r) => r.status).sort();
    expect(estados[0]).toBe(200);
    expect([403, 409]).toContain(estados[1]);
    expect(await administradoresAtivos(a.id)).toHaveLength(1);
  });

  it('duas mudanças ao mesmo tempo, já depois do guard: a segunda conta sem quem a primeira tirou', async () => {
    const servico = api.app.get(ServicoDeUtilizadores);
    for (const mudanca of [{ papel: 'colaborador' }, { ativo: false }] as const) {
      const outro = await criarPessoa(admin, a.id, { papel: 'administrador' });
      const sessao = (pessoa: PessoaDeTeste): SessaoDoPedido => ({
        id: 0,
        utilizador: {
          ...pessoa,
          gabineteId: a.id,
          nome: 'Pessoa Inventada',
          papel: 'administrador',
        },
        passwordTemporaria: false,
        empresas: [],
      });
      // Um trinco de fora segura as duas pessoas: as duas mudanças começam antes de qualquer uma
      // acabar, e seguem quando ele sai. Sem o trinco do gabinete, as duas contavam dois
      // administradores e passavam. Com ele, quem a primeira tirou já não é administrador ativo, e
      // a segunda, que é dele, é recusada com o 403 do guard.
      const resultados = await comClienteComoAdmin(admin, async (cliente) => {
        await cliente.query('begin');
        await cliente.query('select id from utilizador where id = any($1) for update', [
          [a.administrador.id, outro.id],
        ]);
        const mudancas = Promise.allSettled([
          servico.editar(sessao(a.administrador), outro.id, mudanca),
          servico.editar(sessao(outro), a.administrador.id, mudanca),
        ]);
        await esperarPorTrincos(cliente, 2);
        await cliente.query('commit');
        return mudancas;
      });
      const recusadas = resultados.flatMap((r) =>
        r.status === 'rejected' ? [(r.reason as HttpException).getStatus()] : [],
      );
      expect(recusadas, JSON.stringify(mudanca)).toEqual([403]);
      expect(await administradoresAtivos(a.id), JSON.stringify(mudanca)).toHaveLength(1);
      // Para a volta seguinte, o primeiro volta a ser o único administrador ativo.
      await consultarComoAdmin(
        admin,
        "update utilizador set papel = 'administrador', ativo = true where id = $1",
        [a.administrador.id],
      );
      await consultarComoAdmin(admin, 'update utilizador set ativo = false where id = $1', [
        outro.id,
      ]);
    }
  });
});

describe('quem pede deixou de ser administrador ativo depois do guard (ADR-003, secção 3)', () => {
  it('as mudanças de pessoas e de acessos que esperavam são recusadas (403), e nada muda', async () => {
    const utilizadores = api.app.get(ServicoDeUtilizadores);
    const acessos = api.app.get(ServicoDeAcessos);
    for (const perdeu of ["papel = 'colaborador'", 'ativo = false']) {
      const autor = await criarPessoa(admin, a.id, { papel: 'administrador' });
      // A sessão como o guard a deixou, à entrada do pedido, ainda de um administrador.
      const sessao: SessaoDoPedido = {
        id: 0,
        utilizador: {
          ...autor,
          gabineteId: a.id,
          nome: 'Pessoa Inventada',
          papel: 'administrador',
        },
        passwordTemporaria: false,
        empresas: [a.empresa],
      };
      await consultarComoAdmin(admin, `update utilizador set ${perdeu} where id = $1`, [autor.id]);
      const pessoasAntes = await consultarComoAdmin(
        admin,
        'select * from utilizador where gabinete_id = $1 order by id',
        [a.id],
      );
      const pedidos = [
        utilizadores.editar(sessao, a.colaborador.id, { papel: 'administrador' }),
        utilizadores.editar(sessao, autor.id, { papel: 'administrador', ativo: true }),
        utilizadores.criar(sessao, {
          nome: 'Pessoa Inventada',
          nomeUtilizador: `nova.${autor.id}`,
          papel: 'administrador',
          password: TEMPORARIA,
        }),
        utilizadores.definirPasswordTemporaria(sessao, a.administrador.id, TEMPORARIA),
        acessos.dar(sessao, a.empresa, autor.id),
        acessos.retirar(sessao, a.empresa, a.colaborador.id),
      ];
      for (const resultado of await Promise.allSettled(pedidos)) {
        const erro =
          resultado.status === 'rejected' ? (resultado.reason as HttpException) : undefined;
        expect([erro?.getStatus(), erro?.getResponse()], perdeu).toEqual([403, SEM_PERMISSAO]);
      }
      expect(
        await consultarComoAdmin(
          admin,
          'select * from utilizador where gabinete_id = $1 order by id',
          [a.id],
        ),
        perdeu,
      ).toEqual(pessoasAntes);
      expect(
        await consultarComoAdmin(
          admin,
          'select utilizador_id::int from acesso where gabinete_id = $1',
          [a.id],
        ),
        perdeu,
      ).toEqual([{ utilizador_id: a.colaborador.id }]);
      expect(await sessoesDe(a.administrador.id), perdeu).toBe(1);
    }
  });
});

describe('POST /api/utilizadores/{utilizadorId}/password-temporaria', () => {
  it('define a password temporária: as sessões terminam, as falhas voltam a zero, e fica no registo sem a password', async () => {
    await consultarComoAdmin(
      admin,
      'update utilizador set falhas_seguidas = 9, ultima_falha = now() where id = $1',
      [a.colaborador.id],
    );
    const resposta = await api.pedir(
      'POST',
      `utilizadores/${a.colaborador.id}/password-temporaria`,
      {
        token: a.tokenDoAdministrador,
        corpo: { password: TEMPORARIA },
      },
    );
    expect(resposta).toEqual({ status: 204, corpo: undefined });
    const linha = await naBase(a.colaborador.id);
    expect(linha).toMatchObject({ password_temporaria: true, falhas_seguidas: 0 });
    expect(await confirmarPassword(TEMPORARIA, linha?.hash_password ?? '')).toBe(true);
    expect(await sessoesDe(a.colaborador.id)).toBe(0);
    expect((await api.pedir('GET', 'sessao', { token: a.tokenDoColaborador })).status).toBe(401);
    const registo = await registoSobre(admin, a.colaborador.id);
    expect(registo).toEqual([
      {
        acao: 'password_temporaria_definida',
        utilizador_id: String(a.administrador.id),
        antes: null,
        depois: { passwordTemporaria: true, sessoesTerminadas: 1 },
      },
    ]);
    expect(JSON.stringify(registo)).not.toContain(TEMPORARIA);
    // Entra logo (sem a espera das falhas), e tem de a mudar.
    const entrada = await api.pedir('POST', 'sessao', {
      corpo: { nomeUtilizador: a.colaborador.nomeUtilizador, password: TEMPORARIA },
    });
    expect(entrada.status).toBe(201);
    expect((entrada.corpo as { passwordTemporaria: boolean }).passwordTemporaria).toBe(true);
  });

  it('um colaborador não define passwords, nem a sua (403, nada muda)', async () => {
    const antes = await naBase(a.administrador.id);
    for (const id of [a.administrador.id, a.colaborador.id]) {
      const resposta = await api.pedir('POST', `utilizadores/${id}/password-temporaria`, {
        token: a.tokenDoColaborador,
        corpo: { password: TEMPORARIA },
      });
      expect(resposta).toEqual({ status: 403, corpo: SEM_PERMISSAO });
    }
    expect(await naBase(a.administrador.id)).toEqual(antes);
  });

  it('R3: a uma pessoa de outro gabinete, 404 e nada muda (nem as sessões dela)', async () => {
    const antes = await naBase(b.colaborador.id);
    const resposta = await api.pedir(
      'POST',
      `utilizadores/${b.colaborador.id}/password-temporaria`,
      {
        token: a.tokenDoAdministrador,
        corpo: { password: TEMPORARIA },
      },
    );
    expect(resposta).toEqual({ status: 404, corpo: DESCONHECIDO });
    expect(await naBase(b.colaborador.id)).toEqual(antes);
    expect(await sessoesDe(b.colaborador.id)).toBe(1);
  });

  it('a password fora das regras é recusada (400), sem a repetir, e nada muda', async () => {
    const antes = await naBase(a.colaborador.id);
    for (const [password, codigo] of [
      ['curta-demais', 'password_curta'],
      [CONHECIDA, 'password_conhecida'],
      [' '.repeat(20), 'password_so_espacos'],
    ] as const) {
      const resposta = await api.pedir(
        'POST',
        `utilizadores/${a.colaborador.id}/password-temporaria`,
        {
          token: a.tokenDoAdministrador,
          corpo: { password },
        },
      );
      expect(resposta.status).toBe(400);
      expect((resposta.corpo as { codigo: string }).codigo).toBe(codigo);
      expect(JSON.stringify(resposta.corpo)).not.toContain(password);
    }
    expect(await naBase(a.colaborador.id)).toEqual(antes);
    expect(await sessoesDe(a.colaborador.id)).toBe(1);
  });
});
