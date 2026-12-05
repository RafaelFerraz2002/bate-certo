// Escreve o comentário de cobertura do PR. Corre no job `Cobertura` do CI, mesmo quando o
// diff-cover falhou:
// node scripts/src/cobertura/relatorio-cli.ts --lcov <f> --diff-cover <json> --minimo <n> --saida <md>

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';

import { alteradasDoDiffCover, montarRelatorio, percentagemGlobal } from './relatorio.ts';

const USO =
  'Uso: relatorio-cli.ts --lcov <lcov.info> --diff-cover <json> --minimo <n> --saida <md>';

function lerSeExistir(ficheiro: string | undefined): string | null {
  return ficheiro !== undefined && existsSync(ficheiro) ? readFileSync(ficheiro, 'utf8') : null;
}

/** Escreve o relatório em `--saida` e devolve o código de saída do processo. */
export function executarRelatorio(
  argumentos: string[],
  escrever: (texto: string) => void = console.log,
  escreverErro: (texto: string) => void = console.error,
): number {
  const { values } = parseArgs({
    args: argumentos,
    options: {
      lcov: { type: 'string' },
      'diff-cover': { type: 'string' },
      // O mesmo valor do --fail-under do diff-cover (COBERTURA_MINIMA no .github/workflows/ci.yml).
      minimo: { type: 'string' },
      saida: { type: 'string' },
    },
  });
  const minimo = Number(values.minimo);
  if (values.saida === undefined || values.minimo === undefined || !Number.isFinite(minimo)) {
    escreverErro(USO);
    return 1;
  }
  const texto = montarRelatorio({
    alteradas: alteradasDoDiffCover(lerSeExistir(values['diff-cover'])),
    global: percentagemGlobal(lerSeExistir(values.lcov)),
    minimo,
  });
  mkdirSync(dirname(values.saida), { recursive: true });
  writeFileSync(values.saida, texto);
  escrever(texto);
  return 0;
}

if (import.meta.main) process.exitCode = executarRelatorio(process.argv.slice(2));
