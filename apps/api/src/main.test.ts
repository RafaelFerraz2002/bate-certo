import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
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

// Os logs dos testes ficam numa pasta temporária (#50).
let pasta: string;

beforeAll(async () => {
  pasta = await mkdtemp(join(tmpdir(), 'bate-certo-main-'));
});

afterAll(async () => {
  await rm(pasta, { recursive: true, force: true });
});

describe('arrancar', () => {
  it('lê a configuração, põe o servidor a escutar na porta pedida e escreve os logs no ficheiro', async () => {
    const porta = await portaLivre();
    const ficheiro = join(pasta, 'logs', 'api.log');
    const app = await arrancar({
      BATE_CERTO_PG_APP: urlDaBaseDeTeste(inject('pgApp')),
      BATE_CERTO_PORTA: String(porta),
      BATE_CERTO_LOG_NIVEL: 'info',
      BATE_CERTO_LOG_FICHEIRO: ficheiro,
    });
    try {
      const resposta = await fetch(`http://127.0.0.1:${porta}/api/saude`);
      expect(resposta.status).toBe(200);
    } finally {
      await app.close();
    }
    const logs = await readFile(ficheiro, 'utf8');
    expect(logs).toContain('"msg":"Nest application successfully started"');
    expect(logs).toContain('"url":"/api/saude"');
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
        BATE_CERTO_LOG_NIVEL: 'silent',
        // O ficheiro abre-se mesmo sem escrever nada: fica na pasta temporária.
        BATE_CERTO_LOG_FICHEIRO: join(pasta, 'falha-arranque.log'),
      }),
    ).rejects.toThrow();
  });
});
