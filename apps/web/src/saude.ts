// A rota de saúde da API, pelo @bate-certo/api-client (a única forma de a web falar com a API, #164).
import type { ClienteApi } from '@bate-certo/api-client';
import { queryOptions } from '@tanstack/react-query';

/** Quanto se espera pela resposta: um servidor que aceita o pedido e não responde está em baixo. */
const PRAZO_MS = 5000;

/** De quanto em quanto tempo se volta a perguntar, para a página não mostrar um estado antigo. */
const INTERVALO_MS = 30_000;

/**
 * Pergunta à API se está de pé (GET /api/saude); falha se não responder dentro de `prazoMs` ou
 * responder com erro.
 */
export function saudeDaApi(cliente: ClienteApi, prazoMs = PRAZO_MS) {
  return queryOptions({
    queryKey: ['saude'],
    queryFn: async ({ signal }) => {
      const { data, response } = await cliente.GET('/api/saude', {
        signal: AbortSignal.any([signal, AbortSignal.timeout(prazoMs)]),
      });
      // O openapi-fetch só traz `data` numa resposta 2xx com corpo.
      if (data === undefined) {
        throw new Error(`A API respondeu com o estado ${response.status}.`);
      }
      return data;
    },
    refetchInterval: INTERVALO_MS,
  });
}
