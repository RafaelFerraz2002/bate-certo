// A aplicação inteira num DOM simulado (#164): a página inicial com a rota de saúde, a página de
// endereço desconhecido e o arranque pelo index.html. O servidor responde por um `fetch` de teste.
import { criarClienteApi } from '@bate-certo/api-client';
import { onlineManager, QueryClient } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { montar } from './app';

const montadas: Root[] = [];

afterEach(() => {
  act(() => montadas.splice(0).forEach((raiz) => raiz.unmount()));
  document.body.replaceChildren();
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

const respostaOk = () => Response.json({ estado: 'ok' });
const semServidor = () => Promise.reject(new TypeError('Failed to fetch'));

/** Desenha a app no endereço `caminho`, com as respostas de `pedir` no lugar do servidor. */
function abrir(caminho: string, pedir: typeof fetch) {
  const elemento = document.body.appendChild(document.createElement('div'));
  act(() => {
    montadas.push(
      montar(elemento, {
        cliente: criarClienteApi('http://servidor.test', pedir),
        // Sem novas tentativas: um erro aparece logo.
        queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
        history: createMemoryHistory({ initialEntries: [caminho] }),
      }),
    );
  });
}

describe('página inicial', () => {
  it('pergunta à API pela rota de saúde e diz que o servidor está a responder', async () => {
    const pedir = vi.fn<typeof fetch>(() => Promise.resolve(respostaOk()));
    abrir('/', pedir);

    expect(await screen.findByRole('heading', { level: 1, name: 'Bate Certo' })).toBeTruthy();
    expect(await screen.findByText('O servidor está a responder.')).toBeTruthy();
    const [pedido] = pedir.mock.calls[0] ?? [];
    expect(pedido instanceof Request ? pedido.url : pedido).toBe('http://servidor.test/api/saude');
  });

  it('enquanto espera pela resposta, diz que está a verificar', async () => {
    abrir('/', () => new Promise<Response>(() => {}));

    expect((await screen.findByRole('status')).textContent).toBe(
      'A verificar a ligação ao servidor…',
    );
  });

  it('sem servidor, diz que não há ligação e deixa tentar outra vez', async () => {
    const pedir = vi.fn<typeof fetch>(semServidor);
    abrir('/', pedir);

    expect(await screen.findByText('Sem ligação ao servidor.')).toBeTruthy();

    pedir.mockImplementation(() => Promise.resolve(respostaOk()));
    await userEvent.click(screen.getByRole('button', { name: 'Tentar outra vez' }));
    expect(await screen.findByText('O servidor está a responder.')).toBeTruthy();
  });

  it('ao tentar outra vez, volta a dizer que está a verificar até haver resposta', async () => {
    const pedir = vi.fn<typeof fetch>(semServidor);
    abrir('/', pedir);
    expect(await screen.findByText('Sem ligação ao servidor.')).toBeTruthy();

    pedir.mockImplementation(() => new Promise<Response>(() => {}));
    await userEvent.click(screen.getByRole('button', { name: 'Tentar outra vez' }));

    expect((await screen.findByRole('status')).textContent).toBe(
      'A verificar a ligação ao servidor…',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('volta a perguntar de 30 em 30 segundos, e mostra quando o servidor deixa de responder', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const pedir = vi.fn<typeof fetch>(() => Promise.resolve(respostaOk()));
    abrir('/', pedir);
    expect(await screen.findByText('O servidor está a responder.')).toBeTruthy();

    pedir.mockImplementation(semServidor);
    await act(() => vi.advanceTimersByTimeAsync(30_000));

    expect(await screen.findByText('Sem ligação ao servidor.')).toBeTruthy();
  });

  it('sem rede no computador, diz que retoma quando a rede voltar', async () => {
    onlineManager.setOnline(false);
    abrir('/', () => Promise.resolve(respostaOk()));

    expect((await screen.findByRole('status')).textContent).toBe(
      'Sem rede neste computador. A verificação retoma quando a rede voltar.',
    );

    act(() => onlineManager.setOnline(true));
    expect(await screen.findByText('O servidor está a responder.')).toBeTruthy();
  });

  it('uma resposta de erro da API conta como sem ligação', async () => {
    abrir('/', () => Promise.resolve(Response.json({ message: 'erro' }, { status: 500 })));

    expect(await screen.findByText('Sem ligação ao servidor.')).toBeTruthy();
  });

  it('uma resposta 200 sem corpo conta como sem ligação', async () => {
    abrir('/', () => Promise.resolve(new Response(null, { status: 200 })));

    expect(await screen.findByText('Sem ligação ao servidor.')).toBeTruthy();
  });
});

describe('endereço desconhecido', () => {
  it('mostra que a página não existe e leva de volta ao início', async () => {
    abrir('/empresas/1', () => Promise.resolve(respostaOk()));

    expect(await screen.findByRole('heading', { name: 'Página não encontrada' })).toBeTruthy();
    await userEvent.click(screen.getByRole('link', { name: 'Voltar ao início' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Bate Certo' })).toBeTruthy();
  });
});

describe('arranque pelo index.html', () => {
  // O pedido à API (relativo, /api/saude) só se vê no browser: o `fetch` do Node recusa endereços
  // relativos. Fica para o teste ponta a ponta (e2e/inicio.e2e.ts).
  it('desenha a app no <div id="raiz">', async () => {
    const raiz = document.body.appendChild(document.createElement('div'));
    raiz.id = 'raiz';
    const { montada } = await act(() => import('./main'));
    if (montada) montadas.push(montada);

    expect(raiz.querySelector('h1')?.textContent).toBe('Bate Certo');
  });
});
