// O ecrã da reconciliação da demonstração (#189): o mapa (R10), os extratos lidos com os avisos, os
// movimentos que bateram certo, os pendentes com a nota (R11) e as sugestões, e o MT940 dos extratos
// em PDF para importar no Primavera. Só mostra o que a API devolve: não calcula nada.
import type {
  AvisoDaDemonstracao,
  EmparelhamentoDaDemonstracao,
  ExtratoDaDemonstracao,
  FicheiroDaDemonstracao,
  LinhaDaDemonstracao,
  MovimentoDaDemonstracao,
  PendenteDaDemonstracao,
  RespostaReconciliacaoDemonstracao,
} from '@bate-certo/contratos';
import { Link } from '@tanstack/react-router';
import { useId, type ReactNode } from 'react';
import { Button } from '@/componentes/ui/button';
import { cn } from '@/lib/utils';
import { data, euros } from './formatos';

interface Indices {
  readonly movimentos: ReadonlyMap<string, MovimentoDaDemonstracao>;
  readonly linhas: ReadonlyMap<string, LinhaDaDemonstracao>;
}

function indices(resposta: RespostaReconciliacaoDemonstracao): Indices {
  return {
    movimentos: new Map(
      resposta.extratos.flatMap((extrato) => extrato.movimentos.map((m) => [m.id, m] as const)),
    ),
    linhas: new Map(resposta.linhas.map((linha) => [linha.id, linha] as const)),
  };
}

function Seccao({ titulo, children }: { titulo: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mt-10">
      <h2 id={id} className="text-xl font-semibold">
        {titulo}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Valor({ valor, className }: { valor: number; className?: string }) {
  return (
    <span className={cn('whitespace-nowrap tabular-nums', valor < 0 && 'text-red-700', className)}>
      {euros(valor)}
    </span>
  );
}

function Etiqueta({ children }: { children: ReactNode }) {
  return (
    <span className="ml-2 inline-block rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">
      {children}
    </span>
  );
}

function Avisos({ avisos, vazio }: { avisos: readonly AvisoDaDemonstracao[]; vazio?: string }) {
  if (avisos.length === 0) {
    return vazio ? <p className="text-sm text-muted-foreground">{vazio}</p> : null;
  }
  return (
    <ul className="space-y-1">
      {avisos.map((aviso, i) => (
        <li key={`${aviso.tipo}-${i}`} className="rounded-md bg-amber-50 px-3 py-2 text-amber-950">
          {aviso.texto}
        </li>
      ))}
    </ul>
  );
}

function Mapa({ resposta }: { resposta: RespostaReconciliacaoDemonstracao }) {
  const { mapa, conta, abertura } = resposta;
  const linhas: readonly (readonly [string, string, number])[] = [
    ['', 'Saldo do banco', mapa.saldoBanco],
    ['+', 'Entradas na contabilidade que o banco ainda não mostra', mapa.pendContabD],
    ['−', 'Saídas na contabilidade que o banco ainda não mostra', mapa.pendContabC],
    ['−', 'Entradas no banco por lançar na contabilidade', mapa.pendBancoC],
    ['+', 'Saídas no banco por lançar na contabilidade', mapa.pendBancoD],
  ];
  return (
    <Seccao titulo="Mapa de reconciliação">
      <p
        role="status"
        className={cn(
          'rounded-md px-4 py-3 font-medium',
          mapa.reconciliado ? 'bg-green-50 text-green-900' : 'bg-red-50 text-red-900',
        )}
      >
        {mapa.reconciliado
          ? 'Bate certo: o saldo do banco mais os pendentes dá o saldo da contabilidade.'
          : `Não bate certo: falta explicar ${euros(mapa.diferenca)}.`}
      </p>
      <table className="mt-4 w-full max-w-2xl text-sm">
        <caption className="sr-only">Mapa de reconciliação a {data(resposta.referencia)}</caption>
        <tbody>
          {linhas.map(([sinal, texto, valor]) => (
            <tr key={texto} className="border-b">
              <th scope="row" className="py-2 text-left font-normal">
                <span aria-hidden="true" className="inline-block w-4">
                  {sinal}
                </span>
                {texto}
              </th>
              <td className="py-2 text-right">
                <Valor valor={valor} />
              </td>
            </tr>
          ))}
          <tr className="border-b font-medium">
            <th scope="row" className="py-2 text-left">
              <span aria-hidden="true" className="inline-block w-4">
                =
              </span>
              Saldo calculado
            </th>
            <td className="py-2 text-right">
              <Valor valor={mapa.saldoCalculado} />
            </td>
          </tr>
          <tr className="border-b">
            <th scope="row" className="py-2 text-left font-normal">
              <span className="inline-block w-4" />
              Saldo da contabilidade (conta {conta.codigo})
            </th>
            <td className="py-2 text-right">
              <Valor valor={mapa.saldoContab} />
            </td>
          </tr>
          <tr className="font-semibold">
            <th scope="row" className="py-2 text-left">
              <span className="inline-block w-4" />
              Diferença
            </th>
            <td className="py-2 text-right">
              <Valor valor={mapa.diferenca} />
            </td>
          </tr>
        </tbody>
      </table>
      <p className="mt-2 text-sm text-muted-foreground">
        {mapa.nPendentes === 1 ? '1 pendente' : `${mapa.nPendentes} pendentes`} a{' '}
        {data(resposta.referencia)}.
      </p>
      {abertura ? (
        <p className="mt-3 rounded-md bg-amber-50 px-4 py-3 text-amber-950">
          Diferença de abertura de {euros(abertura.diferenca)}: {abertura.texto}
        </p>
      ) : null}
    </Seccao>
  );
}

/** O PDF lido por OCR traz o aviso `leitura-ocr` da API: é digitalizado, não tem texto. */
function formatoDoExtrato(extrato: ExtratoDaDemonstracao): string {
  if (extrato.formato === 'mt940') return 'MT940';
  const porOcr = extrato.avisos.some((aviso) => aviso.tipo === 'leitura-ocr');
  return porOcr ? 'PDF digitalizado (lido por OCR)' : 'PDF com texto';
}

function Extrato({ extrato }: { extrato: ExtratoDaDemonstracao }) {
  const n = extrato.movimentos.length;
  return (
    <article className="rounded-lg border p-4">
      <h3 className="font-semibold">{extrato.ficheiro}</h3>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Formato</dt>
        <dd>{formatoDoExtrato(extrato)}</dd>
        {extrato.banco ? (
          <>
            <dt className="text-muted-foreground">Banco</dt>
            <dd>{extrato.banco}</dd>
          </>
        ) : null}
        {extrato.iban ? (
          <>
            <dt className="text-muted-foreground">IBAN</dt>
            <dd className="tabular-nums">{extrato.iban}</dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">Período</dt>
        <dd>
          {data(extrato.inicio)} a {data(extrato.fim)}
        </dd>
        <dt className="text-muted-foreground">Saldo inicial</dt>
        <dd>
          <Valor valor={extrato.saldoInicial} />
        </dd>
        <dt className="text-muted-foreground">Saldo final</dt>
        <dd>
          <Valor valor={extrato.saldoFinal} />
        </dd>
      </dl>
      <div className="mt-3">
        <Avisos avisos={extrato.avisos} vazio="Sem avisos: os saldos batem com os movimentos." />
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm">
          {n === 1 ? 'Ver o movimento' : `Ver os ${n} movimentos`}
        </summary>
        <table className="mt-2 w-full text-sm">
          <caption className="sr-only">Movimentos de {extrato.ficheiro}</caption>
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th scope="col" className="py-1 font-normal">
                Data
              </th>
              <th scope="col" className="py-1 font-normal">
                Descritivo
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Valor
              </th>
            </tr>
          </thead>
          <tbody>
            {extrato.movimentos.map((movimento) => (
              <tr key={movimento.id} className="border-b">
                <td className="py-1 whitespace-nowrap">{data(movimento.data)}</td>
                <td className="py-1">{movimento.descritivo}</td>
                <td className="py-1 text-right">
                  <Valor valor={movimento.valor} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </article>
  );
}

function DoBanco({ movimento }: { movimento: MovimentoDaDemonstracao }) {
  return (
    <>
      {data(movimento.data)} · {movimento.descritivo} · <Valor valor={movimento.valor} />
    </>
  );
}

function DaContabilidade({ linha }: { linha: LinhaDaDemonstracao }) {
  return (
    <>
      {data(linha.data)} · Diário {linha.diario}, doc. {linha.numeroDocumento} · {linha.descricao} ·{' '}
      <Valor valor={linha.valor} />
    </>
  );
}

function Emparelhados({
  emparelhamentos,
  indice,
}: {
  emparelhamentos: readonly EmparelhamentoDaDemonstracao[];
  indice: Indices;
}) {
  const n = emparelhamentos.length;
  if (n === 0) {
    return (
      <p className="text-muted-foreground">Nenhum movimento bateu certo com a contabilidade.</p>
    );
  }
  return (
    <details>
      <summary className="cursor-pointer">
        {n === 1 ? 'Ver o emparelhamento' : `Ver os ${n} emparelhamentos`}
      </summary>
      <table className="mt-2 w-full text-sm">
        <caption className="sr-only">Movimentos que bateram certo</caption>
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th scope="col" className="py-1 font-normal">
              Tipo
            </th>
            <th scope="col" className="py-1 font-normal">
              Banco
            </th>
            <th scope="col" className="py-1 font-normal">
              Contabilidade
            </th>
          </tr>
        </thead>
        <tbody>
          {emparelhamentos.map((par) => (
            <tr key={[...par.movimentos, ...par.linhas].join('-')} className="border-b align-top">
              <td className="py-2 pr-3 whitespace-nowrap">
                {par.tipo === 'um-para-um' ? 'Um para um' : 'Vários para um'}
              </td>
              <td className="py-2 pr-3">
                <ul>
                  {par.movimentos.map((id) => {
                    const movimento = indice.movimentos.get(id);
                    return <li key={id}>{movimento ? <DoBanco movimento={movimento} /> : id}</li>;
                  })}
                </ul>
              </td>
              <td className="py-2">
                <ul>
                  {par.linhas.map((id) => {
                    const linha = indice.linhas.get(id);
                    return <li key={id}>{linha ? <DaContabilidade linha={linha} /> : id}</li>;
                  })}
                </ul>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** A data, o texto e o valor de um pendente, do movimento ou da linha a que se refere. */
function elementoDoPendente(pendente: PendenteDaDemonstracao, indice: Indices) {
  if (pendente.lado === 'banco') {
    const movimento = indice.movimentos.get(pendente.id);
    return (
      movimento && { data: movimento.data, texto: movimento.descritivo, valor: movimento.valor }
    );
  }
  const linha = indice.linhas.get(pendente.id);
  return (
    linha && {
      data: linha.data,
      texto: `${linha.descricao} (diário ${linha.diario}, doc. ${linha.numeroDocumento})`,
      valor: linha.valor,
    }
  );
}

function NotaESugestoes({ pendente }: { pendente: PendenteDaDemonstracao }) {
  if (!pendente.nota && pendente.sugestoes.length === 0) {
    return <span className="text-muted-foreground">Sem par.</span>;
  }
  return (
    <>
      {pendente.nota ? <p>{pendente.nota.texto}</p> : null}
      {pendente.sugestoes.length > 0 ? (
        <ul className="space-y-1">
          {pendente.sugestoes.map((sugestao, i) => (
            <li key={`${sugestao.tipo}-${i}`} className="text-blue-900">
              {sugestao.texto}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

function LinhaDePendente({
  pendente,
  indice,
}: {
  pendente: PendenteDaDemonstracao;
  indice: Indices;
}) {
  const elemento = elementoDoPendente(pendente, indice);
  return (
    <tr className="border-b align-top">
      <td className="py-2 pr-3 whitespace-nowrap">{elemento ? data(elemento.data) : ''}</td>
      <td className="py-2">
        {elemento?.texto ?? pendente.id}
        {pendente.provavel ? <Etiqueta>Provável, a confirmar</Etiqueta> : null}
        {pendente.anterior ? <Etiqueta>Do período anterior</Etiqueta> : null}
      </td>
      <td className="py-2 text-right">{elemento ? <Valor valor={elemento.valor} /> : null}</td>
      <td className="py-2 pl-4">
        <NotaESugestoes pendente={pendente} />
      </td>
    </tr>
  );
}

function ListaDePendentes({
  titulo,
  pendentes,
  indice,
}: {
  titulo: string;
  pendentes: readonly PendenteDaDemonstracao[];
  indice: Indices;
}) {
  return (
    <div className="mt-4">
      <h3 className="font-semibold">
        {titulo} ({pendentes.length})
      </h3>
      {pendentes.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">Nenhum.</p>
      ) : (
        <table className="mt-2 w-full text-sm">
          <caption className="sr-only">{titulo}</caption>
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th scope="col" className="py-1 font-normal">
                Data
              </th>
              <th scope="col" className="py-1 font-normal">
                Descrição
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Valor
              </th>
              <th scope="col" className="py-1 pl-4 font-normal">
                Nota e sugestões
              </th>
            </tr>
          </thead>
          <tbody>
            {pendentes.map((pendente) => (
              <LinhaDePendente
                key={`${pendente.lado}-${pendente.id}`}
                pendente={pendente}
                indice={indice}
              />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Descarrega um ficheiro de texto com o nome dado. */
function descarregar(ficheiro: FicheiroDaDemonstracao) {
  const endereco = URL.createObjectURL(new Blob([ficheiro.conteudo], { type: 'text/plain' }));
  const ligacao = document.createElement('a');
  ligacao.href = endereco;
  ligacao.download = ficheiro.nome;
  ligacao.click();
  // Liberta-se depois: alguns browsers ainda leem o endereço logo a seguir ao clique.
  setTimeout(() => URL.revokeObjectURL(endereco), 0);
}

function Mt940({ ficheiros }: { ficheiros: readonly FicheiroDaDemonstracao[] }) {
  if (ficheiros.length === 0) {
    return (
      <p className="text-muted-foreground">
        Os extratos já vieram em MT940: não há nada a converter.
      </p>
    );
  }
  return (
    <>
      <p>Os extratos lidos de PDF, em MT940, prontos a importar no Primavera.</p>
      <ul className="mt-3 flex flex-wrap gap-3">
        {ficheiros.map((ficheiro) => (
          <li key={ficheiro.nome}>
            <Button variant="outline" onClick={() => descarregar(ficheiro)}>
              Descarregar {ficheiro.nome}
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Reconciliacao({ resposta }: { resposta: RespostaReconciliacaoDemonstracao }) {
  const indice = indices(resposta);
  const doBanco = resposta.pendentes.filter((p) => p.lado === 'banco');
  const daContabilidade = resposta.pendentes.filter((p) => p.lado === 'contabilidade');
  return (
    <main className="mx-auto max-w-5xl p-8">
      <Link to="/demonstracao" className="text-sm text-primary underline underline-offset-4">
        Carregar outros ficheiros
      </Link>
      <h1 className="mt-4 text-3xl font-semibold">Reconciliação bancária</h1>
      <p className="mt-2 text-lg">
        {resposta.empresa.nome} · ano {resposta.empresa.anoFiscal}
      </p>
      <p className="text-muted-foreground">
        Conta {resposta.conta.codigo} ({resposta.conta.descricao})
        {resposta.conta.sugerida ? ', sugerida pelo IBAN do extrato' : ''}, a{' '}
        {data(resposta.referencia)}
      </p>
      {resposta.avisos.length > 0 ? (
        <section aria-label="Avisos" className="mt-6">
          <Avisos avisos={resposta.avisos} />
        </section>
      ) : null}

      <Mapa resposta={resposta} />

      <Seccao titulo="Extratos lidos">
        <div className="grid gap-4">
          {resposta.extratos.map((extrato) => (
            <Extrato key={extrato.ficheiro} extrato={extrato} />
          ))}
        </div>
      </Seccao>

      <Seccao titulo="Bateram certo">
        <Emparelhados emparelhamentos={resposta.emparelhamentos} indice={indice} />
      </Seccao>

      <Seccao titulo="Pendentes">
        <p className="text-sm text-muted-foreground">
          O que ficou sem par, ou com o par do outro lado depois da data. As sugestões são só
          sugestões: não mudam nada.
        </p>
        <ListaDePendentes
          titulo="No banco, por lançar na contabilidade"
          pendentes={doBanco}
          indice={indice}
        />
        <ListaDePendentes
          titulo="Na contabilidade, por movimentar no banco"
          pendentes={daContabilidade}
          indice={indice}
        />
      </Seccao>

      <Seccao titulo="MT940 para o Primavera">
        <Mt940 ficheiros={resposta.mt940} />
      </Seccao>
    </main>
  );
}
