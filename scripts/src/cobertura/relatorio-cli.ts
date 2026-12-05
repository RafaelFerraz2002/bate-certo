// Escreve o comentário de cobertura do PR. Corre no job `Cobertura` do CI, mesmo quando o
// diff-cover falhou:
// node scripts/src/cobertura/relatorio-cli.ts --lcov <f> --diff-cover <json> --minimo <n> --saida <md>

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';

import { alteradasDoDiffCover, montarRelatorio, percentagemGlobal } from './relatorio.ts';

const { values } = parseArgs({
  options: {
    lcov: { type: 'string' },
    'diff-cover': { type: 'string' },
    // O mesmo valor do --fail-under do diff-cover (COBERTURA_MINIMA no .github/workflows/ci.yml).
    minimo: { type: 'string' },
    saida: { type: 'string' },
  },
});

function lerSeExistir(ficheiro: string | undefined): string | null {
  return ficheiro !== undefined && existsSync(ficheiro) ? readFileSync(ficheiro, 'utf8') : null;
}

const minimo = Number(values.minimo);
if (values.saida === undefined || !Number.isFinite(minimo)) {
  console.error(
    'Uso: relatorio-cli.ts --lcov <lcov.info> --diff-cover <json> --minimo <n> --saida <md>',
  );
  process.exit(1);
}

const texto = montarRelatorio({
  alteradas: alteradasDoDiffCover(lerSeExistir(values['diff-cover'])),
  global: percentagemGlobal(lerSeExistir(values.lcov)),
  minimo,
});
mkdirSync(dirname(values.saida), { recursive: true });
writeFileSync(values.saida, texto);
console.log(texto);
