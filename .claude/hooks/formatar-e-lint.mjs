// Hook PostToolUse do Claude Code (#26): depois de cada Write/Edit num ficheiro do repositório,
// formata-o com o Prettier e corrige-o com o ESLint. Se ficarem erros do lint, devolve-os ao
// Claude (código 2), que os corrige logo, em vez de só no CI. Nunca bloqueia por falta de
// dependências: sem node_modules, não faz nada.
// A raiz é a do repositório do ficheiro editado (git), e não a do hook: assim funciona também nas
// worktrees do loop e na cópia bate-certo-loop, com as dependências de cada uma.

import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, relative, resolve } from 'node:path';

function raizDoRepositorio(ficheiro) {
  try {
    const pasta = dirname(resolve(ficheiro));
    const raiz = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: pasta,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const { name } = JSON.parse(readFileSync(resolve(raiz, 'package.json'), 'utf8'));
    return name === 'bate-certo' ? raiz : null;
  } catch {
    return null;
  }
}
const FORMATAR = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '.json', '.yml', '.yaml']);
const LINT = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs']);

function ficheiroEditado() {
  try {
    const pedido = JSON.parse(readFileSync(0, 'utf8'));
    return pedido?.tool_input?.file_path ?? null;
  } catch {
    return null;
  }
}

/** O executável de um pacote instalado, pelo campo `bin` do seu package.json. */
function binario(pacote) {
  try {
    const manifesto = createRequire(resolve(raiz, 'package.json')).resolve(`${pacote}/package.json`);
    const { bin } = JSON.parse(readFileSync(manifesto, 'utf8'));
    return resolve(dirname(manifesto), typeof bin === 'string' ? bin : bin[pacote]);
  } catch {
    return null;
  }
}

// O caminho real: no macOS, /var é /private/var e as pastas não distinguem maiúsculas, e o git
// devolve a forma canónica. Sem isto, o ficheiro parecia estar fora do repositório.
function caminhoReal(caminho) {
  try {
    return realpathSync.native(resolve(caminho));
  } catch {
    return null;
  }
}

const editado = ficheiroEditado();
// Primeiro a extensão, que não custa nada: os .md e afins não lançam git nem leem ficheiros.
if (!editado || !FORMATAR.has(extname(editado))) process.exit(0);
const ficheiro = caminhoReal(editado);
const raiz = ficheiro ? raizDoRepositorio(ficheiro) : null;
if (!raiz) process.exit(0);
const relativo = relative(raiz, ficheiro);
const extensao = extname(relativo);
// Dentro de node_modules: nada a fazer. (O ficheiro está sempre dentro da raiz: ela vem do git,
// corrido na pasta do próprio ficheiro.)
if (relativo.split(/[\\/]/).includes('node_modules')) process.exit(0);

const prettier = binario('prettier');
if (prettier) {
  try {
    execFileSync(process.execPath, [prettier, '--write', '--ignore-unknown', '--log-level', 'warn', relativo], {
      cwd: raiz,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
  } catch {
    // Um ficheiro que o Prettier não consegue ler tem um erro de sintaxe: o ESLint ou o tsc dizem qual.
  }
}

const eslint = LINT.has(extensao) ? binario('eslint') : null;
if (eslint) {
  try {
    execFileSync(process.execPath, [eslint, '--fix', '--no-warn-ignored', relativo], {
      cwd: raiz,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (erro) {
    const saida = `${erro.stdout ?? ''}${erro.stderr ?? ''}`.trim();
    process.stderr.write(`O ESLint encontrou problemas em ${relativo}; corrige-os:\n${saida}\n`);
    process.exit(2);
  }
}
