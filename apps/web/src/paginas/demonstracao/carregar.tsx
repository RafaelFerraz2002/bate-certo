// O ecrã de carregar da demonstração (#189): escolher o SAF-T e os extratos (e, se quiser, a data e a
// conta) e reconciliar, ou usar o exemplo já carregado. A resposta fica na cache dos pedidos e o
// ecrã da reconciliação mostra-a. Nada se guarda no servidor.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useRouteContext } from '@tanstack/react-router';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/componentes/ui/button';
import type { PedidoDeReconciliacao } from './fonte';
import { CHAVE_DO_RESULTADO } from './resultado';

const CAMPO =
  'mt-1 block w-full rounded-md border bg-background px-3 py-2 text-sm file:mr-3 file:rounded-sm file:border-0 file:bg-secondary file:px-2 file:py-1';

function FicheirosDoExemplo() {
  const { demonstracao } = useRouteContext({ from: '__root__' });
  const ficheiros = useQuery({
    queryKey: ['demonstracao', 'ficheiros-do-exemplo'],
    queryFn: ({ signal }) => demonstracao.ficheirosDoExemplo(signal),
    staleTime: Infinity,
  });
  // A lista é só uma ajuda: sem ela, o botão do exemplo continua a funcionar.
  const lista = ficheiros.data?.ficheiros ?? [];
  if (lista.length === 0) return null;
  return (
    <div className="mt-4 text-sm">
      <p>Os ficheiros do exemplo, para os carregar à mão:</p>
      <ul className="mt-1 list-disc pl-5">
        {lista.map((ficheiro) => (
          <li key={ficheiro.nome}>
            <a
              href={demonstracao.enderecoDoFicheiro(ficheiro.nome)}
              download={ficheiro.nome}
              className="text-primary underline underline-offset-4"
            >
              {ficheiro.nome}
            </a>{' '}
            <span className="text-muted-foreground">({ficheiro.descricao})</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PaginaCarregar() {
  const { demonstracao } = useRouteContext({ from: '__root__' });
  const queryClient = useQueryClient();
  const navegar = useNavigate();
  const id = useId();
  const [falta, setFalta] = useState<string>();

  const reconciliar = useMutation({
    mutationFn: (pedido: PedidoDeReconciliacao) => demonstracao.reconciliar(pedido),
    onSuccess: async (resposta) => {
      queryClient.setQueryData(CHAVE_DO_RESULTADO, resposta);
      await navegar({ to: '/demonstracao/reconciliacao' });
    },
  });

  const saftRef = useRef<HTMLInputElement>(null);
  const extratosRef = useRef<HTMLInputElement>(null);
  const referenciaRef = useRef<HTMLInputElement>(null);
  const contaRef = useRef<HTMLInputElement>(null);

  function submeter(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const saft = saftRef.current?.files?.[0];
    const extratos = [...(extratosRef.current?.files ?? [])];
    if (!saft) {
      setFalta('Escolhe o SAF-T de contabilidade da empresa.');
      return;
    }
    if (extratos.length === 0) {
      setFalta('Escolhe pelo menos um extrato da conta.');
      return;
    }
    setFalta(undefined);
    reconciliar.mutate({
      saft,
      extratos,
      referencia: referenciaRef.current?.value,
      conta: contaRef.current?.value,
    });
  }

  const erro = falta ?? reconciliar.error?.message;

  return (
    <main className="mx-auto max-w-2xl p-8">
      <Link to="/" className="text-sm text-primary underline underline-offset-4">
        Início
      </Link>
      <h1 className="mt-4 text-3xl font-semibold">Reconciliação bancária</h1>
      <p className="mt-2 text-muted-foreground">
        Carrega o SAF-T de contabilidade da empresa e os extratos de uma conta, e vê o que bate
        certo e o que fica pendente. É uma demonstração: os ficheiros não ficam guardados.
      </p>

      <section aria-labelledby={`${id}-exemplo`} className="mt-8 rounded-lg border p-4">
        <h2 id={`${id}-exemplo`} className="text-lg font-semibold">
          Experimentar com o exemplo
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Uma empresa inventada, com um mês de movimentos e alguns casos difíceis de propósito.
        </p>
        <Button className="mt-3" onClick={() => void navegar({ to: '/demonstracao/exemplo' })}>
          Usar o exemplo
        </Button>
        <FicheirosDoExemplo />
      </section>

      <section aria-labelledby={`${id}-ficheiros`} className="mt-8">
        <h2 id={`${id}-ficheiros`} className="text-lg font-semibold">
          Carregar os ficheiros
        </h2>
        <form onSubmit={submeter} noValidate className="mt-3 space-y-5">
          <div>
            <label htmlFor={`${id}-saft`} className="font-medium">
              SAF-T de contabilidade
            </label>
            <p id={`${id}-saft-ajuda`} className="text-sm text-muted-foreground">
              O ficheiro XML, ou o ZIP que o traz.
            </p>
            <input
              id={`${id}-saft`}
              ref={saftRef}
              name="saft"
              type="file"
              accept=".xml,.zip"
              aria-describedby={`${id}-saft-ajuda`}
              className={CAMPO}
            />
          </div>
          <div>
            <label htmlFor={`${id}-extratos`} className="font-medium">
              Extratos
            </label>
            <p id={`${id}-extratos-ajuda`} className="text-sm text-muted-foreground">
              Um ou mais, da mesma conta, em MT940 ou em PDF (com texto ou digitalizado).
            </p>
            <input
              id={`${id}-extratos`}
              ref={extratosRef}
              name="extratos"
              type="file"
              multiple
              aria-describedby={`${id}-extratos-ajuda`}
              className={CAMPO}
            />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor={`${id}-referencia`} className="font-medium">
                Data de referência (opcional)
              </label>
              <p id={`${id}-referencia-ajuda`} className="text-sm text-muted-foreground">
                Sem data, o fim do último extrato.
              </p>
              <input
                id={`${id}-referencia`}
                ref={referenciaRef}
                name="referencia"
                type="date"
                aria-describedby={`${id}-referencia-ajuda`}
                className={CAMPO}
              />
            </div>
            <div>
              <label htmlFor={`${id}-conta`} className="font-medium">
                Conta 12 (opcional)
              </label>
              <p id={`${id}-conta-ajuda`} className="text-sm text-muted-foreground">
                Por exemplo 12101. Sem conta, a sugerida pelo IBAN.
              </p>
              <input
                id={`${id}-conta`}
                ref={contaRef}
                name="conta"
                type="text"
                inputMode="numeric"
                aria-describedby={`${id}-conta-ajuda`}
                className={CAMPO}
              />
            </div>
          </div>
          {erro ? (
            <p role="alert" className="rounded-md bg-red-50 px-4 py-3 text-red-900">
              {erro}
            </p>
          ) : null}
          <Button type="submit" disabled={reconciliar.isPending}>
            {reconciliar.isPending ? 'A ler os ficheiros…' : 'Reconciliar'}
          </Button>
        </form>
      </section>
    </main>
  );
}
