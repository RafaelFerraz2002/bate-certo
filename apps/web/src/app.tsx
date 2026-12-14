// A aplicação web (#164): o cliente da API, a cache dos pedidos e o router, desenhados num elemento.
import { criarClienteApi, type ClienteApi } from '@bate-certo/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, type RouterHistory } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { criarRouter } from './rotas';

interface OpcoesDaApp {
  /** Por omissão, a API no mesmo servidor (/api/…). */
  readonly cliente?: ClienteApi;
  readonly queryClient?: QueryClient;
  /** Por omissão, o endereço do browser. */
  readonly history?: RouterHistory;
}

/** Desenha a aplicação em `elemento`. */
export function montar(elemento: HTMLElement, opcoes: OpcoesDaApp = {}): Root {
  // Uma só nova tentativa (em vez de 3, com esperas até 7 s): a aplicação corre na rede do gabinete,
  // e um erro que se repete mostra-se logo, com a opção de tentar outra vez.
  const queryClient =
    opcoes.queryClient ?? new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
  const cliente = opcoes.cliente ?? criarClienteApi();
  const router = criarRouter({ queryClient, cliente }, opcoes.history);
  const raiz = createRoot(elemento);
  raiz.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
  return raiz;
}
