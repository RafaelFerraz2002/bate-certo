// Contratos da sessão (#51; ADR-004, secção 1): entrar (POST /api/sessao), quem sou (GET), sair
// (DELETE) e mudar a password (POST /api/sessao/password). O token da sessão nunca passa no corpo:
// vai só no cookie, que o JavaScript da web não lê (HttpOnly).

import { z } from 'zod';
import { papel } from './papeis.ts';

/**
 * O máximo de caracteres de uma password ⚠️ (escolha do loop): muito acima do que alguém escreve, e
 * trava um pedido com megabytes de texto antes de chegar ao hash. O Zod conta pontos de código (um
 * emoji conta como um) da password como chega. As regras da password nova, na API
 * (`validarPasswordNova`), usam o mesmo máximo, contado da mesma maneira, e o mínimo (15): uma
 * password que se cria (o `criar-admin`, a mudança) serve sempre para entrar.
 */
export const COMPRIMENTO_MAXIMO_DA_PASSWORD = 1024;

/** O nome de utilizador tem até 32 caracteres; o contrato deixa folga e a API confere o resto. */
const COMPRIMENTO_MAXIMO_DO_NOME_DE_UTILIZADOR = 64;

/** Uma password como chega num pedido (também a temporária do #52); as regras confere-as a API. */
export const password = z.string().min(1).max(COMPRIMENTO_MAXIMO_DA_PASSWORD);

export const pedidoEntrar = z
  .object({
    nomeUtilizador: z.string().min(1).max(COMPRIMENTO_MAXIMO_DO_NOME_DE_UTILIZADOR),
    password,
  })
  .meta({ id: 'PedidoEntrar' });

export type PedidoEntrar = z.infer<typeof pedidoEntrar>;

export const respostaSessao = z
  .object({
    utilizador: z.object({
      id: z.int().positive(),
      nome: z.string(),
      nomeUtilizador: z.string(),
      papel,
    }),
    /** Com a password temporária, só se pode mudar a password, sair ou ver quem sou. */
    passwordTemporaria: z.boolean(),
  })
  .meta({ id: 'RespostaSessao' });

export type RespostaSessao = z.infer<typeof respostaSessao>;

export const pedidoMudarPassword = z
  .object({
    passwordAtual: password,
    passwordNova: password,
  })
  .meta({ id: 'PedidoMudarPassword' });

export type PedidoMudarPassword = z.infer<typeof pedidoMudarPassword>;

/** Os códigos das recusas da sessão, para a web escolher o que mostrar. */
export const CODIGOS_DE_RECUSA_DA_SESSAO = [
  'credenciais_invalidas',
  'password_atual_errada',
  'password_conhecida',
  'password_curta',
  'password_igual',
  'password_longa',
  'password_so_espacos',
  'password_temporaria',
  'sem_acesso_a_empresa',
  'sem_permissao',
  'sem_sessao',
] as const;

export type CodigoDeRecusaDaSessao = (typeof CODIGOS_DE_RECUSA_DA_SESSAO)[number];

export const recusaDaSessao = z
  .object({
    codigo: z.enum(CODIGOS_DE_RECUSA_DA_SESSAO),
    mensagem: z.string(),
  })
  .meta({ id: 'RecusaDaSessao' });

export type RecusaDaSessao = z.infer<typeof recusaDaSessao>;
