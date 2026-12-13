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

/**
 * Abre `ficheiro` para acrescentar, e cria as pastas que faltam. A escrita é síncrona: com o volume
 * de um gabinete não pesa, e a última linha antes de o processo cair fica sempre no ficheiro.
 */
export function abrirDestino(ficheiro: string): Destino {
  const aberto = destination({ dest: ficheiro, mkdir: true, sync: true });
  let fechado = false;
  return {
    write(linha: string): void {
      // Um pedido que acaba depois de a app parar ainda escreve a sua linha: perde-se.
      if (!fechado) aberto.write(linha);
    },
    async fechar(): Promise<void> {
      if (fechado) return;
      fechado = true;
      await new Promise((fechou) => {
        aberto.once('close', fechou);
        aberto.end();
      });
    },
  };
}
