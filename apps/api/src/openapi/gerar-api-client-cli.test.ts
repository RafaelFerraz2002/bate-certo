import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { executarGerador, ficheirosDesatualizados } from './gerar-api-client-cli.ts';

describe('@bate-certo/api-client', () => {
  it('está em dia com a API (se falhar: pnpm --filter @bate-certo/api gerar-api-client)', async () => {
    expect(await ficheirosDesatualizados()).toEqual([]);
  });
});

describe('executarGerador', () => {
  let pasta: string | undefined;

  afterEach(async () => {
    if (pasta) await rm(pasta, { recursive: true, force: true });
  });

  it('escreve os ficheiros e, com --verificar, confirma-os ou diz quais estão desatualizados', async () => {
    pasta = await mkdtemp(join(tmpdir(), 'api-client-'));
    await mkdir(join(pasta, 'src'));
    const erros: string[] = [];
    const verificar = (): Promise<number> =>
      executarGerador(['--verificar'], pasta, (texto) => erros.push(texto));

    // Sem ficheiros: os dois estão desatualizados.
    expect(await verificar()).toBe(1);
    expect(erros).toEqual([
      `Desatualizado: ${join(pasta, 'openapi.json')}`,
      `Desatualizado: ${join(pasta, 'src/esquema.gen.ts')}`,
      'Corre: pnpm --filter @bate-certo/api gerar-api-client',
    ]);

    expect(await executarGerador([], pasta)).toBe(0);
    erros.length = 0;
    expect(await verificar()).toBe(0);
    expect(erros).toEqual([]);

    await writeFile(join(pasta, 'src/esquema.gen.ts'), '// mexido à mão\n');
    expect(await verificar()).toBe(1);
    expect(erros[0]).toBe(`Desatualizado: ${join(pasta, 'src/esquema.gen.ts')}`);
  });

  it('recusa outros argumentos, para um engano não reescrever os ficheiros', async () => {
    const erros: string[] = [];
    expect(await executarGerador(['--verify'], '/pasta/que/nao/existe', (t) => erros.push(t))).toBe(
      2,
    );
    expect(erros).toEqual(['Uso: gerar-api-client [--verificar]']);
  });
});
