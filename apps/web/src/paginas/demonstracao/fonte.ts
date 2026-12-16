// De onde vêm as reconciliações da demonstração (#189): as rotas /api/demonstracao/… do contrato
// (`@bate-certo/contratos`, demonstracao.ts), ou a resposta de exemplo, para trabalhar sem a API.
//
// Os pedidos vão por `fetch`, e não pelo `@bate-certo/api-client`: as rotas da demonstração só
// existem no branch de demonstração e o documento OpenAPI do cliente ainda não as tem. A resposta
// valida-se pelo contrato, por isso um servidor que responda outra coisa dá um erro claro.
import {
  CAMPOS_DO_PEDIDO,
  erroDaDemonstracao,
  ficheirosDoExemplo,
  respostaReconciliacaoDemonstracao,
  type FicheirosDoExemplo,
  type RespostaReconciliacaoDemonstracao,
} from '@bate-certo/contratos';
import { RESPOSTA_DE_EXEMPLO } from './exemplo';

/** O que se envia para reconciliar: um SAF-T, um ou mais extratos e, se quiser, a data e a conta. */
export interface PedidoDeReconciliacao {
  readonly saft: File;
  readonly extratos: readonly File[];
  /** AAAA-MM-DD; vazio, o fim do último extrato. */
  readonly referencia?: string;
  /** Por exemplo 12101; vazio, a conta sugerida para o IBAN. */
  readonly conta?: string;
}

export interface FonteDaDemonstracao {
  /** A reconciliação dos ficheiros fictícios já carregados. */
  exemplo(signal?: AbortSignal): Promise<RespostaReconciliacaoDemonstracao>;
  /** A reconciliação dos ficheiros escolhidos. */
  reconciliar(pedido: PedidoDeReconciliacao): Promise<RespostaReconciliacaoDemonstracao>;
  /** Os ficheiros fictícios do exemplo, para os descarregar e carregar à mão. */
  ficheirosDoExemplo(signal?: AbortSignal): Promise<FicheirosDoExemplo>;
  /** O endereço de um ficheiro do exemplo. */
  enderecoDoFicheiro(nome: string): string;
}

/** Um erro com uma mensagem já escrita para mostrar. */
export class ErroDaDemonstracao extends Error {
  override name = 'ErroDaDemonstracao';
}

const SEM_LIGACAO = 'Sem ligação ao servidor. Confirma que a API está a correr e tenta outra vez.';
const DESLIGADA =
  'A demonstração não está ligada neste servidor. Arranca a API com BATE_CERTO_DEMONSTRACAO=1.';
const RESPOSTA_INESPERADA = 'O servidor respondeu, mas não com uma reconciliação. Tenta outra vez.';

/** O que se usa de um schema Zod do contrato (a web não depende do Zod diretamente). */
interface Esquema<T> {
  safeParse(valor: unknown): { success: true; data: T } | { success: false; error: unknown };
}

/** As rotas da demonstração na API em `base` (vazio: o mesmo servidor). */
export function fonteDaApi(base = '', pedir: typeof fetch = fetch): FonteDaDemonstracao {
  const raiz = `${base}/api/demonstracao`;

  async function pedirJson<T>(caminho: string, esquema: Esquema<T>, init?: RequestInit) {
    let resposta: Response;
    try {
      resposta = await pedir(`${raiz}${caminho}`, init);
    } catch (erro) {
      if (erro instanceof DOMException && erro.name === 'AbortError') throw erro;
      throw new ErroDaDemonstracao(SEM_LIGACAO, { cause: erro });
    }
    const corpo: unknown = await resposta.json().catch(() => undefined);
    if (!resposta.ok) {
      const erro = erroDaDemonstracao.safeParse(corpo);
      if (erro.success) throw new ErroDaDemonstracao(erro.data.mensagem);
      throw new ErroDaDemonstracao(resposta.status === 404 ? DESLIGADA : RESPOSTA_INESPERADA);
    }
    const lida = esquema.safeParse(corpo);
    if (!lida.success) throw new ErroDaDemonstracao(RESPOSTA_INESPERADA, { cause: lida.error });
    return lida.data;
  }

  return {
    exemplo: (signal) =>
      pedirJson('/exemplo', respostaReconciliacaoDemonstracao, signal ? { signal } : undefined),
    reconciliar: (pedido) =>
      pedirJson('/reconciliacao', respostaReconciliacaoDemonstracao, {
        method: 'POST',
        body: formulario(pedido),
      }),
    ficheirosDoExemplo: (signal) =>
      pedirJson('/exemplo/ficheiros', ficheirosDoExemplo, signal ? { signal } : undefined),
    enderecoDoFicheiro: (nome) => `${raiz}/exemplo/ficheiros/${encodeURIComponent(nome)}`,
  };
}

/** O pedido multipart, com os nomes dos campos do contrato. Os campos vazios não vão. */
export function formulario(pedido: PedidoDeReconciliacao): FormData {
  const dados = new FormData();
  dados.append(CAMPOS_DO_PEDIDO.saft, pedido.saft);
  for (const extrato of pedido.extratos) dados.append(CAMPOS_DO_PEDIDO.extratos, extrato);
  const referencia = pedido.referencia?.trim();
  if (referencia) dados.append(CAMPOS_DO_PEDIDO.referencia, referencia);
  const conta = pedido.conta?.trim();
  if (conta) dados.append(CAMPOS_DO_PEDIDO.conta, conta);
  return dados;
}

/**
 * Sem API: o exemplo é a resposta de exemplo, e reconciliar devolve-a também (os ficheiros não se
 * leem). Só para trabalhar na web antes de a API ter as rotas (VITE_DEMONSTRACAO_LOCAL=1).
 */
export function fonteLocal(): FonteDaDemonstracao {
  return {
    exemplo: () => Promise.resolve(RESPOSTA_DE_EXEMPLO),
    reconciliar: () => Promise.resolve(RESPOSTA_DE_EXEMPLO),
    ficheirosDoExemplo: () => Promise.resolve({ ficheiros: [] }),
    enderecoDoFicheiro: (nome) => `#${encodeURIComponent(nome)}`,
  };
}
