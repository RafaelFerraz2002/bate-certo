// A app inteira a escutar numa porta (#163): a rota de saúde e o prefixo /api.

import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { criarApp } from './app.ts';
import { urlDaBaseDeTeste } from '../testes/url-da-base.ts';

let app: INestApplication;
let endereco: string;

beforeAll(async () => {
  app = await criarApp({
    baseDeDados: urlDaBaseDeTeste(inject('pgApp')),
    porta: 0,
    endereco: '127.0.0.1',
    logs: { nivel: 'silent', ficheiro: 'nao-se-escreve.log' },
  });
  await app.listen(0, '127.0.0.1');
  endereco = await app.getUrl();
});

afterAll(async () => {
  await app.close();
});

describe('a app', () => {
  it('responde em GET /api/saude', async () => {
    const resposta = await fetch(`${endereco}/api/saude`);
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({ estado: 'ok' });
  });

  it('só tem as rotas debaixo de /api', async () => {
    expect((await fetch(`${endereco}/saude`)).status).toBe(404);
  });
});
