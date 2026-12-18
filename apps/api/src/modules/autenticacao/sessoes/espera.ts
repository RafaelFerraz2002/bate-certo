// A espera depois de falhas seguidas, por conta (#51; ADR-004, secção 1): a partir da 5.ª falha
// seguida, a conta só aceita nova tentativa depois de 2^(falhas − 5) segundos (1 s, 2 s, 4 s…), até
// um teto de 15 minutos; uma entrada bem-sucedida põe a contagem a zero ⚠️ (decidido com o dono a
// 2026-12-12).

/** A partir de quantas falhas seguidas a conta espera. */
const FALHAS_ATE_ESPERAR = 5;

/** O teto da espera: 15 minutos ⚠️. */
export const ESPERA_MAXIMA_MS = 15 * 60 * 1000;

// 2^10 s já passa do teto: um expoente maior não muda nada e assim o 2^n nunca rebenta.
const EXPOENTE_MAXIMO = 10;

/**
 * A espera, em milissegundos, depois de `falhas` falhas seguidas. Uma contagem que não é um número
 * espera o teto (na dúvida, fecha-se); uma contagem negativa não espera.
 */
export function esperaDepoisDeFalhas(falhas: number): number {
  if (Number.isNaN(falhas)) return ESPERA_MAXIMA_MS;
  if (falhas < FALHAS_ATE_ESPERAR) return 0;
  const expoente = Math.min(falhas - FALHAS_ATE_ESPERAR, EXPOENTE_MAXIMO);
  return Math.min(2 ** expoente * 1000, ESPERA_MAXIMA_MS);
}

/**
 * Quanto falta, em milissegundos, para a conta aceitar nova tentativa: 0 se já aceita. Com o relógio
 * para trás (agora antes da última falha), a conta aceita: senão, um acerto de horas prendia-a até o
 * relógio lá voltar, e quem ataca não mexe no relógio do servidor. A tentativa seguinte guarda a nova
 * hora como a da última falha, e a espera volta a contar dali.
 */
export function esperaQueFalta(falhas: number, ultimaFalha: Date | null, agora: Date): number {
  if (ultimaFalha === null) return 0;
  const passou = agora.getTime() - ultimaFalha.getTime();
  if (passou < 0) return 0;
  return Math.max(esperaDepoisDeFalhas(falhas) - passou, 0);
}
