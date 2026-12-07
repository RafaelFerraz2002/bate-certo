import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

// Regra do dinheiro (ADR-001, secção 2; #48): fora dos testes, o código das apps e dos pacotes não
// converte nem arredonda valores com números de casas decimais. Usa o pacote `dinheiro`.

const raiz = fileURLToPath(new URL('../..', import.meta.url));

const eslint = new ESLint({
  cwd: raiz,
  overrideConfig: [tseslint.configs.disableTypeChecked],
});

const MENSAGEM = 'Dinheiro só com o pacote `dinheiro`';

async function errosDeDinheiro(ficheiro: string, codigo: string): Promise<string[]> {
  const [resultado] = await eslint.lintText(codigo, { filePath: `${raiz}${ficheiro}` });
  return (resultado?.messages ?? []).map((m) => m.message).filter((m) => m.includes(MENSAGEM));
}

const CODIGO_DO_DOMINIO = 'packages/dominio/src/comum/exemplo.ts';

describe('regra do dinheiro no lint', () => {
  it.each([
    ['parseFloat', "export const x = parseFloat('1.5');\n"],
    ['Number.parseFloat', "export const x = Number.parseFloat('1.5');\n"],
    ['Number(...)', "export const x = Number('1.5');\n"],
    ['.toFixed', 'export const x = (1.5).toFixed(2);\n'],
    ['.toPrecision', 'export const x = (1.5).toPrecision(3);\n'],
  ])('proíbe %s no código de um pacote', async (_nome, codigo) => {
    expect(await errosDeDinheiro(CODIGO_DO_DOMINIO, codigo)).toHaveLength(1);
  });

  it('proíbe também no código das apps', async () => {
    const erros = await errosDeDinheiro(
      'apps/api/src/exemplo.ts',
      "export const x = parseFloat('1');\n",
    );
    expect(erros).toHaveLength(1);
  });

  it('permite Number.parseInt com base 10 e os outros métodos de Number', async () => {
    const codigo =
      "export const x = Number.parseInt('12', 10);\nexport const y = Number.isSafeInteger(x);\n";
    expect(await errosDeDinheiro(CODIGO_DO_DOMINIO, codigo)).toHaveLength(0);
  });

  it('não se aplica aos testes nem aos scripts do repositório', async () => {
    const codigo = "export const x = Number('1.5').toFixed(2);\n";
    expect(await errosDeDinheiro('packages/dominio/src/comum/exemplo.test.ts', codigo)).toEqual([]);
    expect(await errosDeDinheiro('scripts/src/exemplo.ts', codigo)).toEqual([]);
  });
});
