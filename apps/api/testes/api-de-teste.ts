// Ajudas dos testes ponta a ponta da API (#52): a app inteira a escutar numa porta, com o PostgreSQL
// real, os pedidos com o cookie da sessão, e os dados de partida (gabinetes, pessoas, empresas,
// acessos e sessões) escritos como administrador da base de dados. Os nomes, os NIFs e as passwords
// vêm de cada teste (do gerador de dados fictícios, que só os ficheiros *.test.ts importam).

import { createHash, randomBytes } from 'node:crypto';
import { Module, type INestApplication, type Type } from '@nestjs/common';
import { AppModule } from '../src/app.module.ts';
import { criarApp } from '../src/app.ts';
import type { Configuracao } from '../src/config/index.ts';
import type { ClientConfig } from '../src/database/preparar-base.ts';
import { consultarComoAdmin } from './consultar-como-admin.ts';
import { urlDaBaseDeTeste } from './url-da-base.ts';

export interface Resposta {
  readonly status: number;
  readonly corpo: unknown;
}

export interface ApiDeTeste {
  readonly app: INestApplication;
  /** Um pedido a `/api/{caminho}`, com o cookie da sessão do `token`, se houver. */
  pedir(
    metodo: string,
    caminho: string,
    opcoes?: { readonly token?: string; readonly corpo?: unknown },
  ): Promise<Resposta>;
  fechar(): Promise<void>;
}

/**
 * Monta a app inteira e põe-na a escutar numa porta ao acaso. `controladores`: os do próprio teste,
 * juntos aos da app (protegidos pelo mesmo guard global).
 */
export async function abrirApiDeTeste(
  pgApp: ClientConfig,
  opcoes: { readonly logs?: Configuracao['logs']; readonly controladores?: Type[] } = {},
): Promise<ApiDeTeste> {
  const configuracao: Configuracao = {
    baseDeDados: urlDaBaseDeTeste(pgApp),
    porta: 0,
    endereco: '127.0.0.1',
    logs: opcoes.logs ?? { nivel: 'silent' },
  };
  @Module({})
  class RaizDoTeste {}
  const app = await criarApp(configuracao, {
    module: RaizDoTeste,
    imports: [AppModule.com(configuracao)],
    controllers: opcoes.controladores ?? [],
  });
  let url: string;
  try {
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  } catch (erro) {
    await app.close();
    throw erro;
  }
  return {
    app,
    async pedir(metodo, caminho, { token, corpo } = {}) {
      const cabecalhos: Record<string, string> = {};
      if (token !== undefined) cabecalhos['cookie'] = `bate_certo_sessao=${token}`;
      if (corpo !== undefined) cabecalhos['content-type'] = 'application/json';
      const resposta = await fetch(`${url}/api/${caminho}`, {
        method: metodo,
        headers: cabecalhos,
        ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
      });
      const texto = await resposta.text();
      return {
        status: resposta.status,
        corpo: texto === '' ? undefined : (JSON.parse(texto) as unknown),
      };
    },
    fechar: () => app.close(),
  };
}

/** Um `insert … returning id` como administrador; devolve o id. */
async function inserir(admin: ClientConfig, texto: string, valores: unknown[]): Promise<number> {
  const [linha] = await consultarComoAdmin<{ id: string }>(admin, `${texto} returning id`, valores);
  const id = Number.parseInt(linha?.id ?? '', 10);
  if (!Number.isSafeInteger(id)) throw new Error('O insert não devolveu o id.');
  return id;
}

export function criarGabinete(admin: ClientConfig, nome: string): Promise<number> {
  return inserir(admin, 'insert into gabinete (nome) values ($1)', [nome]);
}

export function criarEmpresa(
  admin: ClientConfig,
  gabineteId: number,
  empresa: { readonly nome: string; readonly nif: string },
): Promise<number> {
  return inserir(admin, 'insert into empresa (gabinete_id, nome, nif) values ($1, $2, $3)', [
    gabineteId,
    empresa.nome,
    empresa.nif,
  ]);
}

/**
 * Um hash Argon2id que não é de nenhuma password: serve às pessoas que entram só pela sessão aberta
 * à mão (`abrirSessao`) e nunca pela password.
 */
const HASH_SEM_PASSWORD = '$argon2id$v=19$m=19456,t=2,p=1$c2VtLXBhc3N3b3Jk$c2VtLXBhc3N3b3Jk';

export interface PessoaDeTeste {
  readonly id: number;
  readonly nomeUtilizador: string;
}

/** Uma pessoa nova no gabinete, com um nome de utilizador ao acaso (único em todos os gabinetes). */
export async function criarPessoa(
  admin: ClientConfig,
  gabineteId: number,
  opcoes: {
    readonly papel: 'administrador' | 'colaborador';
    readonly ativo?: boolean;
    readonly hashPassword?: string;
  },
): Promise<PessoaDeTeste> {
  const nomeUtilizador = `pessoa.${randomBytes(6).toString('hex')}`;
  const id = await inserir(
    admin,
    `insert into utilizador
       (gabinete_id, nome, nome_utilizador, hash_password, papel, password_temporaria, ativo)
     values ($1, 'Pessoa Inventada', $2, $3, $4, false, $5)`,
    [
      gabineteId,
      nomeUtilizador,
      opcoes.hashPassword ?? HASH_SEM_PASSWORD,
      opcoes.papel,
      opcoes.ativo ?? true,
    ],
  );
  return { id, nomeUtilizador };
}

/** Abre uma sessão da pessoa agora, sem passar pelo login; devolve o token do cookie. */
export async function abrirSessao(admin: ClientConfig, utilizadorId: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await consultarComoAdmin(
    admin,
    'insert into sessao (utilizador_id, token_hash) values ($1, $2)',
    [utilizadorId, createHash('sha256').update(token).digest('hex')],
  );
  return token;
}

/** Dá à pessoa o acesso à empresa, como administrador da base de dados. */
export async function darAcesso(
  admin: ClientConfig,
  acesso: {
    readonly gabineteId: number;
    readonly utilizadorId: number;
    readonly empresaId: number;
    readonly dadoPor: number;
  },
): Promise<void> {
  await consultarComoAdmin(
    admin,
    'insert into acesso (gabinete_id, utilizador_id, empresa_id, dado_por) values ($1, $2, $3, $4)',
    [acesso.gabineteId, acesso.utilizadorId, acesso.empresaId, acesso.dadoPor],
  );
}

/** As linhas do registo do gabinete sobre a pessoa (como objeto), pela ordem. */
export function registoSobre(
  admin: ClientConfig,
  utilizadorId: number,
): Promise<{ acao: string; utilizador_id: string | null; antes: unknown; depois: unknown }[]> {
  return consultarComoAdmin(
    admin,
    `select acao, utilizador_id, antes, depois from registo_gabinete
      where objeto_tipo = 'utilizador' and objeto_id = $1 order by id`,
    [utilizadorId],
  );
}

/**
 * Um NIF válido feito de um NIF fictício (que tem sempre o dígito de controlo errado): os oito
 * primeiros algarismos e o dígito certo. Como no teste do `nifValido` (#65), só existe durante o
 * teste e nunca fica escrito no código (o repositório é público e o `pnpm verificar:dados-reais`
 * apanhava-o).
 */
export function nifComDigitoCerto(nifFicticio: string): string {
  const oito = nifFicticio.slice(0, 8);
  const soma = [...oito].reduce((s, d, i) => s + Number.parseInt(d, 10) * (9 - i), 0);
  const controlo = 11 - (soma % 11);
  return `${oito}${controlo >= 10 ? 0 : controlo}`;
}
