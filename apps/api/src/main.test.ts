import { createServer } from 'node:net';
import { describe, expect, inject, it } from 'vitest';
import { ErroDeConfiguracao } from './config/index.ts';
import { arrancar, arrancarOuExplicar } from './main.ts';
import { urlDaBaseDeTeste } from '../testes/url-da-base.ts';

/** Uma porta livre, pedida ao sistema operativo. */
async function portaLivre(): Promise<number> {
  const servidor = createServer();
  await new Promise<void>((pronto) => servidor.listen(0, '127.0.0.1', pronto));
  const endereco = servidor.address();
  await new Promise((fechado) => servidor.close(fechado));
  if (endereco === null || typeof endereco === 'string') throw new Error('Sem porta.');
  return endereco.port;
}

describe('arrancar', () => {
  it('lê a configuração e põe o servidor a escutar na porta pedida', async () => {
    const porta = await portaLivre();
    const app = await arrancar({
      BATE_CERTO_PG_APP: urlDaBaseDeTeste(inject('pgApp')),
      BATE_CERTO_PORTA: String(porta),
    });
    try {
      app.useLogger(false);
      const resposta = await fetch(`http://127.0.0.1:${porta}/api/saude`);
      expect(resposta.status).toBe(200);
    } finally {
      await app.close();
    }
  });

  it('não arranca sem configuração', async () => {
    await expect(arrancar({})).rejects.toBeInstanceOf(ErroDeConfiguracao);
  });

  it('explica o problema da configuração e devolve o código de saída 1', async () => {
    const erros: string[] = [];
    expect(await arrancarOuExplicar({}, (texto) => erros.push(texto))).toBe(1);
    expect(erros[0]).toContain('BATE_CERTO_PG_APP: em falta');
  });

  it('não esconde outros erros do arranque', async () => {
    await expect(
      arrancarOuExplicar({
        BATE_CERTO_PG_APP: 'postgres://localhost/x',
        BATE_CERTO_ENDERECO: '256.0.0.1',
      }),
    ).rejects.toThrow();
  });
});
