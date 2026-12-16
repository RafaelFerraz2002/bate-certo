// Demonstração ao gabinete (#189): os ficheiros fictícios do exemplo, na pasta configurada
// (`apps/api/demonstracao/`, feitos pela parte 4 do plano). A pasta pode ter um `exemplo.json` que
// diz o que é cada ficheiro, o que entra no exemplo, a data de referência e a conta:
//
//   { "ficheiros": [{ "nome": "saft.xml", "campo": "saft", "descricao": "…", "usarNoExemplo": true }],
//     "referencia": "2026-11-30", "conta": "12101" }
//
// Sem ele, o campo vem da extensão (.xml e .zip são o SAF-T; o resto, extratos) e o exemplo usa o
// SAF-T e os extratos que não são PDF (o mesmo extrato em MT940 e em PDF contava duas vezes); só
// com PDF, esses.

import { readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

import type { FicheirosDoExemplo } from '@bate-certo/contratos';
import { z } from 'zod';

const MANIFESTO = 'exemplo.json';

const esquemaDoManifesto = z.object({
  ficheiros: z.array(
    z.object({
      nome: z.string().min(1),
      campo: z.enum(['saft', 'extratos']),
      descricao: z.string(),
      usarNoExemplo: z.boolean().default(true),
    }),
  ),
  referencia: z.string().optional(),
  conta: z.string().optional(),
});

export type ManifestoDoExemplo = z.infer<typeof esquemaDoManifesto>;

/** Os ficheiros que não são do exemplo: a documentação e o manifesto. */
const FORA_DO_EXEMPLO = /^(\.|LEIA-ME|README)|\.md$/i;

/** O exemplo não está nesta instalação ou o manifesto está mal escrito. */
export class ErroDoExemplo extends Error {
  override readonly name = 'ErroDoExemplo';
}

const DESCRICOES = {
  saft: 'SAF-T de contabilidade de uma empresa fictícia.',
  extratos: 'Extrato bancário fictício.',
} as const;

function semManifesto(nomes: readonly string[]): ManifestoDoExemplo {
  const ficheiros = nomes
    .filter((nome) => !FORA_DO_EXEMPLO.test(nome) && nome !== MANIFESTO)
    .sort()
    .map((nome) => {
      const extensao = extname(nome).toLowerCase();
      const campo = extensao === '.xml' || extensao === '.zip' ? 'saft' : 'extratos';
      return { nome, campo, descricao: DESCRICOES[campo], pdf: extensao === '.pdf' } as const;
    });
  const haExtratosSemSerPdf = ficheiros.some((f) => f.campo === 'extratos' && !f.pdf);
  return {
    ficheiros: ficheiros.map(({ pdf, ...ficheiro }) => ({
      ...ficheiro,
      usarNoExemplo: ficheiro.campo === 'saft' || !pdf || !haExtratosSemSerPdf,
    })),
  };
}

/** O manifesto do exemplo da `pasta`: o `exemplo.json` ou, sem ele, o que está na pasta. */
export async function lerManifesto(pasta: string): Promise<ManifestoDoExemplo> {
  let nomes: string[];
  try {
    nomes = await readdir(pasta);
  } catch {
    throw new ErroDoExemplo('Os ficheiros do exemplo não estão nesta instalação.');
  }
  if (!nomes.includes(MANIFESTO)) return semManifesto(nomes);
  const texto = await readFile(join(pasta, MANIFESTO), 'utf8');
  let json: unknown;
  try {
    json = JSON.parse(texto);
  } catch {
    json = undefined;
  }
  const resultado = esquemaDoManifesto.safeParse(json);
  if (!resultado.success) {
    throw new ErroDoExemplo(`O ${MANIFESTO} do exemplo não está bem escrito.`);
  }
  const emFalta = resultado.data.ficheiros.find((f) => !nomes.includes(f.nome));
  if (emFalta !== undefined) {
    throw new ErroDoExemplo(`Falta o ficheiro ${emFalta.nome} do exemplo.`);
  }
  return resultado.data;
}

/** A lista do contrato. */
export const listaDoExemplo = (manifesto: ManifestoDoExemplo): FicheirosDoExemplo => ({
  ficheiros: manifesto.ficheiros.map(({ nome, campo, descricao }) => ({ nome, campo, descricao })),
});

/**
 * Os bytes de um ficheiro do exemplo, só se estiver no manifesto: o nome nunca vira um caminho
 * por si (nada de `../`).
 */
export async function lerFicheiroDoExemplo(
  pasta: string,
  manifesto: ManifestoDoExemplo,
  nome: string,
): Promise<Uint8Array | undefined> {
  const ficheiro = manifesto.ficheiros.find((f) => f.nome === nome);
  if (ficheiro === undefined) return undefined;
  return readFile(join(pasta, ficheiro.nome));
}
