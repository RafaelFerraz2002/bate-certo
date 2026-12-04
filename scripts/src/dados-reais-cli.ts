// Check do CI (ADR-004, secção 7): falha se algum ficheiro versionado tiver um NIF ou um IBAN com
// o dígito de controlo válido que não esteja na lista de fictícios. Corre com `pnpm verificar:dados-reais`.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { lerFicticios, procurarDadosReais, textoParaVerificar } from './dados-reais.ts';

const LISTA = 'scripts/dados-ficticios.txt';

const raiz = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const ficheiros = execFileSync('git', ['ls-files', '-z'], { cwd: raiz, encoding: 'utf8' })
  .split('\0')
  .filter((ficheiro) => ficheiro && ficheiro !== LISTA);
const ficticios = lerFicticios(readFileSync(join(raiz, LISTA), 'utf8'));

let total = 0;
for (const ficheiro of ficheiros) {
  let texto: string | null;
  try {
    texto = textoParaVerificar(readFileSync(join(raiz, ficheiro)));
  } catch {
    continue; // apagado no disco mas ainda no índice do git
  }
  if (texto === null) continue; // binário
  for (const achado of procurarDadosReais(texto, ficticios)) {
    console.error(`${ficheiro}:${achado.linha} ${achado.tapado}`);
    total++;
  }
}

if (total > 0) {
  console.error(
    `\n${total} número(s) com o dígito de controlo válido. Podem ser de clientes reais do gabinete ` +
      `(sigilo profissional): apaga-os ou troca-os por fictícios. Se forem fictícios ou da empresa ` +
      `de demonstração do Primavera, junta-os a ${LISTA}.`,
  );
  process.exit(1);
}
console.log(`Sem NIFs nem IBANs reais em ${ficheiros.length} ficheiros.`);
