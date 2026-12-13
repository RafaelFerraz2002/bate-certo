// A configuração da API lê-se das variáveis de ambiente e valida-se com Zod no arranque (#163).
// Uma variável em falta ou inválida para o arranque com uma mensagem que diz qual é e porquê, mas
// nunca o valor: o URL da base de dados leva a password (ADR-004).

import { z } from 'zod';

const PROTOCOLO_POSTGRES = /^postgres(ql)?$/;

/** Os níveis dos logs técnicos: os do pino, do mais grave ao mais falador; `silent` não escreve nada. */
export const NIVEIS_DE_LOG = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
] as const;
export type NivelDeLog = (typeof NIVEIS_DE_LOG)[number];

/**
 * ⚠️ Por omissão, `logs/` na pasta de onde a API corre. No servidor, o serviço corre na pasta
 * `BateCerto\`, e a pasta fica ao lado de `dados\` (ADR-002; o serviço configura-se no #54).
 */
const FICHEIRO_DOS_LOGS = 'logs/api.log';

const esquemaConfiguracao = z.object({
  BATE_CERTO_PG_APP: z.url({
    protocol: PROTOCOLO_POSTGRES,
    error: 'tem de ser um URL postgres:// (o utilizador bate_certo_app)',
  }),
  BATE_CERTO_PORTA: z.coerce
    .number({ error: 'tem de ser um número' })
    .int({ error: 'tem de ser um número inteiro' })
    .min(1, { error: 'tem de estar entre 1 e 65535' })
    .max(65_535, { error: 'tem de estar entre 1 e 65535' })
    .default(3000),
  BATE_CERTO_ENDERECO: z.string().min(1).default('127.0.0.1'),
  BATE_CERTO_LOG_NIVEL: z
    .enum(NIVEIS_DE_LOG, {
      error: `tem de ser ${NIVEIS_DE_LOG.slice(0, -1).join(', ')} ou ${NIVEIS_DE_LOG.at(-1)}`,
    })
    .default('info'),
  BATE_CERTO_LOG_FICHEIRO: z
    .string()
    .refine((caminho) => caminho.trim() !== '', { error: 'não pode ser só espaços' })
    .default(FICHEIRO_DOS_LOGS),
});

/** Os logs técnicos (#50): o nível e o ficheiro onde se escrevem. */
export interface ConfiguracaoDosLogs {
  readonly nivel: NivelDeLog;
  /**
   * Relativo à pasta de onde a API corre, se não for absoluto. Sem ficheiro, os logs não se escrevem
   * (o gerador do OpenAPI, os testes que não os leem); a configuração do ambiente tem sempre um.
   */
  readonly ficheiro?: string;
}

/** A configuração já validada. */
export interface Configuracao {
  /** URL da base de dados, com o utilizador da aplicação (sujeito à RLS). */
  readonly baseDeDados: string;
  readonly porta: number;
  /** Endereço onde o servidor escuta. Por omissão, só a própria máquina. */
  readonly endereco: string;
  readonly logs: ConfiguracaoDosLogs;
}

/** Erro de arranque: a mensagem lista as variáveis com problemas, sem os valores. */
export class ErroDeConfiguracao extends Error {
  override name = 'ErroDeConfiguracao';
}

type Ambiente = Readonly<Record<string, string | undefined>>;

/** Lê e valida a configuração de `ambiente` (por omissão, `process.env`). */
export function lerConfiguracao(ambiente: Ambiente = process.env): Configuracao {
  // Uma variável vazia conta como em falta (e assim também apanha o valor por omissão).
  const entrada = Object.fromEntries(
    Object.keys(esquemaConfiguracao.shape).map((nome) => [nome, ambiente[nome] || undefined]),
  );
  const resultado = esquemaConfiguracao.safeParse(entrada);
  if (!resultado.success) {
    const problemas = resultado.error.issues.map((problema) => {
      const nome = String(problema.path[0]);
      const motivo = entrada[nome] === undefined ? 'em falta' : problema.message;
      return `- ${nome}: ${motivo}`;
    });
    throw new ErroDeConfiguracao(
      `A configuração da API tem problemas (variáveis de ambiente):\n${problemas.join('\n')}`,
    );
  }
  const dados = resultado.data;
  return {
    baseDeDados: dados.BATE_CERTO_PG_APP,
    porta: dados.BATE_CERTO_PORTA,
    endereco: dados.BATE_CERTO_ENDERECO,
    logs: { nivel: dados.BATE_CERTO_LOG_NIVEL, ficheiro: dados.BATE_CERTO_LOG_FICHEIRO },
  };
}
