// As rotas dos acessos (#52; ADR-003, secção 3; ADR-005, secção 6), de ponta a ponta: a app
// inteira, com o PostgreSQL real e dois gabinetes. Dar e retirar, com os três casos do ADR-005 (o
// normal, sem permissão e outra empresa), o registo (quem, a quem, que empresa) e o efeito logo no
// pedido seguinte de quem ganha ou perde o acesso. Os nomes e os NIFs vêm do gerador de dados
// fictícios.

import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import {
  abrirApiDeTeste,
  abrirSessao,
  criarEmpresa,
  criarGabinete,
  criarPessoa,
  registoSobre,
  type ApiDeTeste,
  type PessoaDeTeste,
} from '../../../testes/api-de-teste.ts';
import { consultarComoAdmin } from '../../../testes/consultar-como-admin.ts';

const admin = inject('pgAdmin');
const [ficticioA, ficticioB] = criarGerador(SEMENTE_DOS_TESTES).gabinetes();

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
  if (ficticio === undefined || empresa === undefined) {
    throw new Error('Falta o gabinete fictício.');
  }
  const id = await criarGabinete(admin, ficticio.nome);
  const administrador = await criarPessoa(admin, id, { papel: 'administrador' });
  const colaborador = await criarPessoa(admin, id, { papel: 'colaborador' });
  return {
    id,
    administrador,
    tokenDoAdministrador: await abrirSessao(admin, administrador.id),
    colaborador,
    tokenDoColaborador: await abrirSessao(admin, colaborador.id),
    empresa: await criarEmpresa(admin, id, empresa),
  };
}

async function acessosDe(utilizadorId: number): Promise<Record<string, unknown>[]> {
  return consultarComoAdmin(
    admin,
    'select empresa_id, dado_por from acesso where utilizador_id = $1 order by empresa_id',
    [utilizadorId],
  );
}

/** O que a pessoa vê da empresa: o estado de GET /api/empresas/{id}. */
async function ve(token: string, empresaId: number): Promise<number> {
  return (await api.pedir('GET', `empresas/${empresaId}`, { token })).status;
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

const caminho = (empresaId: number, utilizadorId: number) =>
  `empresas/${empresaId}/acessos/${utilizadorId}`;

describe('PUT /api/empresas/{empresaId}/acessos/{utilizadorId}', () => {
  it('dá o acesso: a pessoa vê a empresa logo no pedido seguinte, e fica no registo (quem, a quem, que empresa)', async () => {
    expect(await ve(a.tokenDoColaborador, a.empresa)).toBe(403);
    const resposta = await api.pedir('PUT', caminho(a.empresa, a.colaborador.id), {
      token: a.tokenDoAdministrador,
    });
    expect(resposta).toEqual({ status: 204, corpo: undefined });
    expect(await acessosDe(a.colaborador.id)).toEqual([
      { empresa_id: String(a.empresa), dado_por: String(a.administrador.id) },
    ]);
    expect(await ve(a.tokenDoColaborador, a.empresa)).toBe(200);
    expect(await registoSobre(admin, a.colaborador.id)).toEqual([
      {
        acao: 'acesso_dado',
        utilizador_id: String(a.administrador.id),
        antes: null,
        depois: { empresaId: a.empresa },
      },
    ]);
  });

  it('dar outra vez não muda nada nem fica outra vez no registo', async () => {
    const pedido = { token: a.tokenDoAdministrador };
    await api.pedir('PUT', caminho(a.empresa, a.colaborador.id), pedido);
    const outraVez = await api.pedir('PUT', caminho(a.empresa, a.colaborador.id), pedido);
    expect(outraVez.status).toBe(204);
    expect(await acessosDe(a.colaborador.id)).toHaveLength(1);
    expect(await registoSobre(admin, a.colaborador.id)).toHaveLength(1);
  });

  it('um colaborador não dá acessos, nem a si próprio (403, nada muda)', async () => {
    const resposta = await api.pedir('PUT', caminho(a.empresa, a.colaborador.id), {
      token: a.tokenDoColaborador,
    });
    expect(resposta.status).toBe(403);
    expect((resposta.corpo as { codigo: string }).codigo).toBe('sem_permissao');
    expect(await acessosDe(a.colaborador.id)).toEqual([]);
  });

  it('R3: a empresa de outro gabinete é recusada (403), e a pessoa de outro gabinete não existe (404); nada muda', async () => {
    const empresaDeOutro = await api.pedir('PUT', caminho(b.empresa, a.colaborador.id), {
      token: a.tokenDoAdministrador,
    });
    expect(empresaDeOutro.status).toBe(403);
    expect((empresaDeOutro.corpo as { codigo: string }).codigo).toBe('sem_acesso_a_empresa');
    const pessoaDeOutro = await api.pedir('PUT', caminho(a.empresa, b.colaborador.id), {
      token: a.tokenDoAdministrador,
    });
    expect(pessoaDeOutro.status).toBe(404);
    expect((pessoaDeOutro.corpo as { codigo: string }).codigo).toBe('utilizador_desconhecido');
    expect(await acessosDe(a.colaborador.id)).toEqual([]);
    expect(await acessosDe(b.colaborador.id)).toEqual([]);
    expect(await registoSobre(admin, b.colaborador.id)).toEqual([]);
  });

  it('um id estragado da pessoa dá o 400 do contrato', async () => {
    const resposta = await api.pedir('PUT', `empresas/${a.empresa}/acessos/abc`, {
      token: a.tokenDoAdministrador,
    });
    expect(resposta.status).toBe(400);
    expect((resposta.corpo as { statusCode: number }).statusCode).toBe(400);
  });
});

describe('DELETE /api/empresas/{empresaId}/acessos/{utilizadorId}', () => {
  it('retira o acesso: a pessoa deixa de ver a empresa logo no pedido seguinte, sem perder a sessão, e fica no registo', async () => {
    await api.pedir('PUT', caminho(a.empresa, a.colaborador.id), {
      token: a.tokenDoAdministrador,
    });
    expect(await ve(a.tokenDoColaborador, a.empresa)).toBe(200);
    const resposta = await api.pedir('DELETE', caminho(a.empresa, a.colaborador.id), {
      token: a.tokenDoAdministrador,
    });
    expect(resposta).toEqual({ status: 204, corpo: undefined });
    expect(await acessosDe(a.colaborador.id)).toEqual([]);
    expect(await ve(a.tokenDoColaborador, a.empresa)).toBe(403);
    expect((await api.pedir('GET', 'empresas', { token: a.tokenDoColaborador })).corpo).toEqual([]);
    expect((await api.pedir('GET', 'sessao', { token: a.tokenDoColaborador })).status).toBe(200);
    expect((await registoSobre(admin, a.colaborador.id)).map((r) => r.acao)).toEqual([
      'acesso_dado',
      'acesso_retirado',
    ]);
    expect((await registoSobre(admin, a.colaborador.id))[1]).toEqual({
      acao: 'acesso_retirado',
      utilizador_id: String(a.administrador.id),
      antes: null,
      depois: { empresaId: a.empresa },
    });
  });

  it('retirar um acesso que não existe não muda nada nem fica no registo', async () => {
    const resposta = await api.pedir('DELETE', caminho(a.empresa, a.colaborador.id), {
      token: a.tokenDoAdministrador,
    });
    expect(resposta.status).toBe(204);
    expect(await registoSobre(admin, a.colaborador.id)).toEqual([]);
  });

  it('um colaborador não retira acessos (403, nada muda)', async () => {
    await api.pedir('PUT', caminho(a.empresa, a.colaborador.id), {
      token: a.tokenDoAdministrador,
    });
    const resposta = await api.pedir('DELETE', caminho(a.empresa, a.colaborador.id), {
      token: a.tokenDoColaborador,
    });
    expect(resposta.status).toBe(403);
    expect(await acessosDe(a.colaborador.id)).toHaveLength(1);
  });

  it('R3: o administrador de outro gabinete não retira (403), e nada muda', async () => {
    await api.pedir('PUT', caminho(a.empresa, a.colaborador.id), {
      token: a.tokenDoAdministrador,
    });
    const resposta = await api.pedir('DELETE', caminho(a.empresa, a.colaborador.id), {
      token: b.tokenDoAdministrador,
    });
    expect(resposta.status).toBe(403);
    expect((resposta.corpo as { codigo: string }).codigo).toBe('sem_acesso_a_empresa');
    expect(await acessosDe(a.colaborador.id)).toHaveLength(1);
  });
});
