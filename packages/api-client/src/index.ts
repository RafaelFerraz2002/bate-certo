// O cliente da API para a web (ADR-001, secção 3; #163). Os tipos (esquema.gen.ts) geram-se do
// documento OpenAPI da API com `pnpm --filter @bate-certo/api gerar-api-client`; o openapi-fetch
// usa-os para que cada pedido tenha o caminho, os parâmetros e a resposta com tipos.

import createClient, { type Client } from 'openapi-fetch';
import type { paths } from './esquema.gen.ts';

export type ClienteApi = Client<paths>;

export type { components, paths } from './esquema.gen.ts';

/**
 * Cria o cliente. Na web, a API está no mesmo servidor (ADR-001), por isso `base` fica vazio e os
 * pedidos vão para /api/…; nos testes, passa-se o endereço e, se for preciso, o `fetch`.
 */
export function criarClienteApi(base = '', pedir?: typeof fetch): ClienteApi {
  return createClient<paths>({ baseUrl: base, ...(pedir ? { fetch: pedir } : {}) });
}
