// O primeiro administrador de uma instalação nova (#166; ADR-004, secções 1 e 3). Corre com a
// ligação do administrador da base de dados (o `bate_certo_admin`), no servidor: cria o gabinete, se
// ainda não existir, e um administrador com password temporária, e deixa as duas coisas no registo
// do gabinete. Recusa se já houver um administrador ativo. O `instalar.ps1` e o `repor-admin.ps1`
// do #54 usam-no. A password só entra no `calcularHash`: nunca vai para a base de dados, para o
// registo nem para as mensagens.

import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import {
  calcularHash,
  validarNomeDeUtilizador,
  validarPasswordNova,
} from '../modules/autenticacao/index.ts';
import type { Transacao as Tx } from './base-de-dados.ts';
import * as esquema from './esquema/index.ts';
import { gabinete, registoGabinete, utilizador } from './esquema/index.ts';
import { comLigacao, type ClientConfig } from './preparar-base.ts';

export interface PedidoCriarAdmin {
  /** O nome do gabinete; só é preciso se ainda não houver gabinete. */
  readonly gabinete?: string;
  /** O nome da pessoa. */
  readonly nome: string;
  readonly nomeUtilizador: string;
  /** A password temporária: a pessoa muda-a ao entrar. */
  readonly password: string;
}

const MENSAGENS = {
  gabinete_em_falta: 'Ainda não há gabinete: indique o nome dele com --gabinete.',
  gabinete_nome: 'O nome do gabinete não pode ficar vazio.',
  ja_ha_administrador:
    'O gabinete já tem um administrador ativo. Para repor a password dele, use o repor-admin.',
  nome: 'O nome da pessoa não pode ficar vazio.',
  nome_de_utilizador_repetido: 'Já existe um utilizador com este nome de utilizador no gabinete.',
  varios_gabinetes:
    'A base de dados tem mais de um gabinete, e uma instalação serve um só gabinete.',
} as const;

/** Porque se recusou: as duas últimas trazem a mensagem da validação da autenticação. */
export type MotivoDaRecusa = keyof typeof MENSAGENS | 'nome_de_utilizador' | 'password';

type Recusa = {
  readonly criado: false;
  readonly motivo: MotivoDaRecusa;
  readonly mensagem: string;
};

export type ResultadoCriarAdmin =
  | {
      readonly criado: true;
      readonly gabineteId: number;
      readonly gabineteNome: string;
      readonly gabineteCriado: boolean;
      readonly utilizadorId: number;
    }
  | Recusa;

// Chave do trinco que serializa o criar-admin entre comandos ao mesmo tempo (valor arbitrário).
const TRINCO_CRIAR_ADMIN = 166_001;

function recusa(motivo: keyof typeof MENSAGENS): Recusa;
function recusa(motivo: MotivoDaRecusa, mensagem: string): Recusa;
function recusa(motivo: MotivoDaRecusa, mensagem?: string): Recusa {
  return {
    criado: false,
    motivo,
    mensagem: mensagem ?? MENSAGENS[motivo as keyof typeof MENSAGENS],
  };
}

function eRecusa(valor: object): valor is Recusa {
  return 'motivo' in valor;
}

/** O nome sem os espaços à volta, ou `undefined` se ficar vazio. */
function preenchido(texto: string): string | undefined {
  const limpo = texto.trim();
  return limpo === '' ? undefined : limpo;
}

interface PedidoValido {
  readonly gabinete: string | undefined;
  readonly nome: string;
  readonly nomeUtilizador: string;
}

/** Confere o pedido antes de ir à base de dados. A mensagem nunca repete a password. */
function validarPedido(pedido: PedidoCriarAdmin): PedidoValido | Recusa {
  const nomeUtilizador = validarNomeDeUtilizador(pedido.nomeUtilizador);
  if (!nomeUtilizador.valido) return recusa('nome_de_utilizador', nomeUtilizador.mensagem);
  const nome = preenchido(pedido.nome);
  if (nome === undefined) return recusa('nome');
  const nomeDoGabinete = pedido.gabinete === undefined ? undefined : preenchido(pedido.gabinete);
  if (pedido.gabinete !== undefined && nomeDoGabinete === undefined) return recusa('gabinete_nome');
  const password = validarPasswordNova(pedido.password);
  if (!password.valida) return recusa('password', password.mensagem);
  return { gabinete: nomeDoGabinete, nome, nomeUtilizador: pedido.nomeUtilizador };
}

interface Gabinete {
  readonly id: number;
  readonly nome: string;
  readonly novo: boolean;
}

/** Cria o gabinete e deixa-o no registo. */
async function criarGabinete(tx: Tx, nome: string): Promise<Gabinete> {
  const [linha] = await tx.insert(gabinete).values({ nome }).returning();
  if (linha === undefined) throw new Error('O PostgreSQL não devolveu o gabinete criado.');
  await tx.insert(registoGabinete).values({
    gabineteId: linha.id,
    acao: 'gabinete_criado',
    objetoTipo: 'gabinete',
    objetoId: linha.id,
    depois: { nome },
  });
  return { ...linha, novo: true };
}

/**
 * O gabinete da instalação: o que já existe, ou um novo com o nome do pedido. Recusa com mais de um
 * gabinete, ou sem nenhum e sem o nome.
 */
async function obterGabinete(tx: Tx, pedido: PedidoValido): Promise<Gabinete | Recusa> {
  const gabinetes = await tx.select().from(gabinete).limit(2);
  if (gabinetes.length > 1) return recusa('varios_gabinetes');
  const [existente] = gabinetes;
  if (existente !== undefined) return { ...existente, novo: false };
  if (pedido.gabinete === undefined) return recusa('gabinete_em_falta');
  return criarGabinete(tx, pedido.gabinete);
}

/** Recusa se o gabinete já tiver um administrador ativo ou o nome de utilizador. */
async function recusaNoGabinete(
  tx: Tx,
  gabineteId: number,
  nomeUtilizador: string,
): Promise<Recusa | undefined> {
  const doGabinete = eq(utilizador.gabineteId, gabineteId);
  const administradores = await tx
    .select({ id: utilizador.id })
    .from(utilizador)
    .where(and(doGabinete, eq(utilizador.papel, 'administrador'), eq(utilizador.ativo, true)))
    .limit(1);
  if (administradores.length > 0) return recusa('ja_ha_administrador');
  const repetidos = await tx
    .select({ id: utilizador.id })
    .from(utilizador)
    .where(and(doGabinete, eq(utilizador.nomeUtilizador, nomeUtilizador)))
    .limit(1);
  return repetidos.length > 0 ? recusa('nome_de_utilizador_repetido') : undefined;
}

/** Cria o administrador e deixa-o no registo, sem a password nem o hash. */
async function inserirAdministrador(
  tx: Tx,
  gabineteId: number,
  pedido: PedidoValido,
  hashPassword: string,
): Promise<number> {
  const dados = {
    nome: pedido.nome,
    nomeUtilizador: pedido.nomeUtilizador,
    papel: 'administrador',
    ativo: true,
    passwordTemporaria: true,
  } as const;
  const [novo] = await tx
    .insert(utilizador)
    .values({ ...dados, gabineteId, hashPassword })
    .returning({ id: utilizador.id });
  if (novo === undefined) throw new Error('O PostgreSQL não devolveu o utilizador criado.');
  await tx.insert(registoGabinete).values({
    gabineteId,
    acao: 'administrador_criado',
    objetoTipo: 'utilizador',
    objetoId: novo.id,
    depois: dados,
  });
  return novo.id;
}

/**
 * Cria o primeiro administrador (ou outro, se o anterior estiver desativado), com password
 * temporária. `admin` é a ligação do administrador da base de dados. Tudo numa transação, com um
 * trinco: dois comandos ao mesmo tempo não criam dois administradores. Uma recusa não deixa nada
 * na base de dados.
 */
export async function criarAdmin(
  admin: ClientConfig,
  pedido: PedidoCriarAdmin,
): Promise<ResultadoCriarAdmin> {
  const valido = validarPedido(pedido);
  if (eRecusa(valido)) return valido;
  const hashPassword = await calcularHash(pedido.password);

  return comLigacao(admin, (cliente) =>
    drizzle(cliente, { schema: esquema }).transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${TRINCO_CRIAR_ADMIN})`);
      const doGabinete = await obterGabinete(tx, valido);
      if (eRecusa(doGabinete)) return doGabinete;
      // Num gabinete acabado de criar não há utilizadores: não há o que recusar.
      const recusada = doGabinete.novo
        ? undefined
        : await recusaNoGabinete(tx, doGabinete.id, valido.nomeUtilizador);
      if (recusada !== undefined) return recusada;
      const utilizadorId = await inserirAdministrador(tx, doGabinete.id, valido, hashPassword);
      return {
        criado: true,
        gabineteId: doGabinete.id,
        gabineteNome: doGabinete.nome,
        gabineteCriado: doGabinete.novo,
        utilizadorId,
      };
    }),
  );
}
