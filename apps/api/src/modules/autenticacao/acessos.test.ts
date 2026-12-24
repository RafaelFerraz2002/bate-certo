// A primeira barreira da separação por empresa, no guard (#52; ADR-003, secções 3 e 4), de ponta a
// ponta: a app inteira, com o PostgreSQL real. As empresas que cada pessoa pode ver, lidas em cada
// pedido; o 403 de uma rota de empresa sem acesso antes de abrir a transação da empresa; as rotas só
// do administrador; e o contexto que o guard dá à transação. Os nomes e os NIFs vêm do gerador de
// dados fictícios.

import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { Controller, Get, Inject } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { BASE_DE_DADOS, type BaseDeDados } from '../../database/index.ts';
import {
  abrirApiDeTeste,
  abrirSessao,
  criarEmpresa,
  criarGabinete,
  criarPessoa,
  darAcesso,
  type ApiDeTeste,
  type PessoaDeTeste,
} from '../../../testes/api-de-teste.ts';
import { consultarComoAdmin } from '../../../testes/consultar-como-admin.ts';
import { EmpresasDoPedido, RotaDeEmpresa, SoAdministrador } from './index.ts';

const admin = inject('pgAdmin');
const [gabineteFicticioA, gabineteFicticioB] = criarGerador(SEMENTE_DOS_TESTES).gabinetes({
  empresasPorGabinete: 3,
});

/** Rotas só para o teste, protegidas pelo mesmo guard global. */
@Controller('teste-acessos')
class ControladorDosAcessos {
  constructor(@Inject(BASE_DE_DADOS) private readonly base: BaseDeDados) {}

  /** Uma rota de empresa: devolve o contexto que a transação recebeu. */
  @Get('empresas/:empresaId/contexto')
  @RotaDeEmpresa()
  contexto(@EmpresasDoPedido() empresas: readonly number[]): Promise<unknown> {
    return this.base.comEmpresas(empresas, async (tx) => {
      const { rows } = await tx.execute<{ empresas: string }>(
        "select current_setting('app.empresas') as empresas",
      );
      return rows[0];
    });
  }

  /** Uma rota sem empresa no caminho: as empresas do pedido são todas as que a pessoa pode ver. */
  @Get('todas')
  todas(@EmpresasDoPedido() empresas: readonly number[]): { empresas: readonly number[] } {
    return { empresas };
  }

  @Get('so-administrador')
  @SoAdministrador()
  soAdministrador(): { ok: true } {
    return { ok: true };
  }
}

interface Gabinete {
  readonly id: number;
  readonly administrador: PessoaDeTeste;
  readonly colaborador: PessoaDeTeste;
  readonly empresas: readonly number[];
}

let api: ApiDeTeste;
let a: Gabinete;
let b: Gabinete;

async function gabinete(ficticio: typeof gabineteFicticioA): Promise<Gabinete> {
  if (ficticio === undefined) throw new Error('Falta um gabinete fictício.');
  const id = await criarGabinete(admin, ficticio.nome);
  const empresas: number[] = [];
  for (const empresa of ficticio.empresas) empresas.push(await criarEmpresa(admin, id, empresa));
  return {
    id,
    administrador: await criarPessoa(admin, id, { papel: 'administrador' }),
    colaborador: await criarPessoa(admin, id, { papel: 'colaborador' }),
    empresas,
  };
}

/** Um colaborador novo do gabinete, com acesso a estas empresas, e o token de uma sessão sua. */
async function colaboradorCom(
  g: Gabinete,
  empresas: readonly number[],
): Promise<{ pessoa: PessoaDeTeste; token: string }> {
  const pessoa = await criarPessoa(admin, g.id, { papel: 'colaborador' });
  for (const empresaId of empresas) {
    await darAcesso(admin, {
      gabineteId: g.id,
      utilizadorId: pessoa.id,
      empresaId,
      dadoPor: g.administrador.id,
    });
  }
  return { pessoa, token: await abrirSessao(admin, pessoa.id) };
}

function empresa(g: Gabinete, indice: number): number {
  const id = g.empresas[indice];
  if (id === undefined) throw new Error(`O gabinete não tem a empresa ${indice}.`);
  return id;
}

beforeAll(async () => {
  a = await gabinete(gabineteFicticioA);
  b = await gabinete(gabineteFicticioB);
  api = await abrirApiDeTeste(inject('pgApp'), { controladores: [ControladorDosAcessos] });
});

afterAll(async () => {
  await api.fechar();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('as empresas do pedido (ADR-003, secção 4)', () => {
  it('R3: um administrador pode ver todas as empresas do seu gabinete, e nenhuma de outro', async () => {
    const token = await abrirSessao(admin, a.administrador.id);
    const resposta = await api.pedir('GET', 'teste-acessos/todas', { token });
    expect(resposta).toEqual({ status: 200, corpo: { empresas: [...a.empresas] } });
  });

  it('R3: um colaborador pode ver só as empresas a que tem acesso, por ordem do id', async () => {
    const { token } = await colaboradorCom(a, [empresa(a, 2), empresa(a, 0)]);
    const resposta = await api.pedir('GET', 'teste-acessos/todas', { token });
    expect(resposta.corpo).toEqual({ empresas: [empresa(a, 0), empresa(a, 2)] });
  });

  it('um colaborador sem acessos tem a lista vazia (e a empresa nova não lhe aparece)', async () => {
    const { token } = await colaboradorCom(a, []);
    expect((await api.pedir('GET', 'teste-acessos/todas', { token })).corpo).toEqual({
      empresas: [],
    });
  });

  it('uma empresa nova só a veem os administradores, até ser atribuída', async () => {
    const { pessoa, token } = await colaboradorCom(a, []);
    const tokenDoAdministrador = await abrirSessao(admin, a.administrador.id);
    // Uma empresa fictícia do outro gabinete, criada (com o mesmo NIF) também neste.
    const ficticia = gabineteFicticioB?.empresas[2];
    if (ficticia === undefined) throw new Error('Falta uma empresa fictícia.');
    const nova = await criarEmpresa(admin, a.id, ficticia);
    const doAdministrador = await api.pedir('GET', 'teste-acessos/todas', {
      token: tokenDoAdministrador,
    });
    expect((doAdministrador.corpo as { empresas: number[] }).empresas).toContain(nova);
    expect((await api.pedir('GET', 'teste-acessos/todas', { token })).corpo).toEqual({
      empresas: [],
    });
    await darAcesso(admin, {
      gabineteId: a.id,
      utilizadorId: pessoa.id,
      empresaId: nova,
      dadoPor: a.administrador.id,
    });
    expect((await api.pedir('GET', 'teste-acessos/todas', { token })).corpo).toEqual({
      empresas: [nova],
    });
  });
});

describe('rotas de empresa (ADR-003, secção 4)', () => {
  it('R3: com acesso à empresa, a transação só tem essa empresa no contexto', async () => {
    const { token } = await colaboradorCom(a, [empresa(a, 0), empresa(a, 1)]);
    const resposta = await api.pedir('GET', `teste-acessos/empresas/${empresa(a, 1)}/contexto`, {
      token,
    });
    expect(resposta).toEqual({ status: 200, corpo: { empresas: `{${empresa(a, 1)}}` } });
  });

  it('R3: sem acesso à empresa, 403 antes de abrir a transação da empresa', async () => {
    const { token } = await colaboradorCom(a, [empresa(a, 0)]);
    const comEmpresas = vi.spyOn(api.app.get<BaseDeDados>(BASE_DE_DADOS), 'comEmpresas');
    const resposta = await api.pedir('GET', `teste-acessos/empresas/${empresa(a, 1)}/contexto`, {
      token,
    });
    expect(resposta).toEqual({
      status: 403,
      corpo: { codigo: 'sem_acesso_a_empresa', mensagem: 'Não tem acesso a esta empresa.' },
    });
    expect(comEmpresas).not.toHaveBeenCalled();
  });

  it('R3: uma empresa de outro gabinete, que não existe ou com um id estragado dá o mesmo 403, também ao administrador', async () => {
    const token = await abrirSessao(admin, a.administrador.id);
    const comEmpresas = vi.spyOn(api.app.get<BaseDeDados>(BASE_DE_DADOS), 'comEmpresas');
    for (const id of [empresa(b, 0), 999_999_999, 0, -1, '01', 'abc', '1e3', '9'.repeat(16)]) {
      const resposta = await api.pedir('GET', `teste-acessos/empresas/${id}/contexto`, { token });
      expect(resposta.status, String(id)).toBe(403);
      expect(resposta.corpo, String(id)).toEqual({
        codigo: 'sem_acesso_a_empresa',
        mensagem: 'Não tem acesso a esta empresa.',
      });
    }
    expect(comEmpresas).not.toHaveBeenCalled();
  });

  it('um colaborador sem empresas recebe 403, sem erro 500 e sem abrir a transação', async () => {
    const { token } = await colaboradorCom(a, []);
    const comEmpresas = vi.spyOn(api.app.get<BaseDeDados>(BASE_DE_DADOS), 'comEmpresas');
    const resposta = await api.pedir('GET', `teste-acessos/empresas/${empresa(a, 0)}/contexto`, {
      token,
    });
    expect(resposta.status).toBe(403);
    expect(comEmpresas).not.toHaveBeenCalled();
  });

  it('o acesso retirado a meio da sessão vale logo no pedido seguinte', async () => {
    const { pessoa, token } = await colaboradorCom(a, [empresa(a, 0)]);
    const caminho = `teste-acessos/empresas/${empresa(a, 0)}/contexto`;
    expect((await api.pedir('GET', caminho, { token })).status).toBe(200);
    await consultarComoAdmin(admin, 'delete from acesso where utilizador_id = $1', [pessoa.id]);
    expect((await api.pedir('GET', caminho, { token })).status).toBe(403);
  });

  it('sem sessão, 401 (e não 403)', async () => {
    const resposta = await api.pedir('GET', `teste-acessos/empresas/${empresa(a, 0)}/contexto`);
    expect(resposta.status).toBe(401);
  });
});

describe('rotas só do administrador', () => {
  it('o administrador passa; um colaborador recebe 403', async () => {
    const tokenDoAdministrador = await abrirSessao(admin, a.administrador.id);
    const tokenDoColaborador = await abrirSessao(admin, a.colaborador.id);
    expect(
      await api.pedir('GET', 'teste-acessos/so-administrador', { token: tokenDoAdministrador }),
    ).toEqual({ status: 200, corpo: { ok: true } });
    expect(
      await api.pedir('GET', 'teste-acessos/so-administrador', { token: tokenDoColaborador }),
    ).toEqual({
      status: 403,
      corpo: {
        codigo: 'sem_permissao',
        mensagem: 'Só um administrador do gabinete pode fazer isto.',
      },
    });
  });

  it('o papel conta no pedido: quem deixa de ser administrador perde logo as rotas e as empresas', async () => {
    const pessoa = await criarPessoa(admin, a.id, { papel: 'administrador' });
    const token = await abrirSessao(admin, pessoa.id);
    expect((await api.pedir('GET', 'teste-acessos/so-administrador', { token })).status).toBe(200);
    await consultarComoAdmin(admin, "update utilizador set papel = 'colaborador' where id = $1", [
      pessoa.id,
    ]);
    expect((await api.pedir('GET', 'teste-acessos/so-administrador', { token })).status).toBe(403);
    expect((await api.pedir('GET', 'teste-acessos/todas', { token })).corpo).toEqual({
      empresas: [],
    });
  });

  it('com a password temporária, nem o administrador passa (403 da password, antes do papel)', async () => {
    const pessoa = await criarPessoa(admin, a.id, { papel: 'administrador' });
    await consultarComoAdmin(
      admin,
      'update utilizador set password_temporaria = true where id = $1',
      [pessoa.id],
    );
    const token = await abrirSessao(admin, pessoa.id);
    const resposta = await api.pedir('GET', 'teste-acessos/so-administrador', { token });
    expect(resposta.status).toBe(403);
    expect((resposta.corpo as { codigo: string }).codigo).toBe('password_temporaria');
  });
});
