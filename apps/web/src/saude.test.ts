// A rota de saúde da API com um prazo (#164): um servidor que aceita o pedido e não responde conta
// como sem ligação, para a página mostrar o erro e deixar tentar outra vez.
import { criarClienteApi } from '@bate-certo/api-client';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { saudeDaApi } from './saude';

/** Um servidor que nunca responde: o pedido só acaba quando é cancelado. */
const semResposta: typeof fetch = (pedido) =>
  new Promise((_, rejeitar) => {
    const sinal = pedido instanceof Request ? pedido.signal : undefined;
    sinal?.addEventListener('abort', () => rejeitar(new Error('Pedido cancelado.')));
  });

describe('saudeDaApi', () => {
  it('desiste do pedido ao fim do prazo', async () => {
    const cliente = criarClienteApi('http://servidor.test', semResposta);
    const consulta = { ...saudeDaApi(cliente, 20), retry: false };

    await expect(new QueryClient().fetchQuery(consulta)).rejects.toThrow();
  });

  it('devolve a resposta que chega dentro do prazo', async () => {
    const cliente = criarClienteApi('http://servidor.test', () =>
      Promise.resolve(Response.json({ estado: 'ok' })),
    );

    await expect(new QueryClient().fetchQuery(saudeDaApi(cliente, 1000))).resolves.toEqual({
      estado: 'ok',
    });
  });
});
