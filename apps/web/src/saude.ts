// A rota de saúde da API, pelo @bate-certo/api-client (a única forma de a web falar com a API, #164).
import type { ClienteApi } from '@bate-certo/api-client';
import { queryOptions } from '@tanstack/react-query';

/** Pergunta à API se está de pé (GET /api/saude); falha se não responder ou responder com erro. */
export function saudeDaApi(cliente: ClienteApi) {
  return queryOptions({
    queryKey: ['saude'],
    queryFn: async () => {
      const { data, response } = await cliente.GET('/api/saude');
      // O openapi-fetch só traz `data` numa resposta 2xx com corpo.
      if (data === undefined) {
        throw new Error(`A API respondeu com o estado ${response.status}.`);
      }
      return data;
    },
  });
}
