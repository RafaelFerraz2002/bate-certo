// Check do CI e do pre-commit (ADR-004, secção 7): falha se algum ficheiro versionado tiver um NIF
// ou um IBAN com o dígito de controlo válido que não esteja na lista de fictícios.
// Corre com `pnpm verificar:dados-reais`.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { lerFicticios, procurarDadosReais, textoParaVerificar } from './dados-reais.ts';

const LISTA = 'scripts/dados-ficticios.txt';

function lerTexto(caminho: string): string | null {
  try {
    return textoParaVerificar(readFileSync(caminho));
  } catch (erro) {
    // Apagado no disco mas ainda no índice do git: não há nada para ler.
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw erro;
  }
}

/** Verifica os ficheiros versionados do repositório em `raiz` e devolve o código de saída. */
export function executarVerificacao(
  raiz: string,
  escrever: (texto: string) => void = console.log,
  escreverErro: (texto: string) => void = console.error,
): number {
  const ficheiros = execFileSync('git', ['ls-files', '-z'], { cwd: raiz, encoding: 'utf8' })
    .split('\0')
    .filter((ficheiro) => ficheiro && ficheiro !== LISTA);
  const ficticios = lerFicticios(readFileSync(join(raiz, LISTA), 'utf8'));

  let total = 0;
  for (const ficheiro of ficheiros) {
    const texto = lerTexto(join(raiz, ficheiro));
    if (texto === null) continue; // binário ou apagado
    for (const achado of procurarDadosReais(texto, ficticios)) {
      escreverErro(`${ficheiro}:${achado.linha} ${achado.tapado}`);
      total++;
    }
  }

  if (total > 0) {
    escreverErro(
      `\n${total} número(s) com o dígito de controlo válido. Podem ser de clientes reais do ` +
        `gabinete (sigilo profissional): apaga-os ou troca-os por fictícios. Se forem fictícios ou ` +
        `da empresa de demonstração do Primavera, junta-os a ${LISTA}.`,
    );
    return 1;
  }
  escrever(`Sem NIFs nem IBANs reais em ${ficheiros.length} ficheiros.`);
  return 0;
}

if (import.meta.main) {
  const raiz = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  process.exitCode = executarVerificacao(raiz);
}
