// A configuração da API lê-se das variáveis de ambiente e valida-se com Zod no arranque (#163).
// Uma variável em falta ou inválida para o arranque com uma mensagem que diz qual é e porquê, mas
// nunca o valor: o URL da base de dados leva a password (ADR-004).

import { z } from 'zod';

const PROTOCOLO_POSTGRES = /^postgres(ql)?$/;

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
});

/** A configuração já validada. */
export interface Configuracao {
  /** URL da base de dados, com o utilizador da aplicação (sujeito à RLS). */
  readonly baseDeDados: string;
  readonly porta: number;
  /** Endereço onde o servidor escuta. Por omissão, só a própria máquina. */
  readonly endereco: string;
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
  };
}
