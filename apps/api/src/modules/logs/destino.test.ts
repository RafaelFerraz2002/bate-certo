import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { destination } from 'pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirDestino, DESTINO_VAZIO, destinoDe } from './destino.ts';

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

describe('abrirDestino: se a escrita falhar', () => {
  it('a API continua: avisa uma vez, só com o código, deixa de escrever e fecha', async () => {
    const ficheiro = join(pasta, 'api.log');
    const avisos: string[] = [];
    const aberto = destination({ dest: ficheiro, sync: true });
    const destino = destinoDe(aberto, (texto) => avisos.push(texto));
    destino.write('antes\n');
    // O disco enche: a escrita seguinte falha com ENOSPC.
    const discoCheio = vi.spyOn(fs, 'writeSync').mockImplementation(() => {
      throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
    });
    try {
      expect(() => destino.write('falha\n')).not.toThrow();
      expect(() => destino.write('já parado\n')).not.toThrow();
    } finally {
      discoCheio.mockRestore();
    }
    expect(avisos).toEqual(['Os logs técnicos deixaram de se escrever (ENOSPC).']);
    await destino.fechar();
    await destino.fechar();
    expect(await readFile(ficheiro, 'utf8')).toBe('antes\n');
  });

  it('se o fecho do ficheiro falhar, o fechar() acaba na mesma (a app não fica à espera)', async () => {
    const ficheiro = join(pasta, 'api.log');
    const avisos: string[] = [];
    const aberto = destination({ dest: ficheiro, sync: true });
    const destino = destinoDe(aberto, (texto) => avisos.push(texto));
    const fecharDeVerdade = fs.close.bind(fs);
    const fechoFalha = vi.spyOn(fs, 'close').mockImplementation(((
      descritor: number,
      depois: (erro: NodeJS.ErrnoException | null) => void,
    ) => {
      fecharDeVerdade(descritor, () => {
        depois(Object.assign(new Error('i/o error'), { code: 'EIO' }));
      });
    }) as typeof fs.close);
    try {
      await destino.fechar();
    } finally {
      fechoFalha.mockRestore();
    }
    expect(avisos).toEqual(['Os logs técnicos deixaram de se escrever (EIO).']);
  });

  it('por omissão, avisa na consola (stderr), que o serviço guarda', () => {
    const consola = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const discoCheio = vi.spyOn(fs, 'writeSync').mockImplementation(() => {
      throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
    });
    try {
      const aberto = destination({ dest: join(pasta, 'api.log'), sync: true });
      destinoDe(aberto).write('falha\n');
      expect(consola).toHaveBeenCalledWith('Os logs técnicos deixaram de se escrever (ENOSPC).\n');
      aberto.destroy();
    } finally {
      discoCheio.mockRestore();
      consola.mockRestore();
    }
  });
});

describe('o aviso na consola', () => {
  it('se a consola também não escreve (o mesmo disco cheio), a API continua', async () => {
    // Num processo à parte, com a consola de erros num pipe já fechado: escrever lá falha.
    const codigo = `
      import { EventEmitter } from 'node:events';
      const { destinoDe } = await import(${JSON.stringify(new URL('./destino.ts', import.meta.url).href)});
      const aberto = new EventEmitter();
      destinoDe(aberto);
      setTimeout(() => {
        aberto.emit('error', Object.assign(new Error('sem espaço'), { code: 'ENOSPC' }));
        setTimeout(() => undefined, 200);
      }, 300);
    `;
    const filho = spawn(process.execPath, ['--input-type=module', '--eval', codigo], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    filho.stderr.destroy();
    const [codigoDeSaida] = (await once(filho, 'exit')) as [number | null];
    expect(codigoDeSaida).toBe(0);
  });
});

describe('DESTINO_VAZIO', () => {
  it('não escreve nada nem falha', async () => {
    expect(() => DESTINO_VAZIO.write('nada\n')).not.toThrow();
    await expect(DESTINO_VAZIO.fechar()).resolves.toBeUndefined();
  });
});
