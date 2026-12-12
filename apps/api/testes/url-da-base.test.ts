import { describe, expect, it } from 'vitest';
import { urlDaBaseDeTeste } from './url-da-base.ts';

describe('urlDaBaseDeTeste', () => {
  it('mantém a senha original, mesmo com % e caracteres especiais', () => {
    for (const senha of ['teste%23abc', 'a#b@c/d:e', 'simples']) {
      const url = new URL(
        urlDaBaseDeTeste({ user: 'bate_certo_app', password: senha, database: 'x' }),
      );
      expect(decodeURIComponent(url.password)).toBe(senha);
    }
  });

  it('não põe senha quando não há', () => {
    expect(urlDaBaseDeTeste({ host: 'h', port: 1, user: 'u', database: 'b' })).toBe(
      'postgres://u@h:1/b',
    );
  });
});
