// Contratos da gestão do gabinete (#52; ADR-003, secção 3): empresas (GET/POST /api/empresas,
// GET/PATCH /api/empresas/{empresaId}), utilizadores (GET/POST /api/utilizadores,
// PATCH /api/utilizadores/{utilizadorId}, POST /api/utilizadores/{utilizadorId}/password-temporaria)
// e acessos (PUT/DELETE /api/empresas/{empresaId}/acessos/{utilizadorId}).

import { z } from 'zod';
import { papel } from './papeis.ts';
import { password } from './sessao.ts';

/**
 * O máximo de caracteres de um nome (de uma empresa ou de uma pessoa) ⚠️ (escolha do loop): folga
 * para qualquer firma, e trava um pedido com megabytes de texto.
 */
export const COMPRIMENTO_MAXIMO_DO_NOME = 200;

/** Um nome sem os espaços à volta; só com espaços, fica vazio e é recusado. */
const nome = z.string().trim().min(1).max(COMPRIMENTO_MAXIMO_DO_NOME);

/**
 * O NIF como se escreve: com espaços ou com o prefixo PT. A API tira-os e confere os nove
 * algarismos e o dígito de controlo antes de gravar.
 */
const nif = z.string().min(1).max(20);

const id = z.int().positive();

/**
 * Pelo menos um campo, num pedido de editar (os campos que não vêm ficam como estão). O documento
 * OpenAPI di-lo com um `anyOf` que pede um dos campos editáveis: um `minProperties` contaria também
 * os campos desconhecidos, que a API deita fora antes de conferir.
 */
const comAlgumCampo = (campos: object): boolean =>
  Object.values(campos).some((v) => v !== undefined);
const MENSAGEM_SEM_CAMPOS = 'O pedido não muda nada: indique pelo menos um campo.';

/**
 * A condição do documento OpenAPI de um pedido de editar com estes campos: um deles tem de vir. O
 * `anyOf` vai dentro de um `allOf` para os tipos gerados (openapi-typescript) continuarem a ser o
 * objeto: um `anyOf` direto daria `objeto | unknown`, que é `unknown`.
 */
const algumDosCampos = (campos: object): { allOf: [{ anyOf: { required: string[] }[] }] } => ({
  allOf: [{ anyOf: Object.keys(campos).map((campo) => ({ required: [campo] })) }],
});

const camposEditarEmpresa = { nome: nome.optional(), nif: nif.optional() };

export const pedidoCriarEmpresa = z.object({ nome, nif }).meta({ id: 'PedidoCriarEmpresa' });

export type PedidoCriarEmpresa = z.infer<typeof pedidoCriarEmpresa>;

export const pedidoEditarEmpresa = z
  .object(camposEditarEmpresa)
  .refine(comAlgumCampo, MENSAGEM_SEM_CAMPOS)
  .meta({ id: 'PedidoEditarEmpresa', ...algumDosCampos(camposEditarEmpresa) });

export type PedidoEditarEmpresa = z.infer<typeof pedidoEditarEmpresa>;

/** Uma empresa do gabinete. O NIF vem sempre com os nove algarismos, sem espaços. */
export const respostaEmpresa = z
  .object({ id, nome: z.string(), nif: z.string() })
  .meta({ id: 'RespostaEmpresa' });

export type RespostaEmpresa = z.infer<typeof respostaEmpresa>;

export const respostaEmpresas = z.array(respostaEmpresa).meta({ id: 'RespostaEmpresas' });

export type RespostaEmpresas = z.infer<typeof respostaEmpresas>;

export const pedidoCriarUtilizador = z
  .object({
    nome,
    // Até 32 caracteres; o contrato deixa folga e a API confere a forma.
    nomeUtilizador: z.string().min(1).max(64),
    papel,
    /** A password temporária: a pessoa muda-a ao entrar. */
    password,
  })
  .meta({ id: 'PedidoCriarUtilizador' });

export type PedidoCriarUtilizador = z.infer<typeof pedidoCriarUtilizador>;

const camposEditarUtilizador = {
  nome: nome.optional(),
  papel: papel.optional(),
  /** `false` desativa a pessoa (as sessões dela terminam); `true` volta a ativá-la. */
  ativo: z.boolean().optional(),
};

export const pedidoEditarUtilizador = z
  .object(camposEditarUtilizador)
  .refine(comAlgumCampo, MENSAGEM_SEM_CAMPOS)
  .meta({ id: 'PedidoEditarUtilizador', ...algumDosCampos(camposEditarUtilizador) });

export type PedidoEditarUtilizador = z.infer<typeof pedidoEditarUtilizador>;

export const pedidoPasswordTemporaria = z
  .object({ password })
  .meta({ id: 'PedidoPasswordTemporaria' });

export type PedidoPasswordTemporaria = z.infer<typeof pedidoPasswordTemporaria>;

/** Uma pessoa do gabinete, com as empresas a que tem acesso (um administrador vê todas na mesma). */
export const respostaUtilizador = z
  .object({
    id,
    nome: z.string(),
    nomeUtilizador: z.string(),
    papel,
    ativo: z.boolean(),
    passwordTemporaria: z.boolean(),
    empresas: z.array(id),
  })
  .meta({ id: 'RespostaUtilizador' });

export type RespostaUtilizador = z.infer<typeof respostaUtilizador>;

export const respostaUtilizadores = z
  .array(respostaUtilizador)
  .meta({ id: 'RespostaUtilizadores' });

export type RespostaUtilizadores = z.infer<typeof respostaUtilizadores>;

/** Os códigos das recusas da gestão do gabinete, para a web escolher o que mostrar. */
export const CODIGOS_DE_RECUSA_DO_GABINETE = [
  'nif_invalido',
  'nif_repetido',
  'nome_de_utilizador_invalido',
  'nome_de_utilizador_repetido',
  'password_conhecida',
  'password_curta',
  'password_longa',
  'password_so_espacos',
  'ultimo_administrador',
  'utilizador_desconhecido',
] as const;

export type CodigoDeRecusaDoGabinete = (typeof CODIGOS_DE_RECUSA_DO_GABINETE)[number];

export const recusaDoGabinete = z
  .object({
    codigo: z.enum(CODIGOS_DE_RECUSA_DO_GABINETE),
    mensagem: z.string(),
  })
  .meta({ id: 'RecusaDoGabinete' });

export type RecusaDoGabinete = z.infer<typeof recusaDoGabinete>;
