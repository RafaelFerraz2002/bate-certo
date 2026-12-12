import { describe, expect, it, vi } from 'vitest';
import { criarClienteApi } from './index.ts';

describe('criarClienteApi', () => {
  it('faz o pedido ao caminho da API e devolve a resposta com tipos', async () => {
    const pedir = vi.fn<typeof fetch>(() =>
      Promise.resolve(Response.json({ estado: 'ok' }, { status: 200 })),
    );
    const cliente = criarClienteApi('http://servidor.test', pedir);

    const { data, error } = await cliente.GET('/api/saude');

    expect(error).toBeUndefined();
    expect(data).toEqual({ estado: 'ok' });
    const [pedido] = pedir.mock.calls[0] ?? [];
    expect(pedido instanceof Request ? pedido.url : pedido).toBe('http://servidor.test/api/saude');
  });
});
