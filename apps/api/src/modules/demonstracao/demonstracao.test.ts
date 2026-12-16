// As rotas da demonstração ao gabinete (#189), com a app a escutar numa porta: o pedido multipart,
// os erros do contrato e os ficheiros do exemplo numa pasta temporária.

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  erroDaDemonstracao,
  ficheirosDoExemplo,
  respostaReconciliacaoDemonstracao,
} from '@bate-certo/contratos';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { criarApp } from '../../app.ts';
import type { ConfiguracaoDaDemonstracao } from '../../config/index.ts';
import { mt940Ficticio, pdfSemTexto, saftFicticio } from '../../../testes/demonstracao-ficticia.ts';
import { urlDaBaseDeTeste } from '../../../testes/url-da-base.ts';
import { nomeDoFicheiro } from './demonstracao.controller.ts';

let pasta: string;
const apps: INestApplication[] = [];

async function arrancar(demonstracao?: ConfiguracaoDaDemonstracao): Promise<string> {
  const app = await criarApp({
    baseDeDados: urlDaBaseDeTeste(inject('pgApp')),
    porta: 0,
    endereco: '127.0.0.1',
    logs: { nivel: 'silent' },
    ...(demonstracao && { demonstracao }),
  });
  await app.listen(0, '127.0.0.1');
  apps.push(app);
  return `${await app.getUrl()}/api/demonstracao`;
}

let endereco: string;

beforeAll(async () => {
  pasta = await mkdtemp(join(tmpdir(), 'bate-certo-demonstracao-'));
  await writeFile(join(pasta, 'saft.xml'), saftFicticio());
  await writeFile(join(pasta, 'novembro.mt940'), mt940Ficticio());
  await writeFile(join(pasta, 'novembro.pdf'), pdfSemTexto());
  await writeFile(join(pasta, 'LEIA-ME.md'), '# Exemplo fictício\n');
  endereco = await arrancar({ pasta });
});

afterAll(async () => {
  for (const app of apps) await app.close();
  await rm(pasta, { recursive: true, force: true });
});

function pedido(campos: Record<string, string | [string, string][]>): FormData {
  const formulario = new FormData();
  for (const [campo, valor] of Object.entries(campos)) {
    if (typeof valor === 'string') formulario.append(campo, valor);
    else for (const [nome, conteudo] of valor) formulario.append(campo, new Blob([conteudo]), nome);
  }
  return formulario;
}

const reconciliar = (campos: Record<string, string | [string, string][]>) =>
  fetch(`${endereco}/reconciliacao`, { method: 'POST', body: pedido(campos) });

describe('POST /api/demonstracao/reconciliacao', () => {
  it('reconcilia o SAF-T e os extratos carregados, a uma data pedida', async () => {
    const resposta = await reconciliar({
      saft: [['saft.xml', saftFicticio()]],
      extratos: [['Extrato de novembro – conta à ordem.mt940', mt940Ficticio()]],
      referencia: '2026-11-30',
      conta: '12101',
    });
    expect(resposta.status).toBe(200);
    const corpo = respostaReconciliacaoDemonstracao.parse(await resposta.json());
    expect(corpo.conta).toMatchObject({ codigo: '12101', sugerida: false });
    expect(corpo.mapa.reconciliado).toBe(true);
    // O nome com acentos chega como o browser o mandou.
    expect(corpo.extratos[0]?.ficheiro).toBe('Extrato de novembro – conta à ordem.mt940');
  });

  it.each([
    ['saft-em-falta', { extratos: [['n.mt940', mt940Ficticio()]] }],
    ['extratos-em-falta', { saft: [['saft.xml', saftFicticio()]] }],
    [
      'referencia-invalida',
      {
        saft: [['saft.xml', saftFicticio()]],
        extratos: [['n.mt940', mt940Ficticio()]],
        referencia: 'ontem',
      },
    ],
  ] as const)('responde 400 com o código %s', async (codigo, campos) => {
    const resposta = await reconciliar(campos as unknown as Record<string, [string, string][]>);
    expect(resposta.status).toBe(400);
    expect(erroDaDemonstracao.parse(await resposta.json()).codigo).toBe(codigo);
  });

  it('responde 400 com o código saft-em-falta a um pedido sem ficheiros', async () => {
    const resposta = await fetch(`${endereco}/reconciliacao`, { method: 'POST' });
    expect(resposta.status).toBe(400);
    expect(erroDaDemonstracao.parse(await resposta.json()).codigo).toBe('saft-em-falta');
  });
});

describe('o exemplo', () => {
  it('GET /exemplo reconcilia o SAF-T e o extrato em MT940 (o PDF repetia-o)', async () => {
    const resposta = await fetch(`${endereco}/exemplo`);
    expect(resposta.status).toBe(200);
    const corpo = respostaReconciliacaoDemonstracao.parse(await resposta.json());
    expect(corpo.extratos.map((e) => e.ficheiro)).toEqual(['novembro.mt940']);
    expect(corpo.mapa.reconciliado).toBe(true);
  });

  it('GET /exemplo/ficheiros lista os ficheiros, sem a documentação', async () => {
    const resposta = await fetch(`${endereco}/exemplo/ficheiros`);
    expect(ficheirosDoExemplo.parse(await resposta.json()).ficheiros).toEqual([
      { nome: 'novembro.mt940', campo: 'extratos', descricao: 'Extrato bancário fictício.' },
      { nome: 'novembro.pdf', campo: 'extratos', descricao: 'Extrato bancário fictício.' },
      {
        nome: 'saft.xml',
        campo: 'saft',
        descricao: 'SAF-T de contabilidade de uma empresa fictícia.',
      },
    ]);
  });

  it('GET /exemplo/ficheiros/:nome dá o ficheiro para descarregar', async () => {
    const resposta = await fetch(`${endereco}/exemplo/ficheiros/novembro.mt940`);
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get('content-disposition')).toContain('novembro.mt940');
    expect(await resposta.text()).toBe(mt940Ficticio());
  });

  it.each(['LEIA-ME.md', '..%2Fpackage.json', 'nao-existe.xml'])(
    'GET /exemplo/ficheiros/%s responde 404 (só os ficheiros do exemplo)',
    async (nome) => {
      expect((await fetch(`${endereco}/exemplo/ficheiros/${nome}`)).status).toBe(404);
    },
  );

  it('sem a pasta do exemplo, responde 404 com uma mensagem', async () => {
    const semPasta = await arrancar({ pasta: join(pasta, 'nao-existe') });
    const resposta = await fetch(`${semPasta}/exemplo`);
    expect(resposta.status).toBe(404);
    expect(JSON.stringify(await resposta.json())).toContain('não estão nesta instalação');
  });
});

describe('sem BATE_CERTO_DEMONSTRACAO=1', () => {
  it('as rotas não existem', async () => {
    const semDemonstracao = await arrancar();
    expect((await fetch(`${semDemonstracao}/exemplo`)).status).toBe(404);
    expect((await fetch(`${semDemonstracao}/reconciliacao`, { method: 'POST' })).status).toBe(404);
  });
});

describe('nomeDoFicheiro', () => {
  it('lê em UTF-8 o nome que o multer leu como latin1', () => {
    expect(nomeDoFicheiro(Buffer.from('Extrato à ordem.pdf', 'utf8').toString('latin1'))).toBe(
      'Extrato à ordem.pdf',
    );
  });

  it('deixa como está um nome que não era UTF-8', () => {
    expect(nomeDoFicheiro('extratoé.pdf')).toBe('extratoé.pdf');
  });
});
