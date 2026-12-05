import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { executarVerificacao } from './dados-reais-cli.ts';

// Um repositório git temporário com a lista de fictícios, como o verdadeiro.

function comControlo(oitoDigitos: string): string {
  const soma = [...oitoDigitos].reduce((total, d, i) => total + Number(d) * (9 - i), 0);
  const resto = soma % 11;
  return `${oitoDigitos}${resto < 2 ? 0 : 11 - resto}`;
}

const NIF = comControlo('51234567');

describe('executarVerificacao', () => {
  let raiz = '';
  const git = (...args: string[]) => execFileSync('git', args, { cwd: raiz, stdio: 'ignore' });

  beforeEach(() => {
    raiz = mkdtempSync(join(tmpdir(), 'dados-reais-'));
    git('init', '-q');
    mkdirSync(join(raiz, 'scripts'));
    writeFileSync(join(raiz, 'scripts/dados-ficticios.txt'), '# fictícios\n');
    writeFileSync(join(raiz, 'leia-me.md'), 'sem números\n');
    git('add', '.');
  });
  afterEach(() => rmSync(raiz, { recursive: true, force: true }));

  it('sem números válidos, passa', () => {
    const saida: string[] = [];
    expect(executarVerificacao(raiz, (l) => saida.push(l))).toBe(0);
    expect(saida.join('\n')).toContain('Sem NIFs nem IBANs reais em 1 ficheiros.');
  });

  it('com um NIF válido num ficheiro versionado, falha e mostra-o tapado', () => {
    writeFileSync(join(raiz, 'notas.txt'), `x\nNIF ${NIF}\n`);
    git('add', 'notas.txt');
    const erros: string[] = [];

    expect(
      executarVerificacao(
        raiz,
        () => {},
        (l) => erros.push(l),
      ),
    ).toBe(1);
    expect(erros[0]).toBe(`notas.txt:2 NIF ${NIF.slice(0, 3)}******`);
    expect(erros.join('\n')).not.toContain(NIF);
  });

  it('um NIF da lista de fictícios não conta', () => {
    writeFileSync(join(raiz, 'scripts/dados-ficticios.txt'), `${NIF}\n`);
    writeFileSync(join(raiz, 'notas.txt'), `NIF ${NIF}\n`);
    git('add', '.');
    expect(executarVerificacao(raiz, () => {})).toBe(0);
  });

  it('salta binários e ficheiros apagados no disco mas ainda no índice', () => {
    writeFileSync(join(raiz, 'imagem.bin'), Buffer.from([0x00, ...Buffer.from(NIF)]));
    writeFileSync(join(raiz, 'apagado.txt'), `NIF ${NIF}\n`);
    git('add', '.');
    rmSync(join(raiz, 'apagado.txt'));
    expect(executarVerificacao(raiz, () => {})).toBe(0);
  });
});
