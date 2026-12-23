import js from '@eslint/js';
import boundaries from 'eslint-plugin-boundaries';
import checkFile from 'eslint-plugin-check-file';
import tseslint from 'typescript-eslint';

// Cada biblioteca com os seus subcaminhos (`pg/lib/client`, `react-dom/client`).
const BASE_DE_DADOS = ['pg', 'pg/**', 'pg-*', 'pg-*/**', 'drizzle-orm', 'drizzle-orm/**'];
const INTERFACE_E_FRAMEWORK = [
  'react',
  'react/**',
  'react-*',
  'react-*/**',
  '@tanstack/react-*',
  '@nestjs/**',
];

const CODIGO = '**/*.{ts,tsx,mts,cts,js,mjs,cjs}';

/** Um pacote de `packages/`, pelo nome da pasta. */
const pacote = (...nomes) => ({ element: { type: 'package', captured: { nome: nomes } } });

/**
 * Dinheiro (ADR-001, secção 2; #48): fora dos testes, as apps e os pacotes não convertem nem
 * arredondam valores com números de casas decimais; usam o pacote `dinheiro`. `Number.parseInt(x, 10)`
 * continua permitido para algarismos. Se um ticket precisar de mais, para e pergunta ao dono.
 * Os testes estão em scripts/src/dinheiro-lint.test.ts.
 */
const MENSAGEM_DINHEIRO =
  'Dinheiro só com o pacote `dinheiro` (cêntimos inteiros, ADR-001 §2): nada de';
const SINTAXE_DO_DINHEIRO = [
  {
    selector: "MemberExpression[object.name='Number'][property.name='parseFloat']",
    message: `${MENSAGEM_DINHEIRO} Number.parseFloat.`,
  },
  {
    selector:
      ":matches(CallExpression, NewExpression)[callee.type='Identifier'][callee.name='Number']",
    message: `${MENSAGEM_DINHEIRO} Number(...).`,
  },
  {
    selector: 'CallExpression > MemberExpression.callee[property.name=/^to(Fixed|Precision)$/]',
    message: `${MENSAGEM_DINHEIRO} .toFixed nem .toPrecision.`,
  },
];
const dinheiro = {
  files: ['{apps,packages}/*/src/**/*.{ts,tsx,mts,cts}'],
  ignores: ['**/*.test.{ts,tsx}', '**/*.spec.{ts,tsx}'],
  rules: {
    'no-restricted-globals': [
      'error',
      { name: 'parseFloat', message: `${MENSAGEM_DINHEIRO} parseFloat.` },
    ],
    'no-restricted-syntax': ['error', ...SINTAXE_DO_DINHEIRO],
  },
};

/**
 * Gerador de dados fictícios (ADR-005, secção 7; #63): os dados vêm só da semente, para uma falha se
 * poder repetir. Sem Math.random() nem o relógio; as contas com datas (Date.UTC, new Date(ms)) podem.
 * Junta-se à regra do dinheiro, porque o `no-restricted-syntax` de um bloco substitui o do anterior.
 * Os testes estão em scripts/src/dados-ficticios.test.ts.
 */
const MENSAGEM_SEMENTE =
  'O gerador de dados fictícios só usa a semente (ADR-005 §7): nada de Math.random() nem do relógio';
const semSorteNemRelogio = {
  files: ['packages/dados-ficticios/src/**/*.{ts,mts,cts}'],
  ignores: ['**/*.test.ts'],
  rules: {
    'no-restricted-properties': [
      'error',
      { object: 'Math', property: 'random', message: `${MENSAGEM_SEMENTE}.` },
      { object: 'Date', property: 'now', message: `${MENSAGEM_SEMENTE}.` },
      { object: 'performance', property: 'now', message: `${MENSAGEM_SEMENTE}.` },
    ],
    'no-restricted-syntax': [
      'error',
      ...SINTAXE_DO_DINHEIRO,
      {
        selector: "NewExpression[callee.name='Date'][arguments.length=0]",
        message: `${MENSAGEM_SEMENTE}.`,
      },
      {
        selector: "CallExpression[callee.type='Identifier'][callee.name='Date']",
        message: `${MENSAGEM_SEMENTE}.`,
      },
    ],
  },
};

/**
 * Fronteiras entre pacotes, apps e áreas do domínio (ADR-001, secções 1 e 6; ADR-005).
 * Tudo o que não está permitido aqui é proibido, incluindo ficheiros fora de qualquer elemento e
 * imports que não se resolvem. Os testes estão em scripts/src/fronteiras.test.ts.
 */
const fronteiras = {
  files: [CODIGO],
  plugins: { boundaries },
  settings: {
    // Os padrões são relativos à raiz do repositório, e não à pasta onde o ESLint corre.
    'boundaries/root-path': import.meta.dirname,
    'import/resolver': { typescript: { alwaysTryTypes: true } },
    // Os mais específicos primeiro: cada ficheiro pertence ao elemento mais próximo.
    'boundaries/elements': [
      { type: 'dominio-area', pattern: 'packages/dominio/src/*', capture: ['area'] },
      { type: 'api-database', pattern: 'apps/api/src/database' },
      { type: 'api-module', pattern: 'apps/api/src/modules/*' },
      { type: 'app-api', pattern: 'apps/api' },
      { type: 'app-web', pattern: 'apps/web' },
      { type: 'package', pattern: 'packages/*', capture: ['nome'] },
      { type: 'scripts', pattern: 'scripts' },
    ],
    // Ficheiros de configuração na raiz (eslint.config.mjs, prettier.config.mjs): conhecidos, mas
    // fora de qualquer elemento.
    // Os testes, que podem importar o gerador de dados fictícios (#63).
    'boundaries/files': [
      { pattern: '*.{js,mjs,cjs,ts}', category: 'config' },
      { pattern: '**/*.test.{ts,tsx}', category: 'teste' },
    ],
  },
  rules: {
    // Uma app ou pasta nova tem de ser declarada nos elementos acima, ou não teria fronteiras.
    'boundaries/no-unknown-files': 'error',
    'boundaries/no-unknown-dependencies': 'error',
    'boundaries/dependencies': [
      'error',
      {
        default: 'disallow',
        checkAllOrigins: true,
        // Ganha a última política que se aplica.
        policies: [
          // Bibliotecas externas e módulos do Node: permitidos a todos, com as exceções abaixo.
          { allow: { to: { module: { origin: ['external', 'core'] } } } },

          // Pacotes (o dinheiro não importa nenhum pacote nosso).
          {
            from: [pacote('dominio'), { element: { type: 'dominio-area' } }],
            allow: { to: pacote('dinheiro') },
          },
          {
            from: pacote('dominio'),
            allow: { to: { element: { type: 'dominio-area' } } },
          },
          { from: pacote('ficheiros'), allow: { to: pacote('dominio', 'dinheiro') } },
          { from: pacote('contratos'), allow: { to: pacote('dinheiro') } },
          { from: pacote('dados-ficticios'), allow: { to: pacote('dinheiro') } },
          { from: pacote('api-client'), allow: { to: pacote('contratos') } },

          // Áreas do domínio: os ficheiros da própria área e a comum (a ordem importa: a comum
          // também é "outra área", por isso é permitida depois).
          {
            from: { element: { type: 'dominio-area' } },
            disallow: {
              to: {
                element: {
                  type: 'dominio-area',
                  captured: { area: '!{{ from.element.captured.area }}' },
                },
              },
            },
            message:
              'Uma área do domínio não importa outra área; o que é partilhado vai para comum/.',
          },
          {
            from: { element: { type: 'dominio-area' } },
            allow: { to: { element: { type: 'dominio-area', captured: { area: 'comum' } } } },
          },

          // Apps: a API usa todos os pacotes menos o cliente da API; a web só os do ecrã.
          {
            from: { element: { types: ['app-api', 'api-module', 'api-database'] } },
            allow: {
              to: [
                { element: { types: ['app-api', 'api-module', 'api-database'] } },
                pacote('dinheiro', 'dominio', 'ficheiros', 'contratos'),
              ],
            },
          },
          {
            from: { element: { type: 'app-web' } },
            allow: { to: pacote('contratos', 'api-client', 'dinheiro') },
          },

          // As ferramentas do repositório só usam os leitores de ficheiros (medir a leitura dos
          // extratos, #185).
          { from: { element: { type: 'scripts' } }, allow: { to: pacote('ficheiros') } },

          // Um pacote só se importa pelo src/index.ts (por dentro, importa os seus ficheiros à
          // vontade); um módulo da API, pelo seu index.ts.
          {
            from: { element: { types: { noneOf: ['package'] } } },
            disallow: { to: { element: { type: 'package', fileInternalPath: '!src/index.ts' } } },
            message: 'Um pacote só se importa pelo seu src/index.ts.',
          },
          {
            from: { element: { type: 'package' } },
            disallow: {
              to: {
                element: {
                  type: 'package',
                  fileInternalPath: '!src/index.ts',
                  captured: { nome: '!{{ from.element.captured.nome }}' },
                },
              },
            },
            message: 'Um pacote só se importa pelo seu src/index.ts.',
          },
          {
            disallow: { to: { element: { type: 'api-module' }, file: { path: '!**/index.ts' } } },
            message: 'Um módulo da API só se importa pelo seu index.ts.',
          },
          // A base de dados só se usa pelo index.ts (o pool, o caminho do administrador e o
          // preparar-base.ts ficam fora do alcance). Os ficheiros de apps/api/testes/ têm a regra
          // seguinte; o código de produção está em src/.
          {
            from: {
              element: { types: { noneOf: ['api-database'] } },
              file: { path: '!apps/api/testes/**' },
            },
            disallow: {
              to: { element: { type: 'api-database' }, file: { path: '!**/database/index.ts' } },
            },
            message: 'A base de dados só se usa pelo seu index.ts.',
          },
          // O arranque global dos testes (apps/api/testes/) precisa do caminho do administrador: as
          // migrações e o preparar-base.ts, além do index.ts. O resto (o pool, o esquema) não.
          {
            from: { file: { path: 'apps/api/testes/**' } },
            disallow: {
              to: {
                element: { type: 'api-database' },
                file: { path: '!**/database/{index,migrar,preparar-base}.ts' },
              },
            },
            message:
              'O arranque dos testes da API usa a base de dados só pelo index.ts, migrar.ts e preparar-base.ts.',
          },

          // Os nossos pacotes entram como dependência declarada (workspace:*): sem ela, o import
          // não se resolve e o ESLint vê-o como uma biblioteca externa.
          {
            disallow: {
              to: { module: { origin: 'external' } },
              dependency: { source: '@bate-certo/**' },
            },
            message: 'Um pacote nosso só se importa se estiver nas dependências do package.json.',
          },

          // O gerador de dados fictícios (ADR-005, secção 7; #63): ninguém o importa fora dos testes, e
          // os testes só pelo src/index.ts.
          {
            disallow: { to: pacote('dados-ficticios') },
            message:
              'O gerador de dados fictícios só se importa nos ficheiros de teste (*.test.ts), pelo seu src/index.ts.',
          },
          {
            from: { file: { categories: 'teste' } },
            allow: {
              to: {
                element: {
                  type: 'package',
                  captured: { nome: 'dados-ficticios' },
                  fileInternalPath: 'src/index.ts',
                },
              },
            },
          },

          // Base de dados: só a camada apps/api/src/database.
          {
            from: { element: { types: { noneOf: ['api-database'] } } },
            disallow: { dependency: { source: BASE_DE_DADOS } },
            message: 'Só o código em apps/api/src/database pode usar a base de dados.',
          },

          // O domínio é lógica pura: sem interface nem framework.
          {
            from: [pacote('dominio'), { element: { type: 'dominio-area' } }],
            disallow: { dependency: { source: INTERFACE_E_FRAMEWORK } },
            message: 'O domínio é lógica pura: não importa React nem NestJS.',
          },
        ],
      },
    ],
  },
};

/**
 * Configuração do ESLint de todo o monorepo (ADR-001, secção 6).
 * Regras com tipos (typescript-eslint), complexidade e o formato dos nomes: ficheiros e pastas em
 * kebab-case; identificadores em camelCase, PascalCase ou UPPER_CASE. A língua dos nomes (negócio em
 * português, técnica em inglês) não se verifica aqui: fica para a revisão.
 */
export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      // Código gerado (os tipos do @bate-certo/api-client, #163): confere-se pelo teste que o
      // compara com a API, não pelo lint.
      '**/*.gen.ts',
      '.superpowers/**',
      '.claude/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          // Os *.config.ts (Vite, Drizzle) das apps e dos pacotes ficam fora do `include` de cada
          // tsconfig. Os da raiz estão no tsconfig.json da raiz.
          allowDefaultProject: ['apps/*/*.config.ts', 'packages/*/*.config.ts'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  fronteiras,
  dinheiro,
  semSorteNemRelogio,
  {
    // Os ficheiros em JavaScript não pertencem a nenhum tsconfig.
    files: ['**/*.{js,mjs,cjs}'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: [CODIGO],
    plugins: { 'check-file': checkFile },
    rules: {
      complexity: ['error', 10],
      'check-file/filename-naming-convention': [
        'error',
        { [CODIGO]: 'KEBAB_CASE' },
        // `.test`, `.config`, `.d`… não contam para o formato.
        { ignoreMiddleExtensions: true },
      ],
      'check-file/folder-naming-convention': ['error', { '**/': 'KEBAB_CASE' }],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'default', format: ['camelCase'] },
        { selector: 'variable', format: ['camelCase', 'PascalCase', 'UPPER_CASE'] },
        { selector: 'function', format: ['camelCase', 'PascalCase'] },
        { selector: 'parameter', format: ['camelCase'], leadingUnderscore: 'allow' },
        { selector: 'typeLike', format: ['PascalCase'] },
        { selector: 'enumMember', format: ['PascalCase', 'UPPER_CASE'] },
        // Chaves de objetos e de tipos podem vir de fora (cabeçalhos HTTP, colunas do Excel).
        {
          selector: ['objectLiteralProperty', 'typeProperty', 'objectLiteralMethod'],
          format: null,
        },
        { selector: 'import', format: null },
      ],
    },
  },
);
