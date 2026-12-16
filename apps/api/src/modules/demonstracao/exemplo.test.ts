// O manifesto dos ficheiros do exemplo da demonstração (#189), numa pasta temporária.

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ErroDoExemplo, lerFicheiroDoExemplo, lerManifesto, listaDoExemplo } from './exemplo.ts';

let pasta: string;

beforeEach(async () => {
  pasta = await mkdtemp(join(tmpdir(), 'bate-certo-exemplo-'));
});

afterEach(async () => {
  await rm(pasta, { recursive: true, force: true });
});

async function escrever(ficheiros: Record<string, string>): Promise<void> {
  for (const [nome, conteudo] of Object.entries(ficheiros)) {
    await writeFile(join(pasta, nome), conteudo);
  }
}

async function erroDe(trabalho: () => Promise<unknown>): Promise<ErroDoExemplo> {
  try {
    await trabalho();
  } catch (erro) {
    if (erro instanceof ErroDoExemplo) return erro;
    throw erro;
  }
  throw new Error('Esperava um ErroDoExemplo.');
}

describe('lerManifesto', () => {
  it('sem exemplo.json: o campo vem da extensão, e o exemplo usa o SAF-T e os extratos que não são PDF', async () => {
    await escrever({ 'saft.zip': '', 'a.mt940': '', 'a.pdf': '', '.oculto': '', 'NOTAS.md': '' });
    expect((await lerManifesto(pasta)).ficheiros).toEqual([
      {
        nome: 'a.mt940',
        campo: 'extratos',
        descricao: 'Extrato bancário fictício.',
        usarNoExemplo: true,
      },
      {
        nome: 'a.pdf',
        campo: 'extratos',
        descricao: 'Extrato bancário fictício.',
        usarNoExemplo: false,
      },
      {
        nome: 'saft.zip',
        campo: 'saft',
        descricao: 'SAF-T de contabilidade de uma empresa fictícia.',
        usarNoExemplo: true,
      },
    ]);
  });

  it('sem exemplo.json e só com PDF, o exemplo usa os PDF', async () => {
    await escrever({ 'saft.xml': '', 'a.pdf': '' });
    const [pdf] = (await lerManifesto(pasta)).ficheiros;
    expect(pdf).toMatchObject({ nome: 'a.pdf', usarNoExemplo: true });
  });

  it('com exemplo.json: os ficheiros, a referência e a conta como lá estão', async () => {
    const manifesto = {
      ficheiros: [
        { nome: 's.xml', campo: 'saft', descricao: 'O SAF-T.' },
        { nome: 'e.pdf', campo: 'extratos', descricao: 'O extrato em PDF.', usarNoExemplo: false },
      ],
      referencia: '2026-11-30',
      conta: '12101',
    };
    await escrever({ 's.xml': '', 'e.pdf': '', 'exemplo.json': JSON.stringify(manifesto) });
    const lido = await lerManifesto(pasta);
    expect(lido).toEqual({
      ...manifesto,
      ficheiros: [{ ...manifesto.ficheiros[0], usarNoExemplo: true }, manifesto.ficheiros[1]],
    });
    expect(listaDoExemplo(lido).ficheiros.map((f) => f.nome)).toEqual(['s.xml', 'e.pdf']);
  });

  it.each([
    ['não é JSON', '{', 'não está bem escrito'],
    ['não tem a forma', '{"ficheiros":[{"nome":"s.xml"}]}', 'não está bem escrito'],
    [
      'fala de um ficheiro que não está na pasta',
      '{"ficheiros":[{"nome":"falta.xml","campo":"saft","descricao":""}]}',
      'Falta o ficheiro falta.xml',
    ],
  ])('recusa um exemplo.json que %s', async (_caso, json, mensagem) => {
    await escrever({ 'exemplo.json': json });
    expect((await erroDe(() => lerManifesto(pasta))).message).toContain(mensagem);
  });

  it('recusa uma pasta que não existe', async () => {
    const erro = await erroDe(() => lerManifesto(join(pasta, 'nao-existe')));
    expect(erro.message).toContain('não estão nesta instalação');
  });
});

describe('lerFicheiroDoExemplo', () => {
  it('só lê os ficheiros do manifesto', async () => {
    await escrever({ 'a.mt940': 'conteúdo', 'LEIA-ME.md': 'guia' });
    const manifesto = await lerManifesto(pasta);
    expect(
      Buffer.from((await lerFicheiroDoExemplo(pasta, manifesto, 'a.mt940')) ?? []).toString(),
    ).toBe('conteúdo');
    expect(await lerFicheiroDoExemplo(pasta, manifesto, 'LEIA-ME.md')).toBeUndefined();
    expect(await lerFicheiroDoExemplo(pasta, manifesto, '../a.mt940')).toBeUndefined();
  });
});
