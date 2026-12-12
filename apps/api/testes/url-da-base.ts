// O URL postgres:// da base de teste, para os testes que arrancam a app pela configuração (#163). O
// arranque global passa as ligações por `inject`, como objetos com os campos do `pg`.

interface Ligacao {
  host?: string | undefined;
  port?: number | undefined;
  user?: string | undefined;
  password?: unknown;
  database?: string | undefined;
}

export function urlDaBaseDeTeste(ligacao: Ligacao): string {
  const url = new URL('postgres://localhost');
  url.hostname = ligacao.host ?? 'localhost';
  url.port = String(ligacao.port ?? 5432);
  url.username = ligacao.user ?? '';
  // O setter do URL não codifica o %, e o pg descodifica a senha: codifica-se aqui.
  if (typeof ligacao.password === 'string') url.password = encodeURIComponent(ligacao.password);
  url.pathname = `/${ligacao.database ?? ''}`;
  return url.href;
}
