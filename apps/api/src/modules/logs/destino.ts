// O ficheiro onde se escrevem os logs técnicos (ADR-001; ADR-002, `logs\` no servidor; #50).
// A rotação fica para o serviço no servidor (#54).

import { destination, type DestinationStream } from 'pino';

/** Um destino dos logs que se fecha quando a app pára. */
export interface Destino extends DestinationStream {
  /** Fecha o ficheiro. O que chegar depois perde-se, em vez de falhar. */
  fechar(): Promise<void>;
}

/** O destino sem ficheiro: não escreve nada (o gerador do OpenAPI, os testes que não leem os logs). */
export const DESTINO_VAZIO: Destino = Object.freeze({
  write: () => undefined,
  fechar: () => Promise.resolve(),
});

/** Onde se avisa que os logs deixaram de se escrever: a consola, que o serviço guarda (#54). */
type Avisar = (texto: string) => void;

/**
 * Ignora os erros da própria consola. Sem isto, um aviso que a consola não consegue escrever (o
 * disco cheio também para ela, um pipe fechado) era um evento `error` sem tratamento, e a API caía.
 */
const ignorarErroDaConsola = (): void => undefined;

const avisarNaConsola: Avisar = (texto) => {
  if (!process.stderr.listeners('error').includes(ignorarErroDaConsola)) {
    process.stderr.on('error', ignorarErroDaConsola);
  }
  process.stderr.write(`${texto}\n`);
};

/**
 * Abre `ficheiro` para acrescentar, e cria as pastas que faltam. A escrita é síncrona: com o volume
 * de um gabinete não pesa, e a última linha antes de o processo cair fica sempre no ficheiro.
 *
 * Se a escrita falhar (o disco cheio, o ficheiro apagado), a API continua: os logs param, e avisa-se
 * uma vez em `avisar`, só com o código do erro.
 */
export function abrirDestino(ficheiro: string, avisar: Avisar = avisarNaConsola): Destino {
  return destinoDe(destination({ dest: ficheiro, mkdir: true, sync: true }), avisar);
}

/** O `Destino` de um ficheiro já aberto pelo pino. Separado do `abrirDestino` para os testes. */
export function destinoDe(
  aberto: ReturnType<typeof destination>,
  avisar: Avisar = avisarNaConsola,
): Destino {
  let parado = false;
  let fechou: () => void = () => undefined;
  // Acaba com o `close` ou com um erro: se o próprio fecho falhar, o pino não emite o `close`, e a
  // app ficava à espera dele ao parar.
  const fechado = new Promise<void>((resolver) => {
    fechou = resolver;
  });
  aberto.once('close', () => fechou());
  aberto.on('error', (erro: NodeJS.ErrnoException) => {
    fechou();
    if (parado) return;
    parado = true;
    avisar(`Os logs técnicos deixaram de se escrever (${erro.code ?? erro.name}).`);
  });
  let pedidoDeFecho: Promise<void> | undefined;
  return {
    write(linha: string): void {
      // Um pedido que acaba depois de a app parar ainda escreve a sua linha: perde-se.
      if (!parado && pedidoDeFecho === undefined) aberto.write(linha);
    },
    fechar(): Promise<void> {
      if (pedidoDeFecho === undefined && parado) {
        // Depois de uma falha, o que ficou por escrever não se escreve, e o fecho pode falhar também
        // (vai para o mesmo aviso, já dado): não se espera por ele.
        aberto.destroy();
        pedidoDeFecho = Promise.resolve();
      } else if (pedidoDeFecho === undefined) {
        aberto.end();
        pedidoDeFecho = fechado;
      }
      return pedidoDeFecho;
    },
  };
}
