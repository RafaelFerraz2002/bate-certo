// A API serve a web compilada (#164; ADR-001, secção 3): os ficheiros da pasta, e o index.html nas
// rotas da aplicação, mas nunca nas de /api.

import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import type { ConfiguracaoDosLogs } from '../../config/index.ts';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { criarApp } from '../../app.ts';
import { urlDaBaseDeTeste } from '../../../testes/url-da-base.ts';

const INDEX = '<!doctype html><title>Bate Certo</title><div id="raiz"></div>';
const SCRIPT = 'console.log("web");';

async function appComWeb(
  web: string | undefined,
  logs: ConfiguracaoDosLogs = { nivel: 'silent' },
): Promise<{ app: INestApplication; url: string }> {
  const app = await criarApp({
    baseDeDados: urlDaBaseDeTeste(inject('pgApp')),
    porta: 0,
    endereco: '127.0.0.1',
    logs,
    web,
  });
  await app.listen(0, '127.0.0.1');
  return { app, url: await app.getUrl() };
}

/**
 * GET com o caminho tal como está, sem o `fetch` o normalizar antes de o enviar (o `fetch` trata
 * `%2E%2E` como `..`), como um cliente que não normaliza.
 */
function getCru(url: string, caminho: string): Promise<{ status: number; corpo: string }> {
  return new Promise((resolver, rejeitar) => {
    const pedido = request(new URL(url), { path: caminho }, (resposta) => {
      let corpo = '';
      resposta.setEncoding('utf8');
      resposta.on('data', (bocado: string) => (corpo += bocado));
      resposta.on('end', () => resolver({ status: resposta.statusCode ?? 0, corpo }));
    });
    pedido.on('error', rejeitar);
    pedido.end();
  });
}

describe('com a web compilada', () => {
  let pasta: string;
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    pasta = mkdtempSync(join(tmpdir(), 'bate-certo-web-'));
    mkdirSync(join(pasta, 'assets'));
    writeFileSync(join(pasta, 'index.html'), INDEX);
    writeFileSync(join(pasta, 'assets', 'app-1234.js'), SCRIPT);
    // Um ficheiro da web com o caminho de uma rota da API (por exemplo, vindo de public/api/).
    mkdirSync(join(pasta, 'api'));
    writeFileSync(join(pasta, 'api', 'nao-existe'), 'FICHEIRO');
    // Outro ficheiro fora de assets/, que também nunca se serve.
    writeFileSync(join(pasta, 'segredo.txt'), 'SEGREDO');
    ({ app, url } = await appComWeb(pasta));
  });

  afterAll(async () => {
    await app.close();
    rmSync(pasta, { recursive: true, force: true });
  });

  it('devolve o index.html na raiz', async () => {
    const resposta = await fetch(url);
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get('content-type')).toContain('text/html');
    expect(await resposta.text()).toBe(INDEX);
  });

  it('devolve o index.html nas rotas da aplicação, para o router da web', async () => {
    for (const caminho of ['/empresas', '/empresas/12/movimentos', '/empresas?mes=2026-02']) {
      const resposta = await fetch(`${url}${caminho}`);
      expect(resposta.status).toBe(200);
      expect(await resposta.text()).toBe(INDEX);
    }
  });

  it('serve os ficheiros compilados', async () => {
    const resposta = await fetch(`${url}/assets/app-1234.js`);
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get('content-type')).toContain('javascript');
    expect(await resposta.text()).toBe(SCRIPT);
  });

  it('um ficheiro compilado que não existe dá 404, e não o index.html', async () => {
    // Um separador aberto antes de uma atualização pede os ficheiros da versão anterior.
    for (const caminho of ['/assets/app-antiga.js', '/assets/estilos-antigos.css', '/assets']) {
      const resposta = await fetch(`${url}${caminho}`);
      expect(resposta.status, caminho).toBe(404);
      expect(await resposta.text(), caminho).not.toBe(INDEX);
    }
  });

  it('as rotas de /api continuam a ser da API', async () => {
    const saude = await fetch(`${url}/api/saude`);
    expect(await saude.json()).toEqual({ estado: 'ok' });
  });

  it('uma rota de /api que não existe dá 404 da API, e não o index.html', async () => {
    // As empresas são uma rota da API desde o #52: o caminho com algarismos e query é outro.
    for (const caminho of ['/api', '/api/', '/api/nao-existe', '/api/nao-existe/12?mes=2026-02']) {
      const resposta = await fetch(`${url}${caminho}`);
      expect(resposta.status, caminho).toBe(404);
      expect(resposta.headers.get('content-type'), caminho).toContain('application/json');
    }
  });

  it('um ficheiro da web dentro de /api nunca se serve: as rotas de /api são só da API', async () => {
    for (const caminho of ['/api/nao-existe', '/API/nao-existe', '/Api/nao-existe']) {
      const resposta = await fetch(`${url}${caminho}`);
      expect(resposta.status, caminho).toBe(404);
      expect(resposta.headers.get('content-type'), caminho).toContain('application/json');
    }
    expect(await (await fetch(`${url}/API/saude`)).json()).toEqual({ estado: 'ok' });
  });

  it('nenhum caminho chega a um ficheiro da pasta fora de assets/', async () => {
    const caminhos = [
      '/segredo.txt',
      '/%61pi/nao-existe',
      '//api/nao-existe',
      '/./api/nao-existe',
      '/api%2Fnao-existe',
      '/api%5Cnao-existe',
      // O Windows ignora os pontos e espaços no fim de cada pasta e abre a pasta pelo seu fluxo.
      '/api./nao-existe',
      '/api%20/nao-existe',
      '/%20/api/nao-existe',
      '/api::$INDEX_ALLOCATION/nao-existe',
      '/api/%2E%2E/segredo.txt',
      '/assets/%2E%2E/api/nao-existe',
      '/assets/..%5Capi%5Cnao-existe',
    ];
    for (const caminho of caminhos) {
      const resposta = await getCru(url, caminho);
      expect(resposta.corpo, caminho).not.toBe('FICHEIRO');
      expect(resposta.corpo, caminho).not.toBe('SEGREDO');
    }
  });

  it('um caminho codificado de /api ou de /assets fica fora da web', async () => {
    for (const caminho of [
      '/api/%2E%2E/assets/app-1234.js',
      '/api/%2e%2e',
      '/%61pi',
      '/%61ssets/x.js',
    ]) {
      const resposta = await getCru(url, caminho);
      expect(resposta.status, caminho).toBe(404);
      expect(resposta.corpo, caminho).not.toBe(SCRIPT);
    }
  });

  it('um caminho mal codificado não rebenta', async () => {
    for (const caminho of ['/%E0%A4%A', '/assets/%E0%A4%A']) {
      expect((await getCru(url, caminho)).status, caminho).toBeLessThan(500);
    }
  });

  it('um erro ao ler um ficheiro compilado dá erro, e não o index.html', async () => {
    // Uma ligação simbólica para si própria: o disco dá um erro (ELOOP) ao lê-la. Criada só aqui:
    // no Windows, sem o Modo de Programador, criá-la falha, e assim só falha este teste.
    const ligacao = join(pasta, 'assets', 'em-ciclo.js');
    rmSync(ligacao, { force: true });
    symlinkSync('em-ciclo.js', ligacao);
    const resposta = await fetch(`${url}/assets/em-ciclo.js`);
    expect(resposta.status).toBe(500);
    expect(await resposta.text()).toBe(
      JSON.stringify({ statusCode: 500, message: 'Internal Server Error' }),
    );
  });

  it('só os GET e HEAD recebem a web', async () => {
    expect((await fetch(url, { method: 'HEAD' })).status).toBe(200);
    expect((await fetch(url, { method: 'POST' })).status).toBe(404);
  });

  it('um caminho que só começa por "api" é da aplicação', async () => {
    const resposta = await fetch(`${url}/apis`);
    expect(await resposta.text()).toBe(INDEX);
  });
});

describe('sem a web compilada', () => {
  it('sem index.html na pasta, a API arranca, só responde em /api e avisa no ficheiro dos logs', async () => {
    const vazia = mkdtempSync(join(tmpdir(), 'bate-certo-web-'));
    const ficheiro = join(vazia, 'logs', 'api.log');
    const { app, url } = await appComWeb(vazia, { nivel: 'warn', ficheiro });
    try {
      expect((await fetch(url)).status).toBe(404);
      expect((await fetch(`${url}/api/saude`)).status).toBe(200);
    } finally {
      await app.close();
    }
    try {
      expect(readFileSync(ficheiro, 'utf8')).toContain('Sem a web compilada');
    } finally {
      rmSync(vazia, { recursive: true, force: true });
    }
  });

  it('sem pasta configurada, só responde em /api', async () => {
    const { app, url } = await appComWeb(undefined);
    try {
      expect((await fetch(`${url}/empresas`)).status).toBe(404);
    } finally {
      await app.close();
    }
  });
});
