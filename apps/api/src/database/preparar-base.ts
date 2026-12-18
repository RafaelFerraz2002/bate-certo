import pg from 'pg';
import type { ClientConfig } from 'pg';

export type { ClientConfig } from 'pg';

const ADMIN = 'bate_certo_admin';
const APP = 'bate_certo_app';

// O nome vai num identificador SQL (não se pode passar como parâmetro), por isso só aceita isto.
const NOME_VALIDO = /^[a-z][a-z0-9_]{0,62}$/;

// Código de erro do PostgreSQL: objeto duplicado (outra corrida criou o utilizador entretanto).
const OBJETO_DUPLICADO = '42710';
// Duas criações em simultâneo também podem chocar no catálogo com uma violação de unicidade.
const VIOLACAO_UNICIDADE = '23505';

// Chave do trinco que serializa a criação dos utilizadores entre corridas (valor arbitrário).
const TRINCO_UTILIZADORES = 49_001;

/** Abre uma ligação, corre o trabalho e fecha-a sempre. */
export async function comLigacao<T>(
  configuracao: ClientConfig,
  trabalho: (cliente: pg.Client) => Promise<T>,
): Promise<T> {
  const cliente = new pg.Client(configuracao);
  await cliente.connect();
  try {
    return await trabalho(cliente);
  } finally {
    await cliente.end();
  }
}

/** Falha se não for possível ligar com esta configuração. */
export async function testarLigacao(configuracao: ClientConfig): Promise<void> {
  await comLigacao(configuracao, async () => {});
}

function validarNome(nome: string): void {
  if (!NOME_VALIDO.test(nome)) {
    throw new RangeError(`Nome de base de dados inválido: ${JSON.stringify(nome)}`);
  }
}

async function criarUtilizador(
  cliente: pg.Client,
  nome: string,
  atributos: string,
  senha: string | undefined,
): Promise<void> {
  const { rowCount } = await cliente.query('select 1 from pg_roles where rolname = $1', [nome]);
  if (rowCount) return;
  const comSenha = senha === undefined ? '' : ` PASSWORD ${cliente.escapeLiteral(senha)}`;
  try {
    await cliente.query(`CREATE ROLE ${cliente.escapeIdentifier(nome)} ${atributos}${comSenha}`);
  } catch (erro) {
    const codigo = (erro as { code?: string }).code;
    if (codigo !== OBJETO_DUPLICADO && codigo !== VIOLACAO_UNICIDADE) throw erro;
  }
}

/**
 * Cria os dois utilizadores do servidor, se ainda não existirem. É idempotente e seguro em
 * paralelo. A password só se define ao criar; nunca se muda a de um utilizador que já existe
 * (outra corrida podia estar a usá-la).
 */
export async function prepararBase(
  superutilizador: ClientConfig,
  senhas: { admin?: string; app?: string } = {},
): Promise<void> {
  await comLigacao(superutilizador, async (cliente) => {
    await cliente.query('select pg_advisory_lock($1)', [TRINCO_UTILIZADORES]);
    try {
      await criarUtilizador(cliente, ADMIN, 'LOGIN BYPASSRLS', senhas.admin);
      await criarUtilizador(cliente, APP, 'LOGIN NOBYPASSRLS NOSUPERUSER', senhas.app);
    } finally {
      await cliente.query('select pg_advisory_unlock($1)', [TRINCO_UTILIZADORES]);
    }
  });
}

/** Cria uma base com o administrador como dono e deixa o utilizador da aplicação ligar-se. */
export async function criarBase(superutilizador: ClientConfig, nome: string): Promise<void> {
  validarNome(nome);
  await comLigacao(superutilizador, async (cliente) => {
    const base = cliente.escapeIdentifier(nome);
    await cliente.query(`CREATE DATABASE ${base} OWNER ${ADMIN}`);
    await cliente.query(`GRANT CONNECT ON DATABASE ${base} TO ${APP}`);
  });
}

/**
 * Cria a base e corre o passo seguinte (as migrações, no arranque dos testes). Se o passo falhar,
 * apaga a base e volta a lançar o erro: nenhuma base fica para trás, chegue ou não quem chama a
 * fazer a limpeza.
 */
export async function criarBaseOuDesfazer<T>(
  superutilizador: ClientConfig,
  nome: string,
  passo: () => Promise<T>,
): Promise<T> {
  await criarBase(superutilizador, nome);
  try {
    return await passo();
  } catch (erro) {
    await apagarBase(superutilizador, nome).catch((erroAoApagar: unknown) => {
      throw new AggregateError(
        [erro, erroAoApagar],
        `O passo depois de criar a base ${nome} falhou, e apagá-la também falhou.`,
      );
    });
    throw erro;
  }
}

/** Apaga a base, mesmo com ligações abertas. */
export async function apagarBase(superutilizador: ClientConfig, nome: string): Promise<void> {
  validarNome(nome);
  await comLigacao(superutilizador, async (cliente) => {
    await cliente.query(`DROP DATABASE IF EXISTS ${cliente.escapeIdentifier(nome)} WITH (FORCE)`);
  });
}
