import { fileURLToPath } from 'node:url';

import { criarGerador, type LayoutExtrato } from '@bate-certo/dados-ficticios';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

import { ibanValido, nifValido, procurarDadosReais } from './dados-reais.ts';

// O gerador de dados fictícios (#63) e o check de dados reais (ADR-004, secção 7) usam a mesma regra
// do dígito de controlo: nenhum NIF nem IBAN gerado pode ser um que o check deixaria passar como real.
// O gerador não pode importar os scripts, por isso a confirmação faz-se aqui, com o próprio check.

const SEMENTES = Array.from({ length: 300 }, (_, i) => i);
const LAYOUTS: readonly LayoutExtrato[] = [
  'debito-credito',
  'coluna-com-sinal',
  'sufixo-dc',
  'datas-curtas',
  'moeda-valor-saldo',
  'valor-saldo-contabilistico',
  'montante-saldo-moeda',
  'montante-saldo-texto',
  'debito-credito-valor',
];

/** Tudo o que o gerador sabe fazer, a partir de uma semente: o texto que o check vai ler. */
function tudoDoGerador(semente: number) {
  const gerador = criarGerador(semente);
  const gabinetes = gerador.gabinetes();
  const contas = gabinetes.flatMap((g) => g.empresas.flatMap((e) => e.contas));
  const extratos = contas.map((conta) => gerador.extrato(conta, { valoresRepetidos: 3 }));
  const paginas = extratos.flatMap((extrato, i) =>
    gerador.paginas(extrato, { layout: LAYOUTS[i % LAYOUTS.length] ?? 'debito-credito' }),
  );
  return {
    gabinetes,
    extratos,
    seguidos: contas.map((conta) => gerador.extratosSeguidos(conta, { quantidade: 3 })),
    lancamentos: gerador.lancamentos({ quantidade: 30 }),
    espelhos: extratos.map((extrato) => gerador.espelhoDoExtrato(extrato)),
    paginas,
    ruido: gerador.comRuido(paginas, { probabilidade: 0.3 }),
  };
}

describe('o gerador e o check de dados reais (#63)', () => {
  it('nenhum NIF nem IBAN gerado tem o dígito de controlo válido', () => {
    for (const semente of SEMENTES) {
      const gabinetes = criarGerador(semente).gabinetes({ empresasPorGabinete: 4 });
      const empresas = gabinetes.flatMap((g) => g.empresas);
      for (const { nif } of [...gabinetes, ...empresas]) expect(nifValido(nif)).toBe(false);
      for (const { iban } of empresas.flatMap((e) => e.contas))
        expect(ibanValido(iban)).toBe(false);
    }
  });

  it('o check não encontra nada em nada do que o gerador dá', () => {
    for (const semente of SEMENTES.slice(0, 40)) {
      const texto = JSON.stringify(tudoDoGerador(semente), null, 1);
      expect(procurarDadosReais(texto, new Set())).toEqual([]);
    }
  });
});

describe('o gerador não usa Math.random() nem o relógio (#63)', { timeout: 30_000 }, () => {
  const raiz = fileURLToPath(new URL('../..', import.meta.url));
  const eslint = new ESLint({ cwd: raiz, overrideConfig: [tseslint.configs.disableTypeChecked] });
  const MENSAGEM = 'O gerador de dados fictícios só usa a semente';

  async function errosDoGerador(codigo: string): Promise<string[]> {
    const [resultado] = await eslint.lintText(codigo, {
      filePath: `${raiz}packages/dados-ficticios/src/exemplo.ts`,
    });
    return (resultado?.messages ?? []).map((m) => m.message).filter((m) => m.includes(MENSAGEM));
  }

  it.each([
    ['Math.random()', 'export const x = Math.random();\n'],
    ['Date.now()', 'export const x = Date.now();\n'],
    ['new Date()', 'export const x = new Date();\n'],
    ['Date()', 'export const x = Date();\n'],
    ['performance.now()', 'export const x = performance.now();\n'],
  ])('proíbe %s', async (_nome, codigo) => {
    expect(await errosDoGerador(codigo)).toHaveLength(1);
  });

  it('permite as contas com datas que não leem o relógio', async () => {
    const codigo =
      'export const a = Date.UTC(2026, 0, 1);\nexport const b = new Date(a).getUTCDate();\n';
    expect(await errosDoGerador(codigo)).toEqual([]);
  });

  it('continua a aplicar a regra do dinheiro no gerador', async () => {
    const [resultado] = await eslint.lintText("export const x = Number('1.5');\n", {
      filePath: `${raiz}packages/dados-ficticios/src/exemplo.ts`,
    });
    const mensagens = (resultado?.messages ?? []).map((m) => m.message);
    expect(mensagens.some((m) => m.includes('Dinheiro só com o pacote `dinheiro`'))).toBe(true);
  });
});
