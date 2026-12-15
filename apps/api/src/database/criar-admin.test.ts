// O primeiro administrador de uma instalação nova (#166; ADR-004, secções 1 e 3). Cada teste corre
// numa base nova, migrada: o comando trabalha com o único gabinete da instalação (ADR-003, secção 1).

import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { randomBytes } from 'node:crypto';
import { describe, expect, inject, it } from 'vitest';
import { confirmarPassword } from '../modules/autenticacao/index.ts';
import { executarCriarAdmin } from './criar-admin-cli.ts';
import { criarAdmin, type PedidoCriarAdmin } from './criar-admin.ts';
import { migrarBase } from './migrar.ts';
import { comCliente } from './pg-de-teste.ts';
import { apagarBase, criarBase, type ClientConfig } from './preparar-base.ts';

const superutilizador = inject('pgSuperutilizador');
const admin = inject('pgAdmin');

const [gabineteFicticio] = criarGerador(SEMENTE_DOS_TESTES).gabinetes({ empresasPorGabinete: 2 });
const NOME_DO_GABINETE = gabineteFicticio?.nome ?? 'Gabinete Fictício, Lda';

// Uma password inventada para os testes.
const PASSWORD = 'castanheiro-velho-na-serra';

// Sem o nome do gabinete: só é preciso quando ainda não há gabinete.
const PEDIDO_SEM_GABINETE: PedidoCriarAdmin = {
  nome: 'Ana Fictícia',
  nomeUtilizador: 'ana.ficticia',
  password: PASSWORD,
};
const PEDIDO: PedidoCriarAdmin = { ...PEDIDO_SEM_GABINETE, gabinete: NOME_DO_GABINETE };

/** Corre o trabalho numa base nova, migrada, e apaga-a no fim. */
async function comBaseNova<T>(trabalho: (ligacao: ClientConfig) => Promise<T>): Promise<T> {
  const nome = `bate_certo_teste_${randomBytes(4).toString('hex')}`;
  await criarBase(superutilizador, nome);
  try {
    const ligacao = { ...admin, database: nome };
    await migrarBase(ligacao);
    return await trabalho(ligacao);
  } finally {
    await apagarBase(superutilizador, nome);
  }
}

/** Todas as linhas das tabelas do login e do registo, em texto, para procurar a password. */
async function tudoEmTexto(ligacao: ClientConfig): Promise<string> {
  return comCliente(ligacao, async (cliente) => {
    const textos: string[] = [];
    for (const tabela of ['gabinete', 'utilizador', 'sessao', 'registo_gabinete']) {
      const { rows } = await cliente.query(`select * from ${tabela}`);
      textos.push(JSON.stringify(rows));
    }
    return textos.join('\n');
  });
}

async function utilizadores(ligacao: ClientConfig) {
  return comCliente(ligacao, async (cliente) => {
    const { rows } = await cliente.query<{
      nome: string;
      nome_utilizador: string;
      papel: string;
      ativo: boolean;
      password_temporaria: boolean;
      hash_password: string;
    }>('select * from utilizador order by id');
    return rows;
  });
}

async function registo(ligacao: ClientConfig) {
  return comCliente(ligacao, async (cliente) => {
    const { rows } = await cliente.query<{
      acao: string;
      utilizador_id: string | null;
      objeto_tipo: string | null;
      objeto_id: string | null;
      depois: unknown;
    }>(
      'select acao, utilizador_id, objeto_tipo, objeto_id, depois from registo_gabinete order by id',
    );
    return rows;
  });
}

describe('criarAdmin', () => {
  it('numa instalação nova, cria o gabinete e o administrador com password temporária, e regista os dois', async () => {
    await comBaseNova(async (ligacao) => {
      const resultado = await criarAdmin(ligacao, PEDIDO);
      expect(resultado).toMatchObject({
        criado: true,
        gabineteCriado: true,
        gabineteNome: NOME_DO_GABINETE,
      });

      const [ana, ...outros] = await utilizadores(ligacao);
      expect(outros).toEqual([]);
      expect(ana).toMatchObject({
        nome: 'Ana Fictícia',
        nome_utilizador: 'ana.ficticia',
        papel: 'administrador',
        ativo: true,
        password_temporaria: true,
      });
      expect(await confirmarPassword(PASSWORD, ana?.hash_password ?? '')).toBe(true);

      const linhas = await registo(ligacao);
      expect(linhas.map((l) => l.acao)).toEqual(['gabinete_criado', 'administrador_criado']);
      expect(linhas.every((l) => l.utilizador_id === null)).toBe(true);
      expect(linhas[1]).toMatchObject({
        objeto_tipo: 'utilizador',
        depois: {
          nome: 'Ana Fictícia',
          nomeUtilizador: 'ana.ficticia',
          papel: 'administrador',
          ativo: true,
          passwordTemporaria: true,
        },
      });
    });
  });

  it('a password temporária não fica em lado nenhum da base de dados, nem o hash no registo', async () => {
    await comBaseNova(async (ligacao) => {
      await criarAdmin(ligacao, PEDIDO);
      expect(await tudoEmTexto(ligacao)).not.toContain(PASSWORD);
      const [ana] = await utilizadores(ligacao);
      expect(JSON.stringify(await registo(ligacao))).not.toContain(ana?.hash_password);
    });
  });

  it('recusa um segundo administrador, sem mexer na base de dados', async () => {
    await comBaseNova(async (ligacao) => {
      await criarAdmin(ligacao, PEDIDO);
      const antes = await tudoEmTexto(ligacao);
      const resultado = await criarAdmin(ligacao, { ...PEDIDO, nomeUtilizador: 'outro.admin' });
      expect(resultado).toEqual({
        criado: false,
        motivo: 'ja_ha_administrador',
        mensagem:
          'O gabinete já tem um administrador ativo. Para repor a password dele, use o repor-admin.',
      });
      expect(await tudoEmTexto(ligacao)).toBe(antes);
    });
  });

  it('com o administrador desativado, cria outro no gabinete que já existe', async () => {
    await comBaseNova(async (ligacao) => {
      await criarAdmin(ligacao, PEDIDO);
      await comCliente(ligacao, (cliente) => cliente.query('update utilizador set ativo = false'));

      // Sem nome do gabinete: o gabinete já existe.
      const resultado = await criarAdmin(ligacao, {
        ...PEDIDO_SEM_GABINETE,
        nomeUtilizador: 'novo.admin',
      });
      expect(resultado).toMatchObject({ criado: true, gabineteCriado: false });
      expect((await registo(ligacao)).map((l) => l.acao)).toEqual([
        'gabinete_criado',
        'administrador_criado',
        'administrador_criado',
      ]);
    });
  });

  it('recusa um nome de utilizador que já existe no gabinete (um administrador desativado também conta)', async () => {
    await comBaseNova(async (ligacao) => {
      await criarAdmin(ligacao, PEDIDO);
      await comCliente(ligacao, (cliente) => cliente.query('update utilizador set ativo = false'));
      const resultado = await criarAdmin(ligacao, PEDIDO);
      expect(resultado).toEqual({
        criado: false,
        motivo: 'nome_de_utilizador_repetido',
        mensagem: 'Já existe um utilizador com este nome de utilizador no gabinete.',
      });
    });
  });

  it('sem gabinete e sem o nome dele, pede-o', async () => {
    await comBaseNova(async (ligacao) => {
      expect(await criarAdmin(ligacao, PEDIDO_SEM_GABINETE)).toEqual({
        criado: false,
        motivo: 'gabinete_em_falta',
        mensagem: 'Ainda não há gabinete: indique o nome dele com --gabinete.',
      });
      expect(await tudoEmTexto(ligacao)).toBe('[]\n[]\n[]\n[]');
    });
  });

  it('recusa com mais de um gabinete na base de dados (uma instalação serve um gabinete)', async () => {
    await comBaseNova(async (ligacao) => {
      await comCliente(ligacao, (cliente) =>
        cliente.query("insert into gabinete (nome) values ('Gabinete Um'), ('Gabinete Dois')"),
      );
      expect(await criarAdmin(ligacao, PEDIDO)).toMatchObject({
        criado: false,
        motivo: 'varios_gabinetes',
      });
    });
  });

  it.each([
    [{ nomeUtilizador: 'Ana Ficticia' }, 'nome_de_utilizador'],
    [{ nomeUtilizador: '   ' }, 'nome_de_utilizador'],
    [{ nome: '' }, 'nome'],
    [{ nome: '  \t ' }, 'nome'],
    [{ gabinete: '   ' }, 'gabinete_nome'],
    [{ password: 'curta-demais' }, 'password'],
    [{ password: 'passwordpassword' }, 'password'],
  ] as const)('recusa %o antes de ir à base de dados (%s)', async (mudanca, motivo) => {
    // Uma ligação que não existe: a recusa vem antes de qualquer ligação.
    const semBase = { ...admin, database: 'bate_certo_que_nao_existe' };
    const resultado = await criarAdmin(semBase, { ...PEDIDO, ...mudanca });
    expect(resultado).toMatchObject({ criado: false, motivo });
    expect(JSON.stringify(resultado)).not.toContain(PEDIDO.password);
  });

  it('guarda o nome e o nome do gabinete sem os espaços à volta', async () => {
    await comBaseNova(async (ligacao) => {
      await criarAdmin(ligacao, { ...PEDIDO, nome: '  Ana Fictícia ', gabinete: ' Gabinete X ' });
      const [ana] = await utilizadores(ligacao);
      expect(ana?.nome).toBe('Ana Fictícia');
      const { rows } = await comCliente(ligacao, (c) =>
        c.query<{ nome: string }>('select nome from gabinete'),
      );
      expect(rows).toEqual([{ nome: 'Gabinete X' }]);
    });
  });

  it('dois comandos ao mesmo tempo criam um só administrador', async () => {
    await comBaseNova(async (ligacao) => {
      const resultados = await Promise.all([
        criarAdmin(ligacao, PEDIDO),
        criarAdmin(ligacao, { ...PEDIDO, nomeUtilizador: 'outra.pessoa' }),
      ]);
      expect(resultados.filter((r) => r.criado)).toHaveLength(1);
      expect(await utilizadores(ligacao)).toHaveLength(1);
      const { rows } = await comCliente(ligacao, (c) => c.query('select id from gabinete'));
      expect(rows).toHaveLength(1);
    });
  });
});

describe('executarCriarAdmin (o comando)', () => {
  /** Corre o comando e junta o que escreveu. */
  async function correr(
    argumentos: readonly string[],
    ambiente: Record<string, string | undefined>,
    lerPassword: () => Promise<string> = () => Promise.resolve(`${PASSWORD}\n`),
  ) {
    const saida: string[] = [];
    const erros: string[] = [];
    const codigo = await executarCriarAdmin({
      argumentos,
      ambiente,
      lerPassword,
      escrever: (t) => saida.push(t),
      escreverErro: (t) => erros.push(t),
    });
    return { codigo, saida: saida.join('\n'), erros: erros.join('\n') };
  }

  function urlDe(ligacao: ClientConfig): string {
    const url = new URL('postgres://localhost');
    url.hostname = ligacao.host ?? 'localhost';
    url.port = String(ligacao.port ?? 5432);
    url.username = ligacao.user ?? '';
    if (typeof ligacao.password === 'string') url.password = encodeURIComponent(ligacao.password);
    url.pathname = `/${ligacao.database ?? ''}`;
    return url.href;
  }

  const ARGUMENTOS = [
    '--gabinete',
    NOME_DO_GABINETE,
    '--nome',
    'Ana Fictícia',
    '--utilizador',
    'ana.ficticia',
  ];

  it('cria o administrador com a password do stdin e nunca a escreve', async () => {
    await comBaseNova(async (ligacao) => {
      const ambiente = { BATE_CERTO_PG_ADMIN: urlDe(ligacao) };
      const primeiro = await correr(ARGUMENTOS, ambiente);
      expect(primeiro).toEqual({
        codigo: 0,
        saida: `Administrador «ana.ficticia» criado no gabinete «${NOME_DO_GABINETE}» (gabinete novo). A password é temporária: tem de ser mudada na primeira entrada.`,
        erros: '',
      });
      const [ana] = await utilizadores(ligacao);
      expect(await confirmarPassword(PASSWORD, ana?.hash_password ?? '')).toBe(true);

      const segundo = await correr(ARGUMENTOS, ambiente);
      expect(segundo.codigo).toBe(1);
      expect(segundo.erros).toMatch(/já tem um administrador ativo/);
      for (const { saida, erros } of [primeiro, segundo]) {
        expect(`${saida}${erros}`).not.toContain(PASSWORD);
      }
    });
  });

  it('aceita a password com o fim de linha do Windows', async () => {
    await comBaseNova(async (ligacao) => {
      const r = await correr(ARGUMENTOS, { BATE_CERTO_PG_ADMIN: urlDe(ligacao) }, () =>
        Promise.resolve(`${PASSWORD}\r\n`),
      );
      expect(r.codigo).toBe(0);
      const [ana] = await utilizadores(ligacao);
      expect(await confirmarPassword(PASSWORD, ana?.hash_password ?? '')).toBe(true);
    });
  });

  it('recusa uma password inválida sem a repetir', async () => {
    const r = await correr(
      ARGUMENTOS,
      { BATE_CERTO_PG_ADMIN: 'postgres://localhost/nao_interessa' },
      () => Promise.resolve('curta-demais\n'),
    );
    expect(r.codigo).toBe(1);
    expect(r.erros).toBe('A password tem de ter pelo menos 15 caracteres.');
  });

  it.each([
    ['vazia', ''],
    ['em várias linhas', `${PASSWORD}\noutra-linha\n`],
  ])('recusa uma password %s', async (_caso, entrada) => {
    const r = await correr(ARGUMENTOS, { BATE_CERTO_PG_ADMIN: 'postgres://localhost/x' }, () =>
      Promise.resolve(entrada),
    );
    expect(r.codigo).toBe(1);
    expect(r.erros).not.toContain(PASSWORD);
  });

  it('sem BATE_CERTO_PG_ADMIN, diz o que falta (sem ler a password)', async () => {
    let lida = false;
    const r = await correr(ARGUMENTOS, { BATE_CERTO_PG_ADMIN: '' }, () => {
      lida = true;
      return Promise.resolve(PASSWORD);
    });
    expect(r).toEqual({
      codigo: 2,
      saida: '',
      erros:
        'Falta a variável de ambiente BATE_CERTO_PG_ADMIN (o URL postgres:// do administrador da base de dados).',
    });
    expect(lida).toBe(false);
  });

  it.each([
    [[]],
    [['--nome', 'Ana Fictícia']],
    [['--utilizador', 'ana.ficticia']],
    [[...ARGUMENTOS, '--papel', 'colaborador']],
    [[...ARGUMENTOS, 'a-mais']],
    [['--password', PASSWORD, ...ARGUMENTOS]],
  ])('recusa os argumentos %j com o uso', async (argumentos) => {
    const r = await correr(argumentos, { BATE_CERTO_PG_ADMIN: 'postgres://localhost/x' });
    expect(r.codigo).toBe(2);
    expect(r.erros).toMatch(/^Uso: criar-admin /);
    expect(r.erros).not.toContain(PASSWORD);
  });

  it('recusa ler a password de um terminal', async () => {
    const r = await correr(ARGUMENTOS, { BATE_CERTO_PG_ADMIN: 'postgres://localhost/x' }, () =>
      Promise.reject(new Error('stdin é um terminal')),
    );
    expect(r.codigo).toBe(2);
    expect(r.erros).toMatch(/A password temporária lê-se do stdin/);
  });
});
