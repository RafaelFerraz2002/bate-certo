// Quanto dura uma sessão (#51; ADR-004, secção 1): acaba ao fim de 8 horas e depois de 30 minutos
// sem atividade ⚠️ (a ajustar com o gabinete).

const MINUTO = 60 * 1000;

/** A sessão acaba 8 horas depois de aberta ⚠️, mesmo com atividade. */
export const DURACAO_MAXIMA_MS = 8 * 60 * MINUTO;

/** A sessão acaba depois de 30 minutos sem pedidos ⚠️. */
export const INATIVIDADE_MAXIMA_MS = 30 * MINUTO;

export interface TemposDaSessao {
  readonly criadaEm: Date;
  readonly ultimaAtividade: Date;
}

/**
 * Diz se a sessão ainda vale `agora`. Acaba no instante exato das 8 horas e dos 30 minutos. Com o
 * relógio para trás de antes da criação, é recusada (na dúvida, fecha-se: a pessoa volta a entrar);
 * um pouco para trás da última atividade, mas depois da criação, continua a valer. Uma data inválida
 * nunca dá uma sessão válida.
 */
export function sessaoValida({ criadaEm, ultimaAtividade }: TemposDaSessao, agora: Date): boolean {
  const idade = agora.getTime() - criadaEm.getTime();
  const parada = agora.getTime() - ultimaAtividade.getTime();
  return idade >= 0 && idade < DURACAO_MAXIMA_MS && parada < INATIVIDADE_MAXIMA_MS;
}
