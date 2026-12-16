// A página inicial (#164): diz se o servidor está a responder, pela rota de saúde da API.
import { useQuery } from '@tanstack/react-query';
import { Link, useRouteContext } from '@tanstack/react-router';
import { Button } from '@/componentes/ui/button';
import { saudeDaApi } from '@/saude';

function EstadoDoServidor() {
  const { cliente } = useRouteContext({ from: '__root__' });
  const saude = useQuery(saudeDaApi(cliente));

  // Sem rede, o TanStack Query espera por ela antes de perguntar (e retoma sozinho).
  if (saude.isPaused) {
    return (
      <p role="status">Sem rede neste computador. A verificação retoma quando a rede voltar.</p>
    );
  }
  if (saude.isPending) return <p role="status">A verificar a ligação ao servidor…</p>;
  if (saude.isError) {
    return (
      <div role="status" className="flex flex-wrap items-center gap-3">
        <p>Sem ligação ao servidor.</p>
        <Button variant="outline" onClick={() => void saude.refetch()}>
          Tentar outra vez
        </Button>
      </div>
    );
  }
  return <p role="status">O servidor está a responder.</p>;
}

export function PaginaInicio() {
  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-3xl font-semibold">Bate Certo</h1>
      <p className="mt-2 text-muted-foreground">
        Conciliações bancárias, de contas correntes e do e-Fatura.
      </p>
      <section aria-label="Estado do servidor" className="mt-8">
        <EstadoDoServidor />
      </section>
      <Link
        to="/demonstracao"
        className="mt-8 inline-block text-primary underline underline-offset-4"
      >
        Experimentar a reconciliação bancária
      </Link>
    </main>
  );
}
