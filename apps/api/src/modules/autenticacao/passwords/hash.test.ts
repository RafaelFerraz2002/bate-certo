import { argon2Sync, timingSafeEqual } from 'node:crypto';

import { beforeAll, describe, expect, it, vi } from 'vitest';

import { calcularHash, confirmarPassword } from './hash.ts';

// A comparação tem de ser a de tempo constante do Node: espia-se a função verdadeira.
vi.mock('node:crypto', async (original) => {
  const modulo = await original<typeof import('node:crypto')>();
  return { ...modulo, timingSafeEqual: vi.fn(modulo.timingSafeEqual) };
});

// Passwords fictícias, inventadas para os testes.
const PASSWORD = 'gato-laranja-no-telhado-azul';
const OUTRA = 'gato-laranja-no-telhado-verde';

/** Base64 sem `=` no fim, como na cadeia PHC. */
function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64').replace(/=+$/, '');
}

/** Uma cadeia PHC Argon2id feita à mão, com outros parâmetros (como um hash antigo). */
function hashAntigo(password: string, m: number, t: number, p: number): string {
  const sal = Buffer.alloc(16, 7);
  const chave = argon2Sync('argon2id', {
    message: password,
    nonce: sal,
    memory: m,
    passes: t,
    parallelism: p,
    tagLength: 32,
  });
  return `$argon2id$v=19$m=${m},t=${t},p=${p}$${b64(sal)}$${b64(chave)}`;
}

// Um só hash com os parâmetros do ADR-004 para os testes que só o leem (cada um leva ~40 ms).
let hash: string;
beforeAll(async () => {
  hash = await calcularHash(PASSWORD);
});

describe('calcularHash', () => {
  it('devolve uma cadeia PHC Argon2id com os parâmetros do ADR-004 (19 MiB, 2 passagens, 1 fio)', () => {
    const partes = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(
      hash,
    );
    expect(partes).not.toBeNull();
    expect(Buffer.from(partes?.[1] ?? '', 'base64')).toHaveLength(16);
    expect(Buffer.from(partes?.[2] ?? '', 'base64')).toHaveLength(32);
  });

  it('só guarda o hash, nunca a password (ADR-004, secção 9)', () => {
    const emBytes = Buffer.from(PASSWORD, 'utf8');
    for (const forma of [
      PASSWORD,
      emBytes.toString('hex'),
      b64(emBytes),
      emBytes.toString('base64url'),
    ]) {
      expect(hash.toLowerCase()).not.toContain(forma.toLowerCase());
    }
  });

  it('usa um sal novo em cada hash: a mesma password dá cadeias diferentes', async () => {
    const outro = await calcularHash(PASSWORD);
    expect(outro).not.toBe(hash);
    expect(await confirmarPassword(PASSWORD, outro)).toBe(true);
  });

  it('aceita texto com acentos e emojis, na forma NFKC: o mesmo texto noutra forma Unicode confirma', async () => {
    const password = 'coração-de-ouro-ção-🔑-2026';
    const comAcentos = await calcularHash(password.normalize('NFD'));
    expect(
      await Promise.all([
        confirmarPassword(password.normalize('NFC'), comAcentos),
        confirmarPassword(password.normalize('NFD'), comAcentos),
        confirmarPassword('coracao-de-ouro-cao-🔑-2026', comAcentos),
      ]),
    ).toEqual([true, true, false]);
  });
});

describe('confirmarPassword', () => {
  it('aceita a password certa e recusa a errada (ADR-004, secção 9)', async () => {
    const resultados = await Promise.all(
      [PASSWORD, OUTRA, PASSWORD.toUpperCase(), ''].map((tentativa) =>
        confirmarPassword(tentativa, hash),
      ),
    );
    expect(resultados).toEqual([true, false, false, false]);
  });

  it('compara em tempo constante (timingSafeEqual)', async () => {
    vi.mocked(timingSafeEqual).mockClear();
    await confirmarPassword(OUTRA, hash);
    expect(timingSafeEqual).toHaveBeenCalledTimes(1);
  });

  it('confirma um hash com outros parâmetros, para se poderem subir mais tarde', async () => {
    const antigo = hashAntigo(PASSWORD, 8192, 1, 1);
    const noLimite = hashAntigo(PASSWORD, 128, 10, 16); // 10 passagens e 16 fios: os máximos
    expect(
      await Promise.all([
        confirmarPassword(PASSWORD, antigo),
        confirmarPassword(OUTRA, antigo),
        confirmarPassword(PASSWORD, noLimite),
      ]),
    ).toEqual([true, false, true]);
  });

  it('dá erro com um valor guardado que não é uma cadeia PHC Argon2id', async () => {
    const certo = hashAntigo(PASSWORD, 64, 1, 1);
    const invalidos = [
      '',
      '   ',
      PASSWORD,
      certo.replace('$argon2id$', '$argon2i$'),
      certo.replace('$v=19$', '$v=16$'),
      certo.replace('m=64', 'm=abc'),
      certo.replace('m=64', 'm=-1'),
      certo.replace('m=64', 'm=1e4'),
      certo.replace('m=64', 'm=064'),
      certo.replace('m=64', 'm=7'), // menos de 8 blocos por fio
      // Limites de defesa: um valor adulterado não pode prender a API (memória, tempo ou fios).
      certo.replace('m=64', 'm=1048577'), // acima de 1 GiB
      certo.replace('t=1', 't=0'),
      certo.replace('t=1', 't=11'),
      certo.replace('t=1', 't=4294967295'),
      certo.replace('p=1', 'p=0'),
      certo.replace('p=1', 'p=17'),
      certo.replace(/\$[^$]+$/, `$${'A'.repeat(88)}`), // hash de 66 bytes
      certo.replace(
        /\$[^$]+(\$[^$]+)$/,
        (_, hashFinal: string) => `$${'A'.repeat(88)}${hashFinal}`,
      ), // sal de 66 bytes
      certo.replace(',t=1,p=1', ',p=1,t=1'),
      certo.replace(/\$[^$]+(\$[^$]+)$/, (_, hashFinal: string) => `$AAAAAAAAAA${hashFinal}`), // sal de 7 bytes
      `${certo}$extra`,
      certo.slice(0, certo.lastIndexOf('$')),
      certo.replace(/\$[^$]+$/, '$***'),
      certo.replace(/\$[^$]+$/, '$AAA='), // base64 com `=`
      certo.replace(/\$[^$]+$/, '$AAB'), // base64 fora da forma canónica
    ];
    for (const valor of invalidos) {
      await expect(confirmarPassword(PASSWORD, valor), valor).rejects.toThrow(
        'O hash guardado não é uma cadeia PHC Argon2id válida.',
      );
    }
  });

  it('a mensagem de erro não mostra o valor guardado', async () => {
    const valor = `$argon2id$v=19$m=19456,t=2,p=1$${PASSWORD}`;
    await expect(confirmarPassword(PASSWORD, valor)).rejects.toThrow(
      expect.objectContaining({ message: expect.not.stringContaining(PASSWORD) as string }),
    );
  });
});

describe('o crypto.argon2 do Node é o Argon2id da versão 1.3 (v=19)', () => {
  it('dá o vetor de teste do RFC 9106, secção 5.3', () => {
    // RFC 9106 (Argon2), secção 5.3: Argon2id, versão 0x13.
    const chave = argon2Sync('argon2id', {
      message: Buffer.alloc(32, 0x01),
      nonce: Buffer.alloc(16, 0x02),
      secret: Buffer.alloc(8, 0x03),
      associatedData: Buffer.alloc(12, 0x04),
      memory: 32,
      passes: 3,
      parallelism: 4,
      tagLength: 32,
    });
    expect(chave.toString('hex')).toBe(
      '0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659',
    );
  });
});
