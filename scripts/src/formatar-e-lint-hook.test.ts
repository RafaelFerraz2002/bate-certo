import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// O hook PostToolUse de formatação (.claude/hooks/formatar-e-lint.mjs) tem de formatar o ficheiro
// no repositório onde ele está (por exemplo, numa worktree do loop), e não só no repositório onde
// o hook vive. Os repositórios destes testes são cópias mínimas, com as dependências do verdadeiro.

const raizVerdadeira = resolve(import.meta.dirname, '../..');
const hook = join(raizVerdadeira, '.claude/hooks/formatar-e-lint.mjs');

function correrHook(ficheiro: string): void {
  execFileSync(process.execPath, [hook], {
    input: JSON.stringify({ tool_input: { file_path: ficheiro } }),
    stdio: ['pipe', 'ignore', 'ignore'],
  });
}

function repositorio(nome: string): string {
  const raiz = mkdtempSync(join(tmpdir(), 'hook-'));
  execFileSync('git', ['init', '-q'], { cwd: raiz });
  writeFileSync(join(raiz, 'package.json'), JSON.stringify({ name: nome, private: true }));
  symlinkSync(join(raizVerdadeira, 'node_modules'), join(raiz, 'node_modules'), 'junction');
  return raiz;
}

// Lança node, git e Prettier: no Windows do CI pode passar dos 5 s por omissão.
const LIMITE = 30_000;

describe('hook de formatação', () => {
  let raizes: string[] = [];
  beforeEach(() => {
    raizes = [];
  });
  afterEach(() => raizes.forEach((raiz) => rmSync(raiz, { recursive: true, force: true })));

  it(
    'formata um ficheiro noutra cópia do Bate Certo (como uma worktree do loop)',
    () => {
      const raiz = repositorio('bate-certo');
      raizes.push(raiz);
      const ficheiro = join(raiz, 'dados.json');
      writeFileSync(ficheiro, '{"a":1,"b":[1,2]}');

      correrHook(ficheiro);

      expect(readFileSync(ficheiro, 'utf8')).toBe('{ "a": 1, "b": [1, 2] }\n');
    },
    LIMITE,
  );

  it(
    'não mexe em ficheiros de outros projetos',
    () => {
      const raiz = repositorio('outro-projeto');
      raizes.push(raiz);
      const ficheiro = join(raiz, 'dados.json');
      writeFileSync(ficheiro, '{"a":1}');

      correrHook(ficheiro);

      expect(readFileSync(ficheiro, 'utf8')).toBe('{"a":1}');
    },
    LIMITE,
  );
});
