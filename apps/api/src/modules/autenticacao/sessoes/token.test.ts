import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FORMA_DO_TOKEN, gerarToken, hashDoToken } from './token.ts';

describe('token da sessão', () => {
  it('tem 256 bits ao acaso, em base64url (43 caracteres)', () => {
    const token = gerarToken();
    expect(token).toMatch(FORMA_DO_TOKEN);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
  });

  it('cada token é outro', () => {
    const tokens = new Set(Array.from({ length: 100 }, gerarToken));
    expect(tokens.size).toBe(100);
  });

  it('guarda-se só o SHA-256 em hexadecimal, com a forma que a tabela sessao aceita', () => {
    const token = gerarToken();
    const hash = hashDoToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(hash).not.toContain(token);
  });

  it('a forma recusa o vazio, espaços, o tamanho errado e caracteres fora do base64url', () => {
    const certo = gerarToken();
    for (const mau of [
      '',
      ' ',
      ' '.repeat(43),
      certo.slice(1),
      `${certo}a`,
      `${certo.slice(1)}=`,
    ]) {
      expect(mau).not.toMatch(FORMA_DO_TOKEN);
    }
  });
});
