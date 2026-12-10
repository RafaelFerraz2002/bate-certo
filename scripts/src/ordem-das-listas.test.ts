import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// Listas que muitos PRs acrescentam ao mesmo tempo ficam por ordem alfabética (#119): assim, cada PR
// acrescenta a sua linha num sítio diferente e dois PRs abertos raramente dão conflito no git.

const raiz = fileURLToPath(new URL('../..', import.meta.url));

/** Os caminhos da primeira coluna da tabela de `docs/origem-app-gabinete.md`, pela ordem do ficheiro. */
function caminhosDaTabelaDeOrigem(): string[] {
  const linhas = readFileSync(join(raiz, 'docs/origem-app-gabinete.md'), 'utf8').split(/\r?\n/);
  const separador = linhas.findIndex((linha) => linha.startsWith('|---'));
  const caminhos: string[] = [];
  for (const linha of linhas.slice(separador + 1)) {
    if (!linha.startsWith('|')) break;
    caminhos.push(/^\| `([^`]+)`/.exec(linha)?.[1] ?? `(linha sem caminho no início: ${linha})`);
  }
  return caminhos;
}

/** Os `index.ts` dos pacotes, com os módulos de onde exportam, pela ordem do ficheiro. */
function exportsDosIndex(): [string, string[]][] {
  const pacotes = join(raiz, 'packages');
  const ficheiros = readdirSync(pacotes, { recursive: true, encoding: 'utf8' })
    .map((caminho) => caminho.replaceAll('\\', '/'))
    .filter((caminho) => /^[^/]+\/src\/(.+\/)?index\.ts$/.test(caminho))
    .sort();
  return ficheiros.map((ficheiro) => [
    `packages/${ficheiro}`,
    [
      ...readFileSync(join(pacotes, ficheiro), 'utf8').matchAll(/^export[^;]*?from '([^']+)';/gms),
    ].map((m) => m[1] ?? ''),
  ]);
}

describe('listas por ordem alfabética', () => {
  it('a tabela de docs/origem-app-gabinete.md começa cada linha pelo caminho de um ficheiro que existe', () => {
    const caminhos = caminhosDaTabelaDeOrigem();
    expect(caminhos.length).toBeGreaterThan(0);
    expect(caminhos.filter((caminho) => !existsSync(join(raiz, caminho)))).toEqual([]);
  });

  it('a tabela de docs/origem-app-gabinete.md está por ordem alfabética do caminho', () => {
    const caminhos = caminhosDaTabelaDeOrigem();
    expect(caminhos).toEqual([...caminhos].sort());
  });

  it('encontra os index.ts dos pacotes', () => {
    const indices = exportsDosIndex().map(([ficheiro]) => ficheiro);
    expect(indices).toContain('packages/dominio/src/index.ts');
    expect(indices).toContain('packages/dominio/src/comum/index.ts');
  });

  it.each(exportsDosIndex())(
    'os exports de %s estão por ordem alfabética do módulo',
    (_, modulos) => {
      expect(modulos).toEqual([...modulos].sort());
    },
  );
});
