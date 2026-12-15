// O comando do primeiro administrador (#166):
//   pnpm --filter @bate-certo/api criar-admin --gabinete "<nome>" --nome "<nome>" --utilizador <nome>
// com a password temporária no stdin (uma linha) e a ligação do administrador da base de dados em
// BATE_CERTO_PG_ADMIN. A password não vai nos argumentos nem no ambiente, que ficam à vista de
// outros processos e no histórico da shell; e nunca é escrita, nem nas mensagens de erro.

import { text } from 'node:stream/consumers';
import { parseArgs } from 'node:util';
import { criarAdmin } from './criar-admin.ts';

const USO =
  'Uso: criar-admin [--gabinete <nome>] --nome <nome> --utilizador <nome de utilizador>, ' +
  'com a password temporária no stdin e BATE_CERTO_PG_ADMIN no ambiente.';

/** O que o comando precisa de fora, para os testes o poderem dar. */
export interface EntradaCriarAdmin {
  readonly argumentos: readonly string[];
  readonly ambiente: Readonly<Record<string, string | undefined>>;
  /** Lê o stdin todo; falha se o stdin for um terminal. */
  readonly lerPassword: () => Promise<string>;
  readonly escrever: (texto: string) => void;
  readonly escreverErro: (texto: string) => void;
}

interface Argumentos {
  gabinete?: string;
  nome: string;
  utilizador: string;
}

function lerArgumentos(argumentos: readonly string[]): Argumentos | undefined {
  try {
    const { values } = parseArgs({
      args: [...argumentos],
      options: {
        gabinete: { type: 'string' },
        nome: { type: 'string' },
        utilizador: { type: 'string' },
      },
      strict: true,
      allowPositionals: false,
    });
    const { gabinete, nome, utilizador } = values;
    if (nome === undefined || utilizador === undefined) return undefined;
    return { ...(gabinete === undefined ? {} : { gabinete }), nome, utilizador };
  } catch {
    // Um argumento desconhecido (por exemplo, --password) ou sem valor.
    return undefined;
  }
}

/** A password numa só linha, sem o fim de linha (também o do Windows), ou `undefined`. */
function umaLinha(entrada: string): string | undefined {
  const password = entrada.replace(/\r?\n$/, '');
  return /[\r\n]/.test(password) ? undefined : password;
}

/** O stdin todo, se não for um terminal (aí a password ficava à vista ao escrever). */
export async function lerStdin(): Promise<string> {
  if (process.stdin.isTTY) throw new Error('O stdin é um terminal.');
  return text(process.stdin);
}

/**
 * Corre o comando e devolve o código de saída: 0 criado; 1 recusado (password ou nomes inválidos, já
 * há administrador); 2 uso errado (argumentos, ambiente ou stdin). Os erros da base de dados seguem.
 */
export async function executarCriarAdmin(entrada: EntradaCriarAdmin): Promise<number> {
  const argumentos = lerArgumentos(entrada.argumentos);
  if (argumentos === undefined) {
    entrada.escreverErro(USO);
    return 2;
  }
  const url = entrada.ambiente['BATE_CERTO_PG_ADMIN'];
  if (!url) {
    entrada.escreverErro(
      'Falta a variável de ambiente BATE_CERTO_PG_ADMIN (o URL postgres:// do administrador da base de dados).',
    );
    return 2;
  }
  let lida: string;
  try {
    lida = await entrada.lerPassword();
  } catch {
    entrada.escreverErro(
      'A password temporária lê-se do stdin, numa linha, e não de um terminal (por exemplo, pelo instalar.ps1).',
    );
    return 2;
  }
  const password = umaLinha(lida);
  if (password === undefined) {
    entrada.escreverErro('A password temporária tem de vir numa só linha.');
    return 1;
  }

  const resultado = await criarAdmin(
    { connectionString: url },
    {
      ...(argumentos.gabinete === undefined ? {} : { gabinete: argumentos.gabinete }),
      nome: argumentos.nome,
      nomeUtilizador: argumentos.utilizador,
      password,
    },
  );
  if (!resultado.criado) {
    entrada.escreverErro(resultado.mensagem);
    return 1;
  }
  const novo = resultado.gabineteCriado ? ' (gabinete novo)' : '';
  entrada.escrever(
    `Administrador «${argumentos.utilizador}» criado no gabinete «${resultado.gabineteNome}»${novo}. ` +
      'A password é temporária: tem de ser mudada na primeira entrada.',
  );
  return 0;
}

if (import.meta.main) {
  process.exitCode = await executarCriarAdmin({
    // Um `--` à frente (de quem chama pelo pnpm com `-- --gabinete …`) não conta.
    argumentos: process.argv.slice(process.argv[2] === '--' ? 3 : 2),
    ambiente: process.env,
    lerPassword: lerStdin,
    escrever: console.log,
    escreverErro: console.error,
  });
}
