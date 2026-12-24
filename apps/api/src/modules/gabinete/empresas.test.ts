// As rotas das empresas (#52; ADR-003, secção 3; ADR-005, secção 6), de ponta a ponta: a app
// inteira, com o PostgreSQL real e dois gabinetes. Cada rota com os três casos do ADR-005: o normal,
// sem permissão (recusado) e outra empresa (não vê, não altera). Os nomes e os NIFs vêm do gerador
// de dados fictícios; os NIFs válidos fazem-se deles durante o teste (`nifComDigitoCerto`).

import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import {
  abrirApiDeTeste,
  abrirSessao,
  criarEmpresa,
  criarGabinete,
  criarPessoa,
  darAcesso,
  nifComDigitoCerto,
  type ApiDeTeste,
} from '../../../testes/api-de-teste.ts';
import { consultarComoAdmin } from '../../../testes/consultar-como-admin.ts';
import { dadosNosLogs } from '../../../testes/dados-nos-logs.ts';

const admin = inject('pgAdmin');
// Muitas empresas fictícias: cada teste cria as suas num gabinete novo.
const [ficticioA, ficticioB] = criarGerador(SEMENTE_DOS_TESTES).gabinetes({
  empresasPorGabinete: 50,
});
const ficticias = [...(ficticioA?.empresas ?? []), ...(ficticioB?.empresas ?? [])];
let proxima = 0;

/**
 * A empresa fictícia seguinte (volta ao princípio no fim da lista: cada teste usa gabinetes novos, e
 * o NIF só é único no gabinete).
 */
function ficticia(): { nome: string; nif: string } {
  const empresa = ficticias[proxima++ % ficticias.length];
  if (empresa === undefined) throw new Error('Acabaram as empresas fictícias.');
  return { nome: empresa.nome, nif: empresa.nif };
}

interface Gabinete {
  readonly id: number;
  readonly administrador: string;
  readonly colaborador: string;
  readonly colaboradorId: number;
  readonly administradorId: number;
  /** Duas empresas; o colaborador tem acesso só à primeira. */
  readonly empresas: readonly [number, number];
}

let api: ApiDeTeste;
let a: Gabinete;
let b: Gabinete;

/** Um gabinete novo, com um administrador, um colaborador e duas empresas. */
async function gabinete(): Promise<Gabinete> {
  const id = await criarGabinete(admin, ficticioA?.nome ?? '');
  const administrador = await criarPessoa(admin, id, { papel: 'administrador' });
  const colaborador = await criarPessoa(admin, id, { papel: 'colaborador' });
  const empresas = [
    await criarEmpresa(admin, id, ficticia()),
    await criarEmpresa(admin, id, ficticia()),
  ] as const;
  await darAcesso(admin, {
    gabineteId: id,
    utilizadorId: colaborador.id,
    empresaId: empresas[0],
    dadoPor: administrador.id,
  });
  return {
    id,
    administrador: await abrirSessao(admin, administrador.id),
    administradorId: administrador.id,
    colaborador: await abrirSessao(admin, colaborador.id),
    colaboradorId: colaborador.id,
    empresas,
  };
}

async function empresaNaBase(id: number): Promise<Record<string, unknown> | undefined> {
  const [linha] = await consultarComoAdmin(
    admin,
    'select gabinete_id, nome, nif from empresa where id = $1',
    [id],
  );
  return linha;
}

async function registoDaEmpresa(id: number): Promise<Record<string, unknown>[]> {
  return consultarComoAdmin(
    admin,
    `select acao, utilizador_id, antes, depois from registo_gabinete
      where objeto_tipo = 'empresa' and objeto_id = $1 order by id`,
    [id],
  );
}

beforeAll(async () => {
  api = await abrirApiDeTeste(inject('pgApp'));
});

afterAll(async () => {
  await api.fechar();
});

beforeEach(async () => {
  a = await gabinete();
  b = await gabinete();
});

const SEM_PERMISSAO = {
  codigo: 'sem_permissao',
  mensagem: 'Só um administrador do gabinete pode fazer isto.',
};
const SEM_ACESSO = { codigo: 'sem_acesso_a_empresa', mensagem: 'Não tem acesso a esta empresa.' };

describe('GET /api/empresas', () => {
  it('R3: o administrador vê todas as do seu gabinete, por ordem do nome, e nenhuma de outro', async () => {
    const resposta = await api.pedir('GET', 'empresas', { token: a.administrador });
    expect(resposta.status).toBe(200);
    const esperadas = await consultarComoAdmin(
      admin,
      'select id::int, nome, nif from empresa where gabinete_id = $1 order by nome, id',
      [a.id],
    );
    expect(esperadas).toHaveLength(2);
    expect(resposta.corpo).toEqual(esperadas);
  });

  it('R3: o colaborador vê só as que lhe foram atribuídas; sem nenhuma, a lista vazia', async () => {
    const doColaborador = await api.pedir('GET', 'empresas', { token: a.colaborador });
    expect((doColaborador.corpo as { id: number }[]).map((e) => e.id)).toEqual([a.empresas[0]]);
    const semAcessos = await criarPessoa(admin, a.id, { papel: 'colaborador' });
    const token = await abrirSessao(admin, semAcessos.id);
    expect(await api.pedir('GET', 'empresas', { token })).toEqual({ status: 200, corpo: [] });
  });

  it('sem sessão, 401', async () => {
    expect((await api.pedir('GET', 'empresas')).status).toBe(401);
  });
});

describe('POST /api/empresas', () => {
  it('cria a empresa no gabinete de quem pede, com o NIF sem espaços nem PT, e fica no registo', async () => {
    const { nome, nif } = ficticia();
    const valido = nifComDigitoCerto(nif);
    const escrito = `PT ${valido.slice(0, 3)} ${valido.slice(3, 6)} ${valido.slice(6)}`;
    const resposta = await api.pedir('POST', 'empresas', {
      token: a.administrador,
      corpo: { nome: `  ${nome}  `, nif: escrito },
    });
    expect(resposta.status).toBe(201);
    const criada = resposta.corpo as { id: number };
    expect(resposta.corpo).toEqual({ id: criada.id, nome, nif: valido });
    expect(await empresaNaBase(criada.id)).toEqual({
      gabinete_id: String(a.id),
      nome,
      nif: valido,
    });
    expect(await registoDaEmpresa(criada.id)).toEqual([
      {
        acao: 'empresa_criada',
        utilizador_id: String(a.administradorId),
        antes: null,
        depois: null,
      },
    ]);
  });

  it('ADR-003: a empresa nova só a veem os administradores, até ser atribuída', async () => {
    const { nome, nif } = ficticia();
    const resposta = await api.pedir('POST', 'empresas', {
      token: a.administrador,
      corpo: { nome, nif: nifComDigitoCerto(nif) },
    });
    const { id } = resposta.corpo as { id: number };
    const doColaborador = await api.pedir('GET', 'empresas', { token: a.colaborador });
    expect((doColaborador.corpo as { id: number }[]).map((e) => e.id)).not.toContain(id);
    expect((await api.pedir('GET', `empresas/${id}`, { token: a.colaborador })).status).toBe(403);
    const doAdministrador = await api.pedir('GET', 'empresas', { token: a.administrador });
    expect((doAdministrador.corpo as { id: number }[]).map((e) => e.id)).toContain(id);
  });

  it('um colaborador não cria empresas (403, sem nada na base)', async () => {
    const { nome, nif } = ficticia();
    const resposta = await api.pedir('POST', 'empresas', {
      token: a.colaborador,
      corpo: { nome, nif: nifComDigitoCerto(nif) },
    });
    expect(resposta).toEqual({ status: 403, corpo: SEM_PERMISSAO });
    const linhas = await consultarComoAdmin(
      admin,
      'select id from empresa where gabinete_id = $1 and nome = $2',
      [a.id, nome],
    );
    expect(linhas).toEqual([]);
  });

  it('o NIF com o dígito de controlo errado, com zeros à esquerda, curto, longo ou com letras é recusado', async () => {
    const { nome, nif } = ficticia();
    const valido = nifComDigitoCerto(nif);
    for (const errado of [
      nif,
      // Começado por 0, mesmo com o dígito de controlo certo: nenhum NIF começa por 0.
      nifComDigitoCerto(`0${valido.slice(1)}`),
      `00${valido}`,
      valido.slice(0, 8),
      `${valido}1`,
      `${valido.slice(0, 4)}A${valido.slice(4)}`,
      `${valido.slice(0, 4)}-${valido.slice(4)}`,
      '   ',
    ]) {
      const resposta = await api.pedir('POST', 'empresas', {
        token: a.administrador,
        corpo: { nome, nif: errado },
      });
      expect(resposta.status, errado).toBe(400);
      expect((resposta.corpo as { codigo: string }).codigo, errado).toBe('nif_invalido');
    }
    expect(
      await consultarComoAdmin(
        admin,
        'select id from empresa where gabinete_id = $1 and nome = $2',
        [a.id, nome],
      ),
    ).toEqual([]);
  });

  it('o NIF repetido no mesmo gabinete é recusado (409); noutro gabinete, aceita-se, sem revelar o outro', async () => {
    const { nome, nif } = ficticia();
    const valido = nifComDigitoCerto(nif);
    const primeira = await api.pedir('POST', 'empresas', {
      token: a.administrador,
      corpo: { nome, nif: valido },
    });
    expect(primeira.status).toBe(201);
    const repetida = await api.pedir('POST', 'empresas', {
      token: a.administrador,
      corpo: { nome: `${nome} Dois`, nif: valido },
    });
    expect(repetida).toEqual({
      status: 409,
      corpo: { codigo: 'nif_repetido', mensagem: 'O gabinete já tem uma empresa com este NIF.' },
    });
    const noOutro = await api.pedir('POST', 'empresas', {
      token: b.administrador,
      corpo: { nome, nif: valido },
    });
    expect(noOutro.status).toBe(201);
    // Nada ficou no registo da recusa.
    expect(
      await consultarComoAdmin(
        admin,
        "select id from registo_gabinete where gabinete_id = $1 and acao = 'empresa_criada'",
        [a.id],
      ),
    ).toHaveLength(1);
  });

  it('o nome vazio, só com espaços ou longo demais, e os campos em falta, dão o 400 do contrato', async () => {
    const { nif } = ficticia();
    const valido = nifComDigitoCerto(nif);
    for (const corpo of [
      { nome: '', nif: valido },
      { nome: ' \t ', nif: valido },
      { nome: 'x'.repeat(201), nif: valido },
      { nif: valido },
      { nome: 'Empresa Inventada' },
      { nome: 'Empresa Inventada', nif: 'x'.repeat(21) },
    ]) {
      const resposta = await api.pedir('POST', 'empresas', { token: a.administrador, corpo });
      expect(resposta.status, JSON.stringify(corpo)).toBe(400);
      expect((resposta.corpo as { statusCode: number }).statusCode).toBe(400);
    }
  });
});

describe('GET /api/empresas/{empresaId}', () => {
  it('quem tem acesso vê a empresa', async () => {
    const resposta = await api.pedir('GET', `empresas/${a.empresas[0]}`, { token: a.colaborador });
    expect(resposta.status).toBe(200);
    expect((resposta.corpo as { id: number }).id).toBe(a.empresas[0]);
  });

  it('R3: sem acesso, 403', async () => {
    expect(await api.pedir('GET', `empresas/${a.empresas[1]}`, { token: a.colaborador })).toEqual({
      status: 403,
      corpo: SEM_ACESSO,
    });
  });

  it('R3: a empresa de outro gabinete, 403, também ao administrador', async () => {
    expect(await api.pedir('GET', `empresas/${b.empresas[0]}`, { token: a.administrador })).toEqual(
      { status: 403, corpo: SEM_ACESSO },
    );
  });
});

describe('PATCH /api/empresas/{empresaId}', () => {
  it('muda o nome e o NIF, devolve a empresa como ficou e regista o antes e o depois', async () => {
    const antes = await empresaNaBase(a.empresas[0]);
    const { nome, nif } = ficticia();
    const valido = nifComDigitoCerto(nif);
    const resposta = await api.pedir('PATCH', `empresas/${a.empresas[0]}`, {
      token: a.administrador,
      corpo: { nome, nif: valido },
    });
    expect(resposta).toEqual({ status: 200, corpo: { id: a.empresas[0], nome, nif: valido } });
    expect(await empresaNaBase(a.empresas[0])).toEqual({
      gabinete_id: String(a.id),
      nome,
      nif: valido,
    });
    expect(await registoDaEmpresa(a.empresas[0])).toEqual([
      {
        acao: 'empresa_editada',
        utilizador_id: String(a.administradorId),
        antes: { nome: antes?.['nome'], nif: antes?.['nif'] },
        depois: { nome, nif: valido },
      },
    ]);
  });

  it('só o que muda fica no registo; sem mudança nenhuma, nada', async () => {
    const antes = await empresaNaBase(a.empresas[0]);
    const igual = await api.pedir('PATCH', `empresas/${a.empresas[0]}`, {
      token: a.administrador,
      corpo: { nome: antes?.['nome'] },
    });
    expect(igual.status).toBe(200);
    expect(await registoDaEmpresa(a.empresas[0])).toEqual([]);
    await api.pedir('PATCH', `empresas/${a.empresas[0]}`, {
      token: a.administrador,
      corpo: { nome: 'Nome Novo Inventado', nif: undefined },
    });
    expect(await registoDaEmpresa(a.empresas[0])).toEqual([
      expect.objectContaining({
        antes: { nome: antes?.['nome'] },
        depois: { nome: 'Nome Novo Inventado' },
      }),
    ]);
  });

  it('um colaborador não edita, mesmo uma empresa a que tem acesso (403, nada muda)', async () => {
    const antes = await empresaNaBase(a.empresas[0]);
    const resposta = await api.pedir('PATCH', `empresas/${a.empresas[0]}`, {
      token: a.colaborador,
      corpo: { nome: 'Nome Novo Inventado' },
    });
    expect(resposta).toEqual({ status: 403, corpo: SEM_PERMISSAO });
    expect(await empresaNaBase(a.empresas[0])).toEqual(antes);
  });

  it('R3: o administrador de outro gabinete não edita (403, nada muda)', async () => {
    const antes = await empresaNaBase(a.empresas[0]);
    const resposta = await api.pedir('PATCH', `empresas/${a.empresas[0]}`, {
      token: b.administrador,
      corpo: { nome: 'Nome Novo Inventado' },
    });
    expect(resposta).toEqual({ status: 403, corpo: SEM_ACESSO });
    expect(await empresaNaBase(a.empresas[0])).toEqual(antes);
  });

  it('o NIF inválido (400) ou de outra empresa do gabinete (409) é recusado, e nada muda', async () => {
    const antes = await empresaNaBase(a.empresas[0]);
    const daOutra = await empresaNaBase(a.empresas[1]);
    const invalido = await api.pedir('PATCH', `empresas/${a.empresas[0]}`, {
      token: a.administrador,
      corpo: { nome: 'Nome Novo Inventado', nif: String(antes?.['nif']) },
    });
    expect((invalido.corpo as { codigo: string }).codigo).toBe('nif_invalido');
    // O NIF fictício da outra empresa tem o dígito errado: torna-se válido nas duas.
    const valido = nifComDigitoCerto(String(daOutra?.['nif']));
    await consultarComoAdmin(admin, 'update empresa set nif = $2 where id = $1', [
      a.empresas[1],
      valido,
    ]);
    const repetido = await api.pedir('PATCH', `empresas/${a.empresas[0]}`, {
      token: a.administrador,
      corpo: { nome: 'Nome Novo Inventado', nif: valido },
    });
    expect(repetido.status).toBe(409);
    expect((repetido.corpo as { codigo: string }).codigo).toBe('nif_repetido');
    expect(await empresaNaBase(a.empresas[0])).toEqual(antes);
    expect(await registoDaEmpresa(a.empresas[0])).toEqual([]);
  });

  it('um pedido sem campos dá o 400 do contrato', async () => {
    const resposta = await api.pedir('PATCH', `empresas/${a.empresas[0]}`, {
      token: a.administrador,
      corpo: {},
    });
    expect(resposta.status).toBe(400);
    expect((resposta.corpo as { message: string[] }).message.join(' ')).toContain(
      'indique pelo menos um campo',
    );
  });
});

describe('logs técnicos (ADR-004, secção 4)', () => {
  it('não levam o nome nem o NIF das empresas', async () => {
    const pasta = await mkdtemp(join(tmpdir(), 'bate-certo-empresas-'));
    try {
      const ficheiro = join(pasta, 'api.log');
      const comLogs = await abrirApiDeTeste(inject('pgApp'), {
        logs: { nivel: 'trace', ficheiro },
      });
      const { nome, nif } = ficticia();
      const valido = nifComDigitoCerto(nif);
      try {
        const criada = await comLogs.pedir('POST', 'empresas', {
          token: a.administrador,
          corpo: { nome, nif: valido },
        });
        const { id } = criada.corpo as { id: number };
        const respostas = [
          criada,
          await comLogs.pedir('POST', 'empresas', {
            token: a.administrador,
            corpo: { nome, nif: valido },
          }),
          await comLogs.pedir('POST', 'empresas', { token: a.administrador, corpo: { nome, nif } }),
          await comLogs.pedir('GET', `empresas/${id}`, { token: a.administrador }),
          await comLogs.pedir('GET', 'empresas', { token: a.administrador }),
          await comLogs.pedir('PATCH', `empresas/${id}`, {
            token: a.administrador,
            corpo: { nome: `${nome} Lda` },
          }),
          await comLogs.pedir('GET', `empresas/${valido}`, { token: a.administrador }),
        ];
        expect(respostas.map((r) => r.status)).toEqual([201, 409, 400, 200, 200, 200, 403]);
      } finally {
        await comLogs.fechar();
      }
      const logs = existsSync(ficheiro) ? await readFile(ficheiro, 'utf8') : '';
      expect(logs).toContain('/api/empresas');
      expect(dadosNosLogs(logs, { nifs: [nif, valido], textos: [nome] })).toEqual([]);
    } finally {
      await rm(pasta, { recursive: true, force: true });
    }
  });
});
