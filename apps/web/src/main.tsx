// Ponto de entrada da web (#164): desenha a aplicação no <div id="raiz"> do index.html.
import { criarClienteApi, type ClienteApi } from '@bate-certo/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, type RouterHistory } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { criarRouter } from './rotas';
import './estilos.css';

interface OpcoesDaApp {
  /** Por omissão, a API no mesmo servidor (/api/…). */
  readonly cliente?: ClienteApi;
  readonly queryClient?: QueryClient;
  /** Por omissão, o endereço do browser. */
  readonly history?: RouterHistory;
}

/** Desenha a aplicação em `elemento`. */
export function montar(elemento: HTMLElement, opcoes: OpcoesDaApp = {}): Root {
  const queryClient = opcoes.queryClient ?? new QueryClient();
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

const elemento = document.getElementById('raiz');
if (elemento) montar(elemento);
