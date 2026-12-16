// A aplicação web (#164): o cliente da API, a cache dos pedidos e o router, desenhados num elemento.
import { criarClienteApi, type ClienteApi } from '@bate-certo/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, type RouterHistory } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { fonteDaApi, fonteLocal, type FonteDaDemonstracao } from './paginas/demonstracao/fonte';
import { criarRouter } from './rotas';

interface OpcoesDaApp {
  /** Por omissão, a API no mesmo servidor (/api/…). */
  readonly cliente?: ClienteApi;
  readonly queryClient?: QueryClient;
  /** Por omissão, o endereço do browser. */
  readonly history?: RouterHistory;
  /**
   * Por omissão, as rotas da demonstração na API; com VITE_DEMONSTRACAO_LOCAL=1 (só no `dev`, antes
   * de a API as ter), a resposta de exemplo.
   */
  readonly demonstracao?: FonteDaDemonstracao;
}

/** Desenha a aplicação em `elemento`. */
export function montar(elemento: HTMLElement, opcoes: OpcoesDaApp = {}): Root {
  // Uma só nova tentativa (em vez de 3, com esperas até 7 s): a aplicação corre na rede do gabinete,
  // e um erro que se repete mostra-se logo, com a opção de tentar outra vez.
  const queryClient =
    opcoes.queryClient ?? new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
  const cliente = opcoes.cliente ?? criarClienteApi();
  const demonstracao =
    opcoes.demonstracao ??
    (import.meta.env.VITE_DEMONSTRACAO_LOCAL === '1' ? fonteLocal() : fonteDaApi());
  const router = criarRouter({ queryClient, cliente, demonstracao }, opcoes.history);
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
