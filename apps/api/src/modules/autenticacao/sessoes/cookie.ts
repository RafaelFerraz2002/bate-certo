// O cookie da sessão (#51; ADR-004, secção 1). Sem biblioteca: só se lê um cookie, com uma forma
// fixa, do cabeçalho Cookie.

import { FORMA_DO_TOKEN } from './token.ts';

export const NOME_DO_COOKIE = 'bate_certo_sessao';

/**
 * `HttpOnly` (o JavaScript da página não o lê), `Secure` sempre, também em desenvolvimento (os
 * browsers aceitam-no em http://localhost; não se desliga por configuração) e `SameSite=Strict`
 * (outro site não o manda). Só vai nos pedidos à API (`/api`). Sem prazo no browser ⚠️ (escolha do
 * loop): acaba quando o browser fecha, e o servidor faz cumprir as 8 horas e os 30 minutos.
 */
export const OPCOES_DO_COOKIE = Object.freeze({
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: '/api',
} as const);

/**
 * O token do cabeçalho Cookie, se lá estiver uma vez e com a forma certa. Com o cookie repetido
 * (por exemplo, outro posto por um subdomínio), não se escolhe um: não há token.
 */
export function tokenDoCookie(cabecalho: string | undefined): string | undefined {
  if (cabecalho === undefined) return undefined;
  const prefixo = `${NOME_DO_COOKIE}=`;
  const valores = cabecalho
    .split(';')
    .map((parte) => parte.trim())
    .filter((parte) => parte.startsWith(prefixo))
    .map((parte) => parte.slice(prefixo.length));
  const [valor] = valores;
  return valores.length === 1 && valor !== undefined && FORMA_DO_TOKEN.test(valor)
    ? valor
    : undefined;
}
