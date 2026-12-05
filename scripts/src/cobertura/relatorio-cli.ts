// Escreve o comentário de cobertura do PR. Corre no job `Cobertura` do CI, mesmo quando o
// diff-cover falhou: node scripts/src/cobertura/relatorio-cli.ts --lcov <f> --diff-cover <json> --saida <md>

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';

import { alteradasDoDiffCover, montarRelatorio, percentagemGlobal } from './relatorio.ts';

// ADR-005, secção 6. O mesmo valor do --fail-under do diff-cover no .github/workflows/ci.yml.
const MINIMO = 80;

const { values } = parseArgs({
  options: {
    lcov: { type: 'string' },
    'diff-cover': { type: 'string' },
    saida: { type: 'string' },
  },
});

function lerSeExistir(ficheiro: string | undefined): string | null {
  return ficheiro !== undefined && existsSync(ficheiro) ? readFileSync(ficheiro, 'utf8') : null;
}

if (values.saida === undefined) {
  console.error('Uso: relatorio-cli.ts --lcov <lcov.info> --diff-cover <json> --saida <md>');
  process.exit(1);
}

const texto = montarRelatorio({
  alteradas: alteradasDoDiffCover(lerSeExistir(values['diff-cover'])),
  global: percentagemGlobal(lerSeExistir(values.lcov)),
  minimo: MINIMO,
});
mkdirSync(dirname(values.saida), { recursive: true });
writeFileSync(values.saida, texto);
console.log(texto);
