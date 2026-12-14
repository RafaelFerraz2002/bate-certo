import { describe, expect, it, vi } from 'vitest';

// Um Node 24 anterior à 24.7 não tem o `crypto.argon2`: o módulo não o exporta de todo.
vi.mock('node:crypto', async (original) => {
  const modulo: Partial<typeof import('node:crypto')> = {
    ...(await original<typeof import('node:crypto')>()),
  };
  delete modulo.argon2;
  return modulo;
});

describe('hash das passwords num Node sem crypto.argon2', () => {
  it('para o arranque com uma mensagem clara', async () => {
    await expect(import('./hash.ts')).rejects.toThrow(
      'As passwords precisam do crypto.argon2, que só existe a partir do Node 24.7.',
    );
  });
});
