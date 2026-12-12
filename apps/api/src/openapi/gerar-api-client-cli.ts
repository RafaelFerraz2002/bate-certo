// Gera o @bate-certo/api-client a partir da API (#163):
// `pnpm --filter @bate-certo/api gerar-api-client` escreve os ficheiros, e com `--verificar` só
// confirma que estão em dia (um teste do apps/api faz a mesma verificação no CI).

import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { gerarFicheirosDoCliente } from './documento.ts';

/** A raiz do repositório, procurada a partir daqui (corre de src/openapi/ ou do build, em dist/). */
function raizDoRepositorio(pasta = import.meta.dirname): string {
  if (existsSync(join(pasta, 'pnpm-workspace.yaml'))) return pasta;
  const acima = dirname(pasta);
  if (acima === pasta)
    throw new Error('Não encontrei a raiz do repositório (pnpm-workspace.yaml).');
  return raizDoRepositorio(acima);
}

/** A pasta do packages/api-client. */
export const PASTA_DO_CLIENTE = join(raizDoRepositorio(), 'packages/api-client');

function caminhos(pasta: string): { documento: string; tipos: string } {
  return { documento: join(pasta, 'openapi.json'), tipos: join(pasta, 'src/esquema.gen.ts') };
}

async function lerOuVazio(caminho: string): Promise<string> {
  try {
    return await readFile(caminho, 'utf8');
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw erro;
  }
}

/** Os ficheiros gerados em `pasta` que estão desatualizados (vazio se estão todos em dia). */
export async function ficheirosDesatualizados(pasta = PASTA_DO_CLIENTE): Promise<string[]> {
  const gerados = await gerarFicheirosDoCliente();
  const desatualizados: string[] = [];
  for (const tipo of ['documento', 'tipos'] as const) {
    const caminho = caminhos(pasta)[tipo];
    if ((await lerOuVazio(caminho)) !== gerados[tipo]) desatualizados.push(caminho);
  }
  return desatualizados;
}

/** Escreve os ficheiros gerados em `pasta` (que já tem de ter a subpasta src/). */
export async function escreverFicheiros(pasta = PASTA_DO_CLIENTE): Promise<void> {
  const gerados = await gerarFicheirosDoCliente();
  await writeFile(caminhos(pasta).documento, gerados.documento);
  await writeFile(caminhos(pasta).tipos, gerados.tipos);
}

/** Corre o gerador com os argumentos da linha de comandos e devolve o código de saída. */
export async function executarGerador(
  argumentos: readonly string[],
  pasta = PASTA_DO_CLIENTE,
  escreverErro: (texto: string) => void = console.error,
): Promise<number> {
  if (argumentos.length === 0) {
    await escreverFicheiros(pasta);
    return 0;
  }
  if (argumentos.length > 1 || argumentos[0] !== '--verificar') {
    escreverErro('Uso: gerar-api-client [--verificar]');
    return 2;
  }
  const desatualizados = await ficheirosDesatualizados(pasta);
  for (const caminho of desatualizados) escreverErro(`Desatualizado: ${caminho}`);
  if (desatualizados.length === 0) return 0;
  escreverErro('Corre: pnpm --filter @bate-certo/api gerar-api-client');
  return 1;
}

if (import.meta.main) {
  process.exitCode = await executarGerador(process.argv.slice(2));
}
