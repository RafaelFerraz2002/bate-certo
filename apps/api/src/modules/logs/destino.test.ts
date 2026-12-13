import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { abrirDestino, DESTINO_VAZIO } from './destino.ts';

let pasta: string;

beforeEach(async () => {
  pasta = await mkdtemp(join(tmpdir(), 'bate-certo-destino-'));
});

afterEach(async () => {
  await rm(pasta, { recursive: true, force: true });
});

describe('abrirDestino', () => {
  it('cria as pastas que faltam e escreve cada linha logo', async () => {
    const ficheiro = join(pasta, 'logs', 'api.log');
    const destino = abrirDestino(ficheiro);
    destino.write('{"msg":"um"}\n');
    expect(await readFile(ficheiro, 'utf8')).toBe('{"msg":"um"}\n');
    await destino.fechar();
  });

  it('depois de fechado, ignora o que chegar e pode fechar-se outra vez', async () => {
    const ficheiro = join(pasta, 'api.log');
    const destino = abrirDestino(ficheiro);
    destino.write('antes\n');
    await destino.fechar();
    expect(() => destino.write('depois\n')).not.toThrow();
    await destino.fechar();
    expect(await readFile(ficheiro, 'utf8')).toBe('antes\n');
  });

  it('acrescenta ao ficheiro que já existe', async () => {
    const ficheiro = join(pasta, 'api.log');
    const primeiro = abrirDestino(ficheiro);
    primeiro.write('1\n');
    await primeiro.fechar();
    const segundo = abrirDestino(ficheiro);
    segundo.write('2\n');
    await segundo.fechar();
    expect(await readFile(ficheiro, 'utf8')).toBe('1\n2\n');
  });
});

describe('DESTINO_VAZIO', () => {
  it('não escreve nada nem falha', async () => {
    expect(() => DESTINO_VAZIO.write('nada\n')).not.toThrow();
    await expect(DESTINO_VAZIO.fechar()).resolves.toBeUndefined();
  });
});
