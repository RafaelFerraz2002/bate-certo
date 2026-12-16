// As duas formas de chegar ao ecrã da reconciliação da demonstração (#189): a dos ficheiros
// carregados (a resposta que o ecrã de carregar deixou na cache) e a do exemplo (pedida à API).
import type { RespostaReconciliacaoDemonstracao } from '@bate-certo/contratos';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Link, useRouteContext } from '@tanstack/react-router';
import { Button } from '@/componentes/ui/button';
import { Reconciliacao } from './reconciliacao';

/** Onde fica a última reconciliação dos ficheiros carregados. */
export const CHAVE_DO_RESULTADO = ['demonstracao', 'reconciliacao'] as const;

function SemResultado() {
  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-2xl font-semibold">Ainda não há reconciliação</h1>
      <p className="mt-2 text-muted-foreground">
        Os ficheiros não ficam guardados: ao recarregar a página, carregam-se outra vez.
      </p>
      <Link
        to="/demonstracao"
        className="mt-4 inline-block text-primary underline underline-offset-4"
      >
        Carregar os ficheiros
      </Link>
    </main>
  );
}

export function PaginaResultado() {
  // Só lê da cache (skipToken: nunca pede), e fica com a resposta enquanto a página estiver aberta.
  const { data } = useQuery<RespostaReconciliacaoDemonstracao>({
    queryKey: CHAVE_DO_RESULTADO,
    queryFn: skipToken,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ? <Reconciliacao resposta={data} /> : <SemResultado />;
}

export function PaginaExemplo() {
  const { demonstracao } = useRouteContext({ from: '__root__' });
  const exemplo = useQuery({
    queryKey: ['demonstracao', 'exemplo'],
    queryFn: ({ signal }) => demonstracao.exemplo(signal),
    staleTime: Infinity,
  });

  if (exemplo.data) return <Reconciliacao resposta={exemplo.data} />;
  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-2xl font-semibold">Reconciliação bancária do exemplo</h1>
      {exemplo.isError ? (
        <div role="alert" className="mt-4 space-y-3">
          <p>{exemplo.error.message}</p>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" onClick={() => void exemplo.refetch()}>
              Tentar outra vez
            </Button>
            <Link to="/demonstracao" className="text-primary underline underline-offset-4">
              Voltar
            </Link>
          </div>
        </div>
      ) : (
        <p role="status" className="mt-4">
          A ler os ficheiros do exemplo…
        </p>
      )}
    </main>
  );
}
