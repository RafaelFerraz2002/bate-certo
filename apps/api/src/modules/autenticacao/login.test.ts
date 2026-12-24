// O login de ponta a ponta (#51; ADR-004, secções 1, 3 e 9): a app inteira a escutar numa porta, com
// o PostgreSQL real. Entrar, quem sou, sair, mudar a password, a espera depois de falhas, as sessões
// que acabam, o guard global e o registo do gabinete. O relógio é falso (só o `Date`): os testes
// andam no tempo sem esperar. Os nomes, as passwords e os gabinetes são inventados.

import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COMPRIMENTO_MAXIMO_DA_PASSWORD, pedidoInvalido } from '@bate-certo/contratos';
import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { Controller, Get, Module, type INestApplication } from '@nestjs/common';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';
import { AppModule } from '../../app.module.ts';
import { criarApp } from '../../app.ts';
import type { Configuracao } from '../../config/index.ts';
import { comClienteComoAdmin, consultarComoAdmin } from '../../../testes/consultar-como-admin.ts';
import { dadosNosLogs } from '../../../testes/dados-nos-logs.ts';
import { urlDaBaseDeTeste } from '../../../testes/url-da-base.ts';
import { calcularHash, confirmarPassword } from './passwords/hash.ts';

// Conta as vezes que se confirma uma password (o trabalho de um hash), sem mudar o que faz.
vi.mock('./passwords/hash.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('./passwords/hash.ts')>();
  return { ...real, confirmarPassword: vi.fn(real.confirmarPassword) };
});

const admin = inject('pgAdmin');
const [gabineteFicticio] = criarGerador(SEMENTE_DOS_TESTES).gabinetes();

// Passwords inventadas para os testes.
const JSON_MAL_FORMADO = 'O JSON do pedido está mal formado.';
const PASSWORD = 'oliveira-torta-no-quintal';
const NOVA = 'amendoeira-em-flor-no-algarve';
const CONHECIDA = '1q2w3e4r5t6y7u8i9o0p';

const SEGUNDO = 1000;
const MINUTO = 60 * SEGUNDO;
const HORA = 60 * MINUTO;
const INICIO = new Date('2031-06-02T08:00:00.000Z').getTime();

/** Uma rota qualquer da API, sem nada de especial: o guard global protege-a. */
@Controller('teste-protegida')
class ControladorProtegido {
  @Get()
  ver(): { ok: true } {
    return { ok: true };
  }
}

function configuracao(logs: Configuracao['logs'] = { nivel: 'silent' }): Configuracao {
  return { baseDeDados: urlDaBaseDeTeste(inject('pgApp')), porta: 0, endereco: '127.0.0.1', logs };
}

async function abrirApp(config: Configuracao): Promise<{ app: INestApplication; url: string }> {
  @Module({})
  class RaizDoTeste {}
  const app = await criarApp(config, {
    module: RaizDoTeste,
    imports: [AppModule.com(config)],
    controllers: [ControladorProtegido],
  });
  try {
    await app.listen(0, '127.0.0.1');
    return { app, url: await app.getUrl() };
  } catch (erro) {
    await app.close();
    throw erro;
  }
}

let app: INestApplication;
let endereco: string;
let gabineteId: number;
let hashDaPassword: string;

beforeAll(async () => {
  hashDaPassword = await calcularHash(PASSWORD);
  const [linha] = await consultarComoAdmin<{ id: string }>(
    admin,
    'insert into gabinete (nome) values ($1) returning id',
    [gabineteFicticio?.nome],
  );
  gabineteId = Number.parseInt(linha?.id ?? '', 10);
  ({ app, url: endereco } = await abrirApp(configuracao()));
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(INICIO);
  vi.mocked(confirmarPassword).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Anda o relógio falso até `INICIO + ms`. */
function aos(ms: number): void {
  vi.setSystemTime(INICIO + ms);
}

interface Pessoa {
  readonly id: number;
  readonly nomeUtilizador: string;
}

/** Uma pessoa nova, com a PASSWORD, já mudada (não temporária), a não ser que se peça. */
async function criarPessoa(
  opcoes: { temporaria?: boolean; ativo?: boolean; papel?: string } = {},
): Promise<Pessoa> {
  const nomeUtilizador = `pessoa.${randomBytes(4).toString('hex')}`;
  const [linha] = await consultarComoAdmin<{ id: string }>(
    admin,
    `insert into utilizador
       (gabinete_id, nome, nome_utilizador, hash_password, papel, password_temporaria, ativo)
     values ($1, 'Pessoa Inventada', $2, $3, $4, $5, $6) returning id`,
    [
      gabineteId,
      nomeUtilizador,
      hashDaPassword,
      opcoes.papel ?? 'colaborador',
      opcoes.temporaria ?? false,
      opcoes.ativo ?? true,
    ],
  );
  return { id: Number.parseInt(linha?.id ?? '', 10), nomeUtilizador };
}

interface Resposta {
  readonly status: number;
  readonly corpo: unknown;
  readonly cookies: string[];
}

async function pedir(
  metodo: string,
  caminho: string,
  opcoes: { token?: string; corpo?: unknown; base?: string } = {},
): Promise<Resposta> {
  const cabecalhos: Record<string, string> = {};
  if (opcoes.token !== undefined) cabecalhos['cookie'] = `bate_certo_sessao=${opcoes.token}`;
  if (opcoes.corpo !== undefined) cabecalhos['content-type'] = 'application/json';
  const resposta = await fetch(`${opcoes.base ?? endereco}/api/${caminho}`, {
    method: metodo,
    headers: cabecalhos,
    ...(opcoes.corpo === undefined ? {} : { body: JSON.stringify(opcoes.corpo) }),
  });
  const texto = await resposta.text();
  return {
    status: resposta.status,
    corpo: texto === '' ? undefined : (JSON.parse(texto) as unknown),
    cookies: resposta.headers.getSetCookie(),
  };
}

function entrar(nomeUtilizador: string, password = PASSWORD): Promise<Resposta> {
  return pedir('POST', 'sessao', { corpo: { nomeUtilizador, password } });
}

/** O token do Set-Cookie de uma entrada bem-sucedida. */
function tokenDe(resposta: Resposta): string {
  const token = /^bate_certo_sessao=([^;]+)/.exec(resposta.cookies[0] ?? '')?.[1];
  if (token === undefined) throw new Error(`Sem cookie da sessão (estado ${resposta.status}).`);
  return token;
}

async function entrarComToken(pessoa: Pessoa, password = PASSWORD): Promise<string> {
  const resposta = await entrar(pessoa.nomeUtilizador, password);
  expect(resposta.status).toBe(201);
  return tokenDe(resposta);
}

async function falhas(pessoa: Pessoa): Promise<number> {
  const [linha] = await consultarComoAdmin<{ falhas_seguidas: number }>(
    admin,
    'select falhas_seguidas from utilizador where id = $1',
    [pessoa.id],
  );
  return linha?.falhas_seguidas ?? Number.NaN;
}

/** O registo do gabinete sobre a pessoa (como quem fez ou como objeto), pela ordem. */
async function registoDe(
  pessoa: Pessoa,
): Promise<
  { acao: string; utilizador_id: string | null; objeto_tipo: string | null; depois: unknown }[]
> {
  return consultarComoAdmin(
    admin,
    `select acao, utilizador_id, objeto_tipo, depois from registo_gabinete
     where utilizador_id = $1 or (objeto_tipo = 'utilizador' and objeto_id = $1)
     order by id`,
    [pessoa.id],
  );
}

const RECUSA_DE_ENTRADA = {
  codigo: 'credenciais_invalidas',
  mensagem: expect.stringContaining('Não foi possível entrar') as unknown,
};

describe('entrar (POST /api/sessao)', () => {
  it('com a password certa: 201, a pessoa e o cookie HttpOnly, Secure e SameSite=Strict, só para /api', async () => {
    const pessoa = await criarPessoa();
    const resposta = await entrar(pessoa.nomeUtilizador);

    expect(resposta.status).toBe(201);
    expect(resposta.corpo).toEqual({
      utilizador: {
        id: pessoa.id,
        nome: 'Pessoa Inventada',
        nomeUtilizador: pessoa.nomeUtilizador,
        papel: 'colaborador',
      },
      passwordTemporaria: false,
    });
    expect(resposta.cookies).toHaveLength(1);
    const cookie = resposta.cookies[0] ?? '';
    const atributos = cookie.split('; ').slice(1);
    expect(atributos.sort()).toEqual(['HttpOnly', 'Path=/api', 'SameSite=Strict', 'Secure']);
    const token = tokenDe(resposta);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(resposta.corpo)).not.toContain(token);
  });

  it('guarda só o SHA-256 do token, e a entrada fica no registo do gabinete', async () => {
    const pessoa = await criarPessoa();
    const token = await entrarComToken(pessoa);
    const sessoes = await consultarComoAdmin<{ token_hash: string; criada_em: Date }>(
      admin,
      'select token_hash, criada_em from sessao where utilizador_id = $1',
      [pessoa.id],
    );
    expect(sessoes).toEqual([
      { token_hash: createHash('sha256').update(token).digest('hex'), criada_em: new Date(INICIO) },
    ]);
    expect(await registoDe(pessoa)).toEqual([
      { acao: 'entrada', utilizador_id: String(pessoa.id), objeto_tipo: 'sessao', depois: null },
    ]);
  });

  it('ADR-004, secção 9: password errada recusada, conta como falha e fica no registo', async () => {
    const pessoa = await criarPessoa();
    const resposta = await entrar(pessoa.nomeUtilizador, 'nao-e-esta-a-password-certa');
    expect(resposta.status).toBe(401);
    expect(resposta.corpo).toEqual(RECUSA_DE_ENTRADA);
    expect(resposta.cookies).toEqual([]);
    expect(await falhas(pessoa)).toBe(1);
    expect(await registoDe(pessoa)).toEqual([
      {
        acao: 'entrada_falhada',
        utilizador_id: null,
        objeto_tipo: 'utilizador',
        depois: { motivo: 'password_errada' },
      },
    ]);
  });

  it('uma conta inexistente, desativada ou com a password errada dão a mesma resposta e o mesmo trabalho (um hash)', async () => {
    const certa = await criarPessoa();
    const desativada = await criarPessoa({ ativo: false });
    const tentativas = [
      () => entrar(`ninguem.${randomBytes(4).toString('hex')}`),
      () => entrar(desativada.nomeUtilizador),
      () => entrar(certa.nomeUtilizador, 'nao-e-esta-a-password-certa'),
    ];
    const respostas: Resposta[] = [];
    for (const tentativa of tentativas) {
      vi.mocked(confirmarPassword).mockClear();
      respostas.push(await tentativa());
      // Cada pedido confirma uma password, nem mais nem menos.
      expect(vi.mocked(confirmarPassword)).toHaveBeenCalledTimes(1);
    }
    for (const resposta of respostas) {
      expect({ status: resposta.status, corpo: resposta.corpo, cookies: resposta.cookies }).toEqual(
        {
          status: 401,
          corpo: RECUSA_DE_ENTRADA,
          cookies: [],
        },
      );
    }
    expect(await registoDe(desativada)).toEqual([
      expect.objectContaining({ acao: 'entrada_falhada', depois: { motivo: 'conta_desativada' } }),
    ]);
  });

  it('só aceita JSON: um formulário de outro site não entra (login CSRF)', async () => {
    const pessoa = await criarPessoa();
    // Um formulário HTML de outro site só manda estes tipos sem pedir licença ao browser (CORS).
    for (const [tipo, corpo] of [
      [
        'application/x-www-form-urlencoded',
        new URLSearchParams({ nomeUtilizador: pessoa.nomeUtilizador, password: PASSWORD }),
      ],
      ['text/plain', JSON.stringify({ nomeUtilizador: pessoa.nomeUtilizador, password: PASSWORD })],
    ] as const) {
      const resposta = await fetch(`${endereco}/api/sessao`, {
        method: 'POST',
        headers: { 'content-type': tipo },
        body: corpo,
      });
      expect([tipo, resposta.status, resposta.headers.getSetCookie()]).toEqual([tipo, 400, []]);
    }
    expect(vi.mocked(confirmarPassword)).not.toHaveBeenCalled();
  });

  it('o nome de utilizador não se corta nem muda de forma: com espaços ou maiúsculas é outro', async () => {
    const pessoa = await criarPessoa();
    for (const nome of [` ${pessoa.nomeUtilizador} `, pessoa.nomeUtilizador.toUpperCase()]) {
      expect((await entrar(nome)).status).toBe(401);
    }
  });

  it('um pedido sem os campos, com texto vazio ou com uma password enorme é recusado antes do hash', async () => {
    const pessoa = await criarPessoa();
    for (const corpo of [
      {},
      { nomeUtilizador: pessoa.nomeUtilizador },
      { nomeUtilizador: '', password: PASSWORD },
      { nomeUtilizador: pessoa.nomeUtilizador, password: '' },
      {
        nomeUtilizador: pessoa.nomeUtilizador,
        password: 'a'.repeat(COMPRIMENTO_MAXIMO_DA_PASSWORD + 1),
      },
      { nomeUtilizador: pessoa.nomeUtilizador, password: 12_345 },
    ]) {
      const resposta = await pedir('POST', 'sessao', { corpo });
      expect(resposta.status).toBe(400);
      // O corpo é o do contrato documentado para o 400 (o do Nest), e não uma recusa da sessão.
      expect(pedidoInvalido.safeParse(resposta.corpo).success, JSON.stringify(resposta.corpo)).toBe(
        true,
      );
    }
    expect(vi.mocked(confirmarPassword)).not.toHaveBeenCalled();
    expect(await falhas(pessoa)).toBe(0);
  });

  it('um JSON mal formado também dá o 400 do contrato, sem repetir o que veio (a password)', async () => {
    for (const body of ['{', `{"password":${PASSWORD}}`]) {
      const resposta = await fetch(`${endereco}/api/sessao`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      });
      expect(resposta.status).toBe(400);
      expect(pedidoInvalido.parse(await resposta.json()).message).toEqual([JSON_MAL_FORMADO]);
    }
  });
});

describe('mudanças na conta durante o hash (entre a confirmação e a sessão)', () => {
  /** Na próxima confirmação de password, corre `durante` antes do hash verdadeiro. */
  async function duranteOHash(durante: () => Promise<unknown>): Promise<void> {
    const real = await vi.importActual<typeof import('./passwords/hash.ts')>('./passwords/hash.ts');
    vi.mocked(confirmarPassword).mockImplementationOnce(async (password, guardado) => {
      await durante();
      return real.confirmarPassword(password, guardado);
    });
  }

  it('a password mudada a meio: a antiga já não abre sessão', async () => {
    const pessoa = await criarPessoa();
    const outroHash = await calcularHash(NOVA);
    await duranteOHash(() =>
      consultarComoAdmin(admin, 'update utilizador set hash_password = $2 where id = $1', [
        pessoa.id,
        outroHash,
      ]),
    );
    const resposta = await entrar(pessoa.nomeUtilizador);
    expect([resposta.status, resposta.corpo, resposta.cookies]).toEqual([
      401,
      RECUSA_DE_ENTRADA,
      [],
    ]);
    expect(
      await consultarComoAdmin(admin, 'select id from sessao where utilizador_id = $1', [
        pessoa.id,
      ]),
    ).toEqual([]);
  });

  it('a conta desativada a meio: não abre sessão', async () => {
    const pessoa = await criarPessoa();
    await duranteOHash(() =>
      consultarComoAdmin(admin, 'update utilizador set ativo = false where id = $1', [pessoa.id]),
    );
    expect((await entrar(pessoa.nomeUtilizador)).status).toBe(401);
  });

  it('a password mudada a meio de outra mudança: a segunda é recusada', async () => {
    const pessoa = await criarPessoa();
    const token = await entrarComToken(pessoa);
    const outroHash = await calcularHash('outra-password-mudada-noutro-sitio');
    await duranteOHash(() =>
      consultarComoAdmin(admin, 'update utilizador set hash_password = $2 where id = $1', [
        pessoa.id,
        outroHash,
      ]),
    );
    const resposta = await pedir('POST', 'sessao/password', {
      token,
      corpo: { passwordAtual: PASSWORD, passwordNova: NOVA },
    });
    expect(resposta.status).toBe(403);
    expect((await entrar(pessoa.nomeUtilizador, NOVA)).status).toBe(401);
  });

  it('a conta desativada e ativada outra vez a meio de uma mudança: a sessão que pediu acabou, e nada muda', async () => {
    const pessoa = await criarPessoa();
    const token = await entrarComToken(pessoa);
    // O que a gestão do gabinete faz (#52): desativar apaga as sessões, e voltar a ativar não as traz.
    await duranteOHash(async () => {
      await consultarComoAdmin(admin, 'update utilizador set ativo = false where id = $1', [
        pessoa.id,
      ]);
      await consultarComoAdmin(admin, 'delete from sessao where utilizador_id = $1', [pessoa.id]);
      await consultarComoAdmin(admin, 'update utilizador set ativo = true where id = $1', [
        pessoa.id,
      ]);
    });
    const resposta = await pedir('POST', 'sessao/password', {
      token,
      corpo: { passwordAtual: PASSWORD, passwordNova: NOVA },
    });
    expect([resposta.status, resposta.corpo]).toEqual([
      401,
      expect.objectContaining({ codigo: 'sem_sessao' }),
    ]);
    expect((await entrar(pessoa.nomeUtilizador, NOVA)).status).toBe(401);
    expect((await entrar(pessoa.nomeUtilizador)).status).toBe(201);
  });
});

describe('espera depois de falhas (ADR-004, secção 9: espera crescente)', () => {
  it('a partir da 5.ª falha espera 1 s, depois 2 s…; à espera, nem a password certa entra', async () => {
    const pessoa = await criarPessoa();
    const errada = 'nao-e-esta-a-password-certa';
    for (let i = 0; i < 5; i += 1)
      expect((await entrar(pessoa.nomeUtilizador, errada)).status).toBe(401);
    expect(await falhas(pessoa)).toBe(5);

    // À espera de 1 s: a password certa é recusada sem contar como falha.
    aos(SEGUNDO - 1);
    expect((await entrar(pessoa.nomeUtilizador)).corpo).toEqual(RECUSA_DE_ENTRADA);
    expect(await falhas(pessoa)).toBe(5);
    expect((await registoDe(pessoa)).at(-1)).toMatchObject({ depois: { motivo: 'em_espera' } });

    // Passou 1 s: aceita outra tentativa. Errada: a 6.ª falha, agora com 2 s de espera.
    aos(SEGUNDO);
    expect((await entrar(pessoa.nomeUtilizador, errada)).status).toBe(401);
    expect(await falhas(pessoa)).toBe(6);
    aos(3 * SEGUNDO - 1);
    expect((await entrar(pessoa.nomeUtilizador)).status).toBe(401);

    // No instante exato dos 2 s, a password certa entra e a contagem volta a zero.
    aos(3 * SEGUNDO);
    expect((await entrar(pessoa.nomeUtilizador)).status).toBe(201);
    expect(await falhas(pessoa)).toBe(0);
  });

  it('com uma contagem enorme, a espera fica no teto de 15 minutos e a contagem não rebenta', async () => {
    const pessoa = await criarPessoa();
    await consultarComoAdmin(
      admin,
      'update utilizador set falhas_seguidas = 2147483647, ultima_falha = $2 where id = $1',
      [pessoa.id, new Date(INICIO)],
    );
    aos(15 * MINUTO - 1);
    expect((await entrar(pessoa.nomeUtilizador)).status).toBe(401);
    aos(15 * MINUTO);
    expect((await entrar(pessoa.nomeUtilizador, 'nao-e-esta-a-password-certa')).status).toBe(401);
    expect(await falhas(pessoa)).toBe(2_147_483_647);
    aos(30 * MINUTO);
    expect((await entrar(pessoa.nomeUtilizador)).status).toBe(201);
    expect(await falhas(pessoa)).toBe(0);
  });

  it('com o relógio para trás (a última falha no futuro), a conta não fica presa', async () => {
    const pessoa = await criarPessoa();
    await consultarComoAdmin(
      admin,
      'update utilizador set falhas_seguidas = 20, ultima_falha = $2 where id = $1',
      [pessoa.id, new Date(INICIO + HORA)],
    );
    expect((await entrar(pessoa.nomeUtilizador)).status).toBe(201);
  });

  it('a espera é por conta: as falhas de uma pessoa não fazem esperar outra', async () => {
    const [ana, rui] = [await criarPessoa(), await criarPessoa()];
    for (let i = 0; i < 6; i += 1) await entrar(ana.nomeUtilizador, 'nao-e-esta-a-password-certa');
    expect((await entrar(rui.nomeUtilizador)).status).toBe(201);
  });

  it('tentativas ao mesmo tempo na mesma conta não passam todas pela espera', async () => {
    const pessoa = await criarPessoa();
    const errada = 'nao-e-esta-a-password-certa';
    for (let i = 0; i < 5; i += 1) await entrar(pessoa.nomeUtilizador, errada);
    aos(SEGUNDO);
    vi.mocked(confirmarPassword).mockClear();
    await Promise.all(Array.from({ length: 4 }, () => entrar(pessoa.nomeUtilizador, errada)));
    // Só uma chegou a contar (a 6.ª falha); as outras encontraram a conta já à espera.
    expect(await falhas(pessoa)).toBe(6);
    const motivos = (await registoDe(pessoa))
      .slice(-4)
      .map((r) => (r.depois as { motivo: string }).motivo)
      .sort();
    expect(motivos).toEqual(['em_espera', 'em_espera', 'em_espera', 'password_errada']);
  });

  it('uma tentativa que esperou pelo trinco conta a espera com a hora depois de o obter', async () => {
    // A tentativa chega às 0 ms e fica à espera da conta, trancada por outra transação; essa outra
    // regista a 5.ª falha às 500 ms e solta-a às 600 ms. A espera de 1 s conta a partir dos 500 ms.
    const pessoa = await criarPessoa();
    const resposta = await comClienteComoAdmin(admin, async (cliente) => {
      await cliente.query('begin');
      await cliente.query('select 1 from utilizador where id = $1 for update', [pessoa.id]);
      const pedido = entrar(pessoa.nomeUtilizador);
      await new Promise((resolver) => setTimeout(resolver, 300));
      await cliente.query(
        'update utilizador set falhas_seguidas = 5, ultima_falha = $2 where id = $1',
        [pessoa.id, new Date(INICIO + 500)],
      );
      aos(600);
      await cliente.query('commit');
      return pedido;
    });
    expect([resposta.status, resposta.corpo]).toEqual([401, RECUSA_DE_ENTRADA]);
    expect((await registoDe(pessoa)).at(-1)).toMatchObject({ depois: { motivo: 'em_espera' } });
  });
});

describe('a sessão de cada pedido (GET /api/sessao e o guard)', () => {
  it('com o cookie, quem sou; sem cookie, com um token que não existe ou estragado, 401', async () => {
    const pessoa = await criarPessoa({ papel: 'administrador' });
    const token = await entrarComToken(pessoa);
    const quem = await pedir('GET', 'sessao', { token });
    expect(quem.status).toBe(200);
    expect(quem.corpo).toMatchObject({ utilizador: { id: pessoa.id, papel: 'administrador' } });

    const semSessao = { codigo: 'sem_sessao', mensagem: expect.any(String) as unknown };
    for (const outro of [undefined, randomBytes(32).toString('base64url'), `${token}x`, '']) {
      const resposta = await pedir('GET', 'sessao', outro === undefined ? {} : { token: outro });
      expect([resposta.status, resposta.corpo]).toEqual([401, semSessao]);
    }
  });

  it('uma rota qualquer da API precisa de sessão; a saúde do servidor não', async () => {
    expect((await pedir('GET', 'teste-protegida')).status).toBe(401);
    expect((await pedir('GET', 'saude')).status).toBe(200);
    const token = await entrarComToken(await criarPessoa());
    expect((await pedir('GET', 'teste-protegida', { token })).corpo).toEqual({ ok: true });
  });

  it('ADR-004, secção 9: sessão expirada recusada, ao fim de 30 minutos sem atividade', async () => {
    const pessoa = await criarPessoa();
    const token = await entrarComToken(pessoa);
    aos(30 * MINUTO - 1);
    expect((await pedir('GET', 'sessao', { token })).status).toBe(200);
    // O pedido renovou a atividade: os 30 minutos contam dali.
    aos(60 * MINUTO - 2);
    expect((await pedir('GET', 'sessao', { token })).status).toBe(200);
    aos(90 * MINUTO - 2);
    expect((await pedir('GET', 'sessao', { token })).status).toBe(401);
    // A sessão acabada apagou-se, e voltar no tempo não a traz de volta.
    aos(0);
    expect((await pedir('GET', 'sessao', { token })).status).toBe(401);
    expect(
      await consultarComoAdmin(admin, 'select id from sessao where utilizador_id = $1', [
        pessoa.id,
      ]),
    ).toEqual([]);
  });

  it('ADR-004, secção 9: sessão expirada recusada, no instante exato das 8 horas, mesmo com atividade', async () => {
    const token = await entrarComToken(await criarPessoa());
    for (let minuto = 20; minuto < 8 * 60; minuto += 20) {
      aos(minuto * MINUTO);
      expect((await pedir('GET', 'sessao', { token })).status).toBe(200);
    }
    aos(8 * HORA - 1);
    expect((await pedir('GET', 'sessao', { token })).status).toBe(200);
    aos(8 * HORA);
    expect((await pedir('GET', 'sessao', { token })).status).toBe(401);
  });

  it('com o relógio para trás de antes da entrada, a sessão é recusada', async () => {
    const token = await entrarComToken(await criarPessoa());
    aos(-1);
    expect((await pedir('GET', 'sessao', { token })).status).toBe(401);
  });

  it('uma pessoa desativada perde a sessão no pedido seguinte', async () => {
    const pessoa = await criarPessoa();
    const token = await entrarComToken(pessoa);
    await consultarComoAdmin(admin, 'update utilizador set ativo = false where id = $1', [
      pessoa.id,
    ]);
    expect((await pedir('GET', 'sessao', { token })).status).toBe(401);
  });

  it('entrar de novo, depois de sessões acabadas, apaga-as', async () => {
    const pessoa = await criarPessoa();
    await entrarComToken(pessoa);
    aos(HORA);
    await entrarComToken(pessoa);
    const sessoes = await consultarComoAdmin(
      admin,
      'select criada_em from sessao where utilizador_id = $1',
      [pessoa.id],
    );
    expect(sessoes).toEqual([{ criada_em: new Date(INICIO + HORA) }]);
  });
});

describe('sair (DELETE /api/sessao)', () => {
  it('ADR-004, secção 9: sair invalida a sessão no servidor, apaga o cookie e fica no registo', async () => {
    const pessoa = await criarPessoa();
    const token = await entrarComToken(pessoa);
    const outra = await entrarComToken(pessoa);

    const saida = await pedir('DELETE', 'sessao', { token });
    expect(saida.status).toBe(204);
    expect(saida.cookies).toHaveLength(1);
    expect(saida.cookies[0]).toMatch(/^bate_certo_sessao=;/);
    expect(saida.cookies[0]).toContain('Expires=Thu, 01 Jan 1970');

    expect((await pedir('GET', 'sessao', { token })).status).toBe(401);
    expect((await pedir('DELETE', 'sessao', { token })).status).toBe(401);
    // Só essa: a outra sessão da pessoa continua.
    expect((await pedir('GET', 'sessao', { token: outra })).status).toBe(200);
    expect((await registoDe(pessoa)).map((r) => r.acao)).toEqual(['entrada', 'entrada', 'saida']);
  });
});

describe('password temporária', () => {
  it('só deixa mudar a password, sair e ver quem sou; depois de mudar, entra em tudo', async () => {
    const pessoa = await criarPessoa({ temporaria: true });
    const resposta = await entrar(pessoa.nomeUtilizador);
    expect(resposta.corpo).toMatchObject({ passwordTemporaria: true });
    const token = tokenDe(resposta);

    expect((await pedir('GET', 'sessao', { token })).status).toBe(200);
    const bloqueada = await pedir('GET', 'teste-protegida', { token });
    expect([bloqueada.status, bloqueada.corpo]).toEqual([
      403,
      { codigo: 'password_temporaria', mensagem: expect.any(String) as unknown },
    ]);

    const mudar = await pedir('POST', 'sessao/password', {
      token,
      corpo: { passwordAtual: PASSWORD, passwordNova: NOVA },
    });
    expect(mudar.status).toBe(204);
    expect((await pedir('GET', 'teste-protegida', { token })).status).toBe(200);
    expect((await pedir('GET', 'sessao', { token })).corpo).toMatchObject({
      passwordTemporaria: false,
    });
  });

  it('com a password temporária, também se pode sair', async () => {
    const token = await entrarComToken(await criarPessoa({ temporaria: true }));
    expect((await pedir('DELETE', 'sessao', { token })).status).toBe(204);
  });
});

describe('mudar a password (POST /api/sessao/password)', () => {
  it('recusa a password nova curta, só com espaços, conhecida ou igual à atual, sem mudar nada', async () => {
    const pessoa = await criarPessoa();
    const token = await entrarComToken(pessoa);
    const casos = [
      ['curta-demais', 'password_curta'],
      [' '.repeat(15), 'password_so_espacos'],
      [CONHECIDA, 'password_conhecida'],
      [PASSWORD, 'password_igual'],
      // A mesma password noutra forma Unicode (NFKC) também é a mesma.
      [PASSWORD.normalize('NFKC').replace('o', 'ｏ'), 'password_igual'],
    ] as const;
    for (const [passwordNova, codigo] of casos) {
      const resposta = await pedir('POST', 'sessao/password', {
        token,
        corpo: { passwordAtual: PASSWORD, passwordNova },
      });
      expect([resposta.status, resposta.corpo]).toEqual([
        400,
        { codigo, mensagem: expect.any(String) as unknown },
      ]);
    }
    // Acima do máximo do contrato, nem chega às regras: o 400 é o de um pedido inválido.
    const longa = await pedir('POST', 'sessao/password', {
      token,
      corpo: {
        passwordAtual: PASSWORD,
        passwordNova: 'a'.repeat(COMPRIMENTO_MAXIMO_DA_PASSWORD + 1),
      },
    });
    expect(longa.status).toBe(400);
    expect(pedidoInvalido.safeParse(longa.corpo).success, JSON.stringify(longa.corpo)).toBe(true);
    expect(vi.mocked(confirmarPassword)).toHaveBeenCalledTimes(1); // só o de entrar
    expect((await entrar(pessoa.nomeUtilizador)).status).toBe(201);
  });

  it('com a password atual errada: 403, conta como falha e fica no registo', async () => {
    const pessoa = await criarPessoa();
    const token = await entrarComToken(pessoa);
    const resposta = await pedir('POST', 'sessao/password', {
      token,
      corpo: { passwordAtual: 'nao-e-esta-a-password-certa', passwordNova: NOVA },
    });
    expect([resposta.status, resposta.corpo]).toEqual([
      403,
      { codigo: 'password_atual_errada', mensagem: expect.any(String) as unknown },
    ]);
    expect(await falhas(pessoa)).toBe(1);
    expect((await registoDe(pessoa)).at(-1)).toEqual({
      acao: 'mudanca_de_password_falhada',
      utilizador_id: String(pessoa.id),
      objeto_tipo: 'utilizador',
      depois: { motivo: 'password_errada' },
    });
  });

  it('muda: as outras sessões terminam, esta continua, só a nova password serve e fica no registo', async () => {
    const pessoa = await criarPessoa();
    const esta = await entrarComToken(pessoa);
    const outra = await entrarComToken(pessoa);

    const resposta = await pedir('POST', 'sessao/password', {
      token: esta,
      corpo: { passwordAtual: PASSWORD, passwordNova: NOVA },
    });
    expect(resposta.status).toBe(204);
    expect((await pedir('GET', 'sessao', { token: esta })).status).toBe(200);
    expect((await pedir('GET', 'sessao', { token: outra })).status).toBe(401);
    expect((await entrar(pessoa.nomeUtilizador)).status).toBe(401);
    expect((await entrar(pessoa.nomeUtilizador, NOVA)).status).toBe(201);

    const mudanca = (await registoDe(pessoa)).find((r) => r.acao === 'mudanca_de_password');
    expect(mudanca).toEqual({
      acao: 'mudanca_de_password',
      utilizador_id: String(pessoa.id),
      objeto_tipo: 'utilizador',
      depois: { passwordTemporaria: false, sessoesTerminadas: 1 },
    });
  });

  it('sem sessão, 401', async () => {
    const resposta = await pedir('POST', 'sessao/password', {
      corpo: { passwordAtual: PASSWORD, passwordNova: NOVA },
    });
    expect(resposta.status).toBe(401);
  });
});

describe('logs técnicos (ADR-004, secção 4)', () => {
  it('não levam a password, o token, o cookie nem o nome de utilizador', async () => {
    const pasta = await mkdtemp(join(tmpdir(), 'bate-certo-login-'));
    try {
      const ficheiro = join(pasta, 'api.log');
      const pessoa = await criarPessoa({ temporaria: true });
      const corpo = (password: string) => ({ nomeUtilizador: pessoa.nomeUtilizador, password });
      const comLogs = await abrirApp(configuracao({ nivel: 'trace', ficheiro }));
      const base = comLogs.url;
      let token: string | undefined;
      try {
        const falhada = await pedir('POST', 'sessao', {
          base,
          corpo: corpo('nao-e-esta-a-password-certa'),
        });
        const entrada = await pedir('POST', 'sessao', { base, corpo: corpo(PASSWORD) });
        token = tokenDe(entrada);
        const quem = await pedir('GET', 'sessao', { base, token });
        const mudanca = await pedir('POST', 'sessao/password', {
          base,
          token,
          corpo: { passwordAtual: PASSWORD, passwordNova: NOVA },
        });
        const saida = await pedir('DELETE', 'sessao', { base, token });
        // Os percursos todos correram até ao fim: os logs que se leem são os deles.
        expect([falhada, entrada, quem, mudanca, saida].map((r) => r.status)).toEqual([
          401, 201, 200, 204, 204,
        ]);
      } finally {
        await comLogs.app.close();
      }
      const logs = existsSync(ficheiro) ? await readFile(ficheiro, 'utf8') : '';

      expect(logs).toContain('/api/sessao');
      const textos = [PASSWORD, NOVA, 'nao-e-esta-a-password-certa', pessoa.nomeUtilizador];
      if (token === undefined) throw new Error('A entrada não deu token.');
      textos.push(token);
      expect(dadosNosLogs(logs, { textos })).toEqual([]);
      expect(logs).not.toContain('bate_certo_sessao');
      expect(logs).not.toContain(createHash('sha256').update(token).digest('hex'));
    } finally {
      await rm(pasta, { recursive: true, force: true });
    }
  });
});
