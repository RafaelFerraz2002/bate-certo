// O token da sessão (#51; ADR-004, secção 1): 256 bits ao acaso, que só o cookie leva. A base de
// dados guarda só o seu SHA-256: quem a ler não consegue entrar com ele. Não precisa de sal nem de
// um hash lento, como as passwords: o token já tem 256 bits ao acaso e não se adivinha.

import { createHash, randomBytes } from 'node:crypto';

const BYTES_DO_TOKEN = 32;

/** 32 bytes em base64url, sem `=`: 43 caracteres. */
export const FORMA_DO_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function gerarToken(): string {
  return randomBytes(BYTES_DO_TOKEN).toString('base64url');
}

/** O SHA-256 do token, em hexadecimal (a forma da coluna `sessao.token_hash`). */
export function hashDoToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
