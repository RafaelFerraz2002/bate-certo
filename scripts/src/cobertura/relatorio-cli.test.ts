import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { executarRelatorio } from './relatorio-cli.ts';

describe('executarRelatorio', () => {
  let pasta = '';
  beforeEach(() => {
    pasta = mkdtempSync(join(tmpdir(), 'relatorio-'));
  });
  afterEach(() => rmSync(pasta, { recursive: true, force: true }));

  it('escreve o relatório a partir do lcov e do JSON do diff-cover', () => {
    const lcov = join(pasta, 'lcov.info');
    const json = join(pasta, 'diff-cover.json');
    const saida = join(pasta, 'sub', 'relatorio.md');
    writeFileSync(lcov, 'SF:a.ts\nDA:1,1\nDA:2,0\nend_of_record\n');
    writeFileSync(json, JSON.stringify({ total_percent_covered: 87.5, total_num_lines: 16 }));
    const linhas: string[] = [];

    const codigo = executarRelatorio(
      ['--lcov', lcov, '--diff-cover', json, '--minimo', '80', '--saida', saida],
      (linha) => linhas.push(linha),
    );

    expect(codigo).toBe(0);
    const texto = readFileSync(saida, 'utf8');
    expect(texto).toContain('✅ **Linhas alteradas:** 87,5% (16 linhas; mínimo 80%)');
    expect(texto).toContain('**Global (só informativa):** 50,0%');
    expect(linhas.join('\n')).toBe(texto);
  });

  it('sem os ficheiros de entrada, escreve que o valor está indisponível', () => {
    const saida = join(pasta, 'relatorio.md');
    const codigo = executarRelatorio(['--minimo', '80', '--saida', saida], () => {});
    expect(codigo).toBe(0);
    expect(readFileSync(saida, 'utf8')).toContain('indisponível');
  });

  it('sem --saida ou sem um --minimo numérico, falha com a forma de uso', () => {
    const erros: string[] = [];
    expect(
      executarRelatorio(
        ['--minimo', '80'],
        () => {},
        (l) => erros.push(l),
      ),
    ).toBe(1);
    expect(
      executarRelatorio(
        ['--minimo', 'oitenta', '--saida', join(pasta, 'r.md')],
        () => {},
        (l) => erros.push(l),
      ),
    ).toBe(1);
    expect(erros[0]).toContain('Uso:');
  });
});
