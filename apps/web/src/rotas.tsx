// As rotas da web (TanStack Router, #164; ADR-001, secção 4), definidas no código. Cada ecrã novo é
// uma `createRoute` filha da raiz. O que todas as rotas usam (o cliente da API e a cache dos pedidos)
// chega pelo contexto do router.
import type { ClienteApi } from '@bate-certo/api-client';
import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Link,
  Outlet,
  type RouterHistory,
} from '@tanstack/react-router';
import { PaginaCarregar } from './paginas/demonstracao/carregar';
import type { FonteDaDemonstracao } from './paginas/demonstracao/fonte';
import { PaginaExemplo, PaginaResultado } from './paginas/demonstracao/resultado';
import { PaginaInicio } from './paginas/inicio';

export interface ContextoDasRotas {
  readonly queryClient: QueryClient;
  readonly cliente: ClienteApi;
  /** As reconciliações da demonstração ao gabinete (#189). */
  readonly demonstracao: FonteDaDemonstracao;
}

function PaginaNaoEncontrada() {
  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-2xl font-semibold">Página não encontrada</h1>
      <p className="mt-2 text-muted-foreground">Este endereço não existe no Bate Certo.</p>
      <Link to="/" className="mt-4 inline-block text-primary underline underline-offset-4">
        Voltar ao início
      </Link>
    </main>
  );
}

const raiz = createRootRouteWithContext<ContextoDasRotas>()({
  component: Outlet,
  notFoundComponent: PaginaNaoEncontrada,
});

const inicio = createRoute({ getParentRoute: () => raiz, path: '/', component: PaginaInicio });

// A demonstração ao gabinete (#189): carregar os ficheiros, a reconciliação deles e a do exemplo.
const demonstracao = createRoute({
  getParentRoute: () => raiz,
  path: '/demonstracao',
  component: PaginaCarregar,
});
const reconciliacao = createRoute({
  getParentRoute: () => raiz,
  path: '/demonstracao/reconciliacao',
  component: PaginaResultado,
});
const exemplo = createRoute({
  getParentRoute: () => raiz,
  path: '/demonstracao/exemplo',
  component: PaginaExemplo,
});

const arvore = raiz.addChildren([inicio, demonstracao, reconciliacao, exemplo]);

/** Cria o router. Nos testes, `history` é um histórico em memória (`createMemoryHistory`). */
export function criarRouter(contexto: ContextoDasRotas, history?: RouterHistory) {
  return createRouter({ routeTree: arvore, context: contexto, history });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof criarRouter>;
  }
}
