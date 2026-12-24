import { rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Testes das fronteiras entre pacotes e áreas (ADR-001, secções 1 e 6; ADR-005): correm o ESLint
// do repositório sobre ficheiros virtuais e verificam que os imports proibidos dão erro.

const raiz = fileURLToPath(new URL('../..', import.meta.url));

const eslint = new ESLint({
  cwd: raiz,
  // Os ficheiros são virtuais: as regras com tipos não os conseguem analisar.
  overrideConfig: [tseslint.configs.disableTypeChecked],
});

async function errosDeFronteira(ficheiro: string, codigo: string): Promise<string[]> {
  const [resultado] = await eslint.lintText(codigo, { filePath: `${raiz}${ficheiro}` });
  return (resultado?.messages ?? [])
    .filter((m) => m.ruleId?.startsWith('boundaries/'))
    .map((m) => m.message);
}

// Cada teste corre o ESLint a sério: no CI, com a cobertura ligada, passa dos 5 s por omissão (#115).
const LIMITE = { timeout: 30_000 };

const MENSAGEM_BASE_DE_DADOS = 'Só o código em apps/api/src/database pode usar a base de dados.';
const MENSAGEM_INTERFACE = 'O domínio é lógica pura: não importa React nem NestJS.';
const MENSAGEM_AREAS =
  'Uma área do domínio não importa outra área; o que é partilhado vai para comum/.';
const MENSAGEM_DADOS_FICTICIOS =
  'O gerador de dados fictícios só se importa nos ficheiros de teste (*.test.ts), pelo seu src/index.ts.';

describe('fronteiras do domínio', LIMITE, () => {
  it('o dominio não pode importar o pg', async () => {
    const erros = await errosDeFronteira(
      'packages/dominio/src/bancaria/exemplo.ts',
      "import pg from 'pg';\nexport const x = pg;\n",
    );
    expect(erros).toContain(MENSAGEM_BASE_DE_DADOS);
  });

  it('o dominio não pode importar o drizzle', async () => {
    const erros = await errosDeFronteira(
      'packages/dominio/src/comum/exemplo.ts',
      "import { sql } from 'drizzle-orm';\nexport const x = sql;\n",
    );
    expect(erros).toContain(MENSAGEM_BASE_DE_DADOS);
  });

  it('o dominio não pode importar a base de dados da API por caminho relativo', async () => {
    const erros = await errosDeFronteira(
      'packages/dominio/src/bancaria/exemplo.ts',
      "export * from '../../../../apps/api/src/database/index.ts';\n",
    );
    expect(erros).not.toHaveLength(0);
  });

  it('uma área do domínio não importa outra', async () => {
    const erros = await errosDeFronteira(
      'packages/dominio/src/bancaria/exemplo.ts',
      "export * from '../efatura/index.ts';\n",
    );
    expect(erros).toContain(MENSAGEM_AREAS);
  });

  it('uma área pode importar comum', async () => {
    const erros = await errosDeFronteira(
      'packages/dominio/src/bancaria/exemplo.ts',
      "export * from '../comum/index.ts';\n",
    );
    expect(erros).toEqual([]);
  });

  it('uma área pode importar ficheiros da própria área', async () => {
    const erros = await errosDeFronteira(
      'packages/dominio/src/bancaria/exemplo.ts',
      "export * from './index.ts';\n",
    );
    expect(erros).toEqual([]);
  });

  it('o dominio não pode importar o React nem o NestJS', async () => {
    const erros = await errosDeFronteira(
      'packages/dominio/src/bancaria/exemplo.ts',
      "import { useState } from 'react';\nimport { Injectable } from '@nestjs/common';\nexport const x = [useState, Injectable];\n",
    );
    expect(erros).toHaveLength(2);
  });
});

describe('fronteiras entre pacotes e apps', LIMITE, () => {
  it('a base de dados da API pode importar o pg', async () => {
    const erros = await errosDeFronteira(
      'apps/api/src/database/exemplo.ts',
      "import pg from 'pg';\nexport const x = pg;\n",
    );
    expect(erros).toEqual([]);
  });

  it('o resto da API não pode importar o pg', async () => {
    const erros = await errosDeFronteira(
      'apps/api/src/exemplo.ts',
      "import pg from 'pg';\nexport const x = pg;\n",
    );
    expect(erros).toContain(MENSAGEM_BASE_DE_DADOS);
  });

  it('a web não importa a api', async () => {
    const erros = await errosDeFronteira(
      'apps/web/src/exemplo.ts',
      "export * from '../../api/src/index.ts';\n",
    );
    expect(erros).not.toHaveLength(0);
  });

  it('o dinheiro não importa o dominio', async () => {
    const erros = await errosDeFronteira(
      'packages/dinheiro/src/exemplo.ts',
      "export * from '../../dominio/src/index.ts';\n",
    );
    expect(erros).not.toHaveLength(0);
  });

  it('um pacote nosso só se importa se estiver nas dependências', async () => {
    const erros = await errosDeFronteira(
      'packages/dinheiro/src/exemplo.ts',
      "export * from '@bate-certo/dominio';\n",
    );
    expect(erros).not.toHaveLength(0);
  });

  it('o ficheiros pode importar o dominio pelo index.ts', async () => {
    const erros = await errosDeFronteira(
      'packages/ficheiros/src/exemplo.ts',
      "export * from '../../dominio/src/index.ts';\n",
    );
    expect(erros).toEqual([]);
  });

  it('um pacote só se importa pelo seu index.ts', async () => {
    const erros = await errosDeFronteira(
      'packages/ficheiros/src/exemplo.ts',
      "export * from '../../dominio/src/bancaria/index.ts';\n",
    );
    expect(erros).not.toHaveLength(0);
  });

  describe('com um ficheiro interno no dinheiro', () => {
    // O dinheiro ainda só tem o index.ts: cria-se um ficheiro interno só para este teste.
    const interno = `${raiz}packages/dinheiro/src/interno-do-teste.ts`;
    beforeAll(() => writeFileSync(interno, 'export const x = 1;\n'));
    afterAll(() => rmSync(interno, { force: true }));

    it('outro pacote não importa um ficheiro interno do dinheiro', async () => {
      const erros = await errosDeFronteira(
        'packages/ficheiros/src/exemplo.ts',
        "export * from '../../dinheiro/src/interno-do-teste.ts';\n",
      );
      expect(erros).toContain('Um pacote só se importa pelo seu src/index.ts.');
    });

    it('o próprio dinheiro importa o seu ficheiro interno', async () => {
      const erros = await errosDeFronteira(
        'packages/dinheiro/src/exemplo.ts',
        "export * from './interno-do-teste.ts';\n",
      );
      expect(erros).toEqual([]);
    });
  });

  it('um pacote importa os seus próprios ficheiros', async () => {
    const erros = await errosDeFronteira(
      'packages/dinheiro/src/exemplo.ts',
      "export * from './index.ts';\n",
    );
    expect(erros).toEqual([]);
  });
});

describe('base de dados da API (#49)', LIMITE, () => {
  const MENSAGEM = 'A base de dados só se usa pelo seu index.ts.';
  const MENSAGEM_TESTES_API =
    'O arranque dos testes da API usa a base de dados só pelo index.ts, migrar.ts e preparar-base.ts.';

  it.each([
    './database/base-de-dados.ts',
    './database/esquema/index.ts',
    './database/preparar-base.ts',
  ])('o resto da API só importa o index.ts da base de dados: %s', async (caminho) => {
    const erros = await errosDeFronteira(
      'apps/api/src/exemplo.ts',
      `export * from '${caminho}';\n`,
    );
    expect(erros).toContain(MENSAGEM);
  });

  it('o resto da API importa o index.ts da base de dados', async () => {
    const erros = await errosDeFronteira(
      'apps/api/src/exemplo.ts',
      "export * from './database/index.ts';\n",
    );
    expect(erros).toEqual([]);
  });

  it('a base de dados importa os seus ficheiros', async () => {
    const erros = await errosDeFronteira(
      'apps/api/src/database/exemplo.ts',
      "export * from './base-de-dados.ts';\n",
    );
    expect(erros).toEqual([]);
  });

  it.each(['../src/database/migrar.ts', '../src/database/preparar-base.ts'])(
    'o arranque global dos testes da API usa o caminho do administrador: %s',
    async (caminho) => {
      const erros = await errosDeFronteira(
        'apps/api/testes/exemplo.ts',
        `export * from '${caminho}';\n`,
      );
      expect(erros).toEqual([]);
    },
  );

  it('o arranque global dos testes da API não importa o pg diretamente', async () => {
    const erros = await errosDeFronteira(
      'apps/api/testes/exemplo.ts',
      "import pg from 'pg';\nexport const x = pg;\n",
    );
    expect(erros).toContain(MENSAGEM_BASE_DE_DADOS);
  });

  it.each(['../src/database/base-de-dados.ts', '../src/database/esquema/index.ts'])(
    'o arranque global dos testes da API não passa ao lado da entrada única: %s',
    async (caminho) => {
      const erros = await errosDeFronteira(
        'apps/api/testes/exemplo.ts',
        `export * from '${caminho}';\n`,
      );
      expect(erros).toContain(MENSAGEM_TESTES_API);
    },
  );
});

describe('gerador de dados fictícios (#63)', LIMITE, () => {
  const IMPORTAR_GERADOR =
    "import { criarGerador } from '@bate-certo/dados-ficticios';\nexport const x = criarGerador;\n";

  it.each([
    'packages/ficheiros/src/exemplo.ts',
    'packages/dominio/src/bancaria/exemplo.ts',
    'scripts/src/exemplo.ts',
  ])('fora dos testes, ninguém importa o gerador: %s', async (ficheiro) => {
    const erros = await errosDeFronteira(ficheiro, IMPORTAR_GERADOR);
    expect(erros).toContain(MENSAGEM_DADOS_FICTICIOS);
  });

  it.each([
    'packages/ficheiros/src/exemplo.test.ts',
    'packages/dominio/src/bancaria/exemplo.test.ts',
    'scripts/src/exemplo.test.ts',
  ])('um teste importa o gerador: %s', async (ficheiro) => {
    const erros = await errosDeFronteira(ficheiro, IMPORTAR_GERADOR);
    expect(erros).toEqual([]);
  });

  it('fora dos testes, nem por caminho relativo', async () => {
    const erros = await errosDeFronteira(
      'packages/ficheiros/src/exemplo.ts',
      "export * from '../../dados-ficticios/src/index.ts';\n",
    );
    expect(erros).toContain(MENSAGEM_DADOS_FICTICIOS);
  });

  it('um teste só importa o gerador pelo index.ts', async () => {
    const erros = await errosDeFronteira(
      'packages/ficheiros/src/exemplo.test.ts',
      "export * from '../../dados-ficticios/src/aleatorio.ts';\n",
    );
    expect(erros).not.toHaveLength(0);
  });

  it('o gerador importa o dinheiro e os seus próprios ficheiros', async () => {
    const erros = await errosDeFronteira(
      'packages/dados-ficticios/src/exemplo.ts',
      "export * from '@bate-certo/dinheiro';\nexport * from './aleatorio.ts';\n",
    );
    expect(erros).toEqual([]);
  });

  it('o gerador não importa o dominio nem os ficheiros', async () => {
    const erros = await errosDeFronteira(
      'packages/dados-ficticios/src/exemplo.ts',
      "export * from '../../dominio/src/index.ts';\nexport * from '../../ficheiros/src/index.ts';\n",
    );
    expect(erros).toHaveLength(2);
  });
});

describe('ferramentas do repositório, em scripts/ (#185)', LIMITE, () => {
  it.each(['scripts/src/exemplo.ts', 'scripts/src/exemplo.test.ts'])(
    'importam o ficheiros pelo nome e pelo index.ts: %s',
    async (ficheiro) => {
      const erros = await errosDeFronteira(
        ficheiro,
        "export * from '@bate-certo/ficheiros';\nexport * from '../../packages/ficheiros/src/index.ts';\n",
      );
      expect(erros).toEqual([]);
    },
  );

  it('não importam os ficheiros internos do ficheiros', async () => {
    const erros = await errosDeFronteira(
      'scripts/src/exemplo.ts',
      "export * from '../../packages/ficheiros/src/extratos/movimentos.ts';\n",
    );
    expect(erros).toEqual(['Um pacote só se importa pelo seu src/index.ts.']);
  });

  it.each([
    '../../packages/dominio/src/index.ts',
    '../../packages/dinheiro/src/index.ts',
    '../../packages/contratos/src/index.ts',
    '../../apps/api/src/app.ts',
  ])('não importam os outros pacotes nem as apps: %s', async (caminho) => {
    const erros = await errosDeFronteira('scripts/src/exemplo.ts', `export * from '${caminho}';\n`);
    expect(erros).toHaveLength(1);
  });
});

describe('ficheiros e imports desconhecidos', LIMITE, () => {
  it('um ficheiro fora de apps, packages e scripts dá erro', async () => {
    const erros = await errosDeFronteira('instalador/exemplo.ts', 'export const x = 1;\n');
    expect(erros).not.toEqual([]);
  });

  it('um import que não resolve dá erro', async () => {
    const erros = await errosDeFronteira(
      'packages/dominio/src/bancaria/exemplo.ts',
      "export * from '../efatura/nao-existe.ts';\n",
    );
    expect(erros).not.toEqual([]);
  });

  it('os subcaminhos do pg e do React também contam', async () => {
    const erros = await errosDeFronteira(
      'packages/dominio/src/bancaria/exemplo.ts',
      "import { Client } from 'pg/lib/client';\nimport { createRoot } from 'react-dom/client';\nexport const x = [Client, createRoot];\n",
    );
    expect(erros).toEqual([MENSAGEM_BASE_DE_DADOS, MENSAGEM_INTERFACE]);
  });

  it('as fronteiras valem também para .mts e .js', async () => {
    for (const ficheiro of ['exemplo.mts', 'exemplo.js']) {
      const erros = await errosDeFronteira(
        `packages/dominio/src/bancaria/${ficheiro}`,
        "import pg from 'pg';\nexport const x = pg;\n",
      );
      expect(erros).toContain(MENSAGEM_BASE_DE_DADOS);
    }
  });
});

describe('ficheiros de configuração', LIMITE, () => {
  // Com as regras com tipos ligadas, como no `pnpm lint`: um vite.config.ts ou drizzle.config.ts
  // fica fora do `include` do tsconfig de cada pacote e não pode partir o lint.
  const eslintCompleto = new ESLint({ cwd: raiz });
  const config = `${raiz}apps/web/exemplo-do-teste.config.ts`;
  beforeAll(() => writeFileSync(config, 'export default { root: true };\n'));
  afterAll(() => rmSync(config, { force: true }));

  it('um *.config.ts de uma app passa no lint', async () => {
    const [resultado] = await eslintCompleto.lintFiles([config]);
    expect(resultado?.messages.map((m) => m.message)).toEqual([]);
  });

  it('os ficheiros de configuração da raiz passam no lint', async () => {
    const resultados = await eslintCompleto.lintFiles(['eslint.config.mjs', 'prettier.config.mjs']);
    expect(resultados.flatMap((r) => r.messages.map((m) => m.message))).toEqual([]);
  });
});
