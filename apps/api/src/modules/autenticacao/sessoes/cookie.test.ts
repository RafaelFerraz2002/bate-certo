import { describe, expect, it } from 'vitest';
import { NOME_DO_COOKIE, OPCOES_DO_COOKIE, tokenDoCookie } from './cookie.ts';
import { gerarToken } from './token.ts';

describe('cookie da sessão (ADR-004, secção 1)', () => {
  it('é HttpOnly, Secure (sempre, também em desenvolvimento) e SameSite=Strict, só para a API', () => {
    expect(OPCOES_DO_COOKIE).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/api',
    });
  });

  it('lê o token do cabeçalho Cookie, entre outros cookies', () => {
    const token = gerarToken();
    expect(tokenDoCookie(`${NOME_DO_COOKIE}=${token}`)).toBe(token);
    expect(tokenDoCookie(`tema=escuro; ${NOME_DO_COOKIE}=${token}; idioma=pt`)).toBe(token);
    expect(tokenDoCookie(`tema=escuro;${NOME_DO_COOKIE}=${token}`)).toBe(token);
  });

  it('sem cabeçalho, sem o cookie, vazio ou com outra forma, não há token', () => {
    const token = gerarToken();
    for (const cabecalho of [
      undefined,
      '',
      '   ',
      'tema=escuro',
      `${NOME_DO_COOKIE}=`,
      `${NOME_DO_COOKIE}=   `,
      `${NOME_DO_COOKIE}=curto`,
      `${NOME_DO_COOKIE}=${token}x`,
      `x${NOME_DO_COOKIE}=${token}`,
    ]) {
      expect(tokenDoCookie(cabecalho)).toBeUndefined();
    }
  });

  it('com o cookie repetido, recusa (não escolhe um ao acaso)', () => {
    const cabecalho = `${NOME_DO_COOKIE}=${gerarToken()}; ${NOME_DO_COOKIE}=${gerarToken()}`;
    expect(tokenDoCookie(cabecalho)).toBeUndefined();
  });
});
