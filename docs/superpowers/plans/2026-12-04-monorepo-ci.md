# Estrutura do monorepo e CI (#47) — Plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: usar superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para executar este plano tarefa a tarefa. Os passos usam checkboxes (`- [ ]`).

**Objetivo:** o esqueleto do monorepo (pacotes vazios, lint com fronteiras, typecheck, testes) e o CI em Linux e Windows, com o check de NIF/IBAN reais e o `pnpm audit`.

**Arquitetura:** workspaces do pnpm sem Turborepo. A configuração partilhada (TypeScript, ESLint, Prettier) fica **na raiz**, e não num pacote `config` como no CoopHousing. As ferramentas do repositório (o check de dados reais e os testes das regras de lint) ficam num pacote de workspace em `scripts/`. Os pacotes do ADR-001 nascem vazios: o NestJS, o React e o Drizzle entram nos tickets que os usam.

**Ferramentas:** Node 24 LTS, pnpm 12, TypeScript ~6.0.3 (o typescript-eslint ainda não suporta o 7), ESLint 10 + typescript-eslint 8 + eslint-plugin-boundaries 7 + eslint-plugin-check-file, Prettier 3, Vitest 5, Lefthook 2, GitHub Actions.

**Desenho:** aprovado na conversa com o dono a 2026-12-04. As decisões vêm do ADR-001 (secções 1, 6 e 8), do ADR-004 (secção 7) e do ticket #47. A cobertura das linhas alteradas ficou para o #55.

## Restrições globais

- `engines.node`: `">=24 <25"`; `.nvmrc`: `24`.
- Nomes dos pacotes: `@bate-certo/api`, `@bate-certo/web`, `@bate-certo/dinheiro`, `@bate-certo/dominio`, `@bate-certo/ficheiros`, `@bate-certo/contratos`, `@bate-certo/api-client`, `@bate-certo/scripts`. Todos `private`, `"type": "module"`, versão `0.0.0`.
- Cada pacote tem os scripts `typecheck` (`tsc --noEmit`) e `test` (`vitest run --passWithNoTests`).
- Nomes no código: o negócio em português sem acentos, a técnica em inglês (ADR-001, secção 8). Ficheiros e pastas em kebab-case.
- Mensagens ao utilizador, nomes dos testes e comentários em português de Portugal.
- Nunca dados reais. Os NIFs e IBANs dos testes são **inválidos** (dígito de controlo errado) ou estão na lista de fictícios. Os válidos geram-se no próprio teste a partir de um prefixo, para não ficarem escritos no repositório.
- As actions do GitHub ficam fixadas por SHA, com a versão num comentário (os mesmos SHAs do CoopHousing).
- Commits em Conventional Commits, terminados com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, sem a linha `Claude-Session`.

## Foco da revisão

1. **Checkout em Windows com CRLF:** o Prettier e o ESLint falhariam só no job de Windows. Resolve-se com um `.gitattributes` (`* text=auto eol=lf`) e prova-se com o próprio CI (Task 4).
2. **Um NIF dentro de um número maior** (uma referência de 10 ou mais dígitos, um IBAN): não se assinala o pedaço; o IBAN assinala-se como IBAN. Fica no teste da Task 3.
3. **IBAN com espaços ou em minúsculas** (`pt50 0002 …`): assinala-se. A lista de fictícios aceita-o com ou sem espaços. Teste na Task 3.
4. **Ficheiros binários ou que não são UTF-8** (imagens, PDFs de teste no futuro): saltam-se sem rebentar. Teste na Task 3.
5. **Um import relativo** (`../../../apps/api/src/database`) e não só pelo nome do pacote: as fronteiras apanham-no também. Teste na Task 2.

---

### Task 1: Raiz e pacotes vazios

**Ficheiros:**
- Criar: `package.json`, `pnpm-workspace.yaml`, `.nvmrc`, `.editorconfig`, `.gitattributes`, `.gitignore`, `tsconfig.base.json`, `prettier.config.mjs`, `.prettierignore`, `eslint.config.mjs`
- Criar, em cada um de `apps/api`, `apps/web`, `packages/dinheiro`, `packages/dominio`, `packages/ficheiros`, `packages/contratos`, `packages/api-client` e `scripts`: `package.json`, `tsconfig.json`, `src/index.ts` (`export {};`)
- Criar: `packages/dominio/src/{comum,bancaria,contas-correntes,efatura}/index.ts` (`export {};`)

**Interfaces:**
- Produz:
  - os comandos da raiz `pnpm lint` (`eslint .`), `pnpm format:check` (`prettier --check .`), `pnpm format` (`prettier --write .`), `pnpm typecheck` (`pnpm -r typecheck`) e `pnpm test` (`pnpm -r test`);
  - `tsconfig.base.json`: `strict`, `target ES2023`, `module/moduleResolution NodeNext`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `skipLibCheck`, `forceConsistentCasingInFileNames`. Cada `tsconfig.json` estende-o, com `noEmit` e `include: ["src"]`;
  - `exports` de cada pacote: `{ ".": "./src/index.ts" }`.

- [ ] **Passo 1:** escrever os ficheiros da raiz.
  - O `eslint.config.mjs` tem por agora o `recommendedTypeChecked` do typescript-eslint, com `projectService`, a complexidade máxima de 10, os nomes em kebab-case (check-file) e o `naming-convention` do CoopHousing.
  - Os `.mjs` correm sem regras com tipos.
  - Ignora `**/dist/**`, `**/coverage/**`, `.superpowers/**` e `.claude/**`.
  - O `.prettierignore` deixa de fora `pnpm-lock.yaml` e `docs/adr/` (os ADRs aceites não se reescrevem). As restantes pastas de `docs/` decidem-se pelo resultado do passo 4.
- [ ] **Passo 2:** escrever os oito pacotes vazios.
  - Cada um tem como devDependencies o `typescript` e o `vitest`.
  - A raiz tem `eslint`, `typescript-eslint`, `@eslint/js`, `eslint-plugin-boundaries`, `eslint-plugin-check-file`, `eslint-import-resolver-typescript`, `prettier`, `lefthook`, `@types/node@24` e o script `prepare: lefthook install`.
- [ ] **Passo 3:** correr `nvm use 24 && pnpm install`. Esperado: termina sem erros, e o `pnpm-workspace.yaml` aprova os scripts de build de que algum pacote precise (`allowBuilds`).
- [ ] **Passo 4:** correr `pnpm format:check`.
  - Se só a documentação existente for reformatada, junta-se `docs/` e `.github/ISSUE_TEMPLATE/` ao `.prettierignore`, em vez de reescrever os documentos.
  - O código novo formata-se com `pnpm format`.
- [ ] **Passo 5:** correr `pnpm lint && pnpm typecheck && pnpm test`. Esperado: os três terminam com código 0.
- [ ] **Passo 6:** commit `chore: estrutura do monorepo com pacotes vazios`.

### Task 2: Fronteiras entre pacotes e áreas (eslint-plugin-boundaries)

**Ficheiros:**
- Modificar: `eslint.config.mjs`
- Teste: `scripts/src/fronteiras.test.ts`

**Interfaces:**
- Consome: o `eslint.config.mjs` da Task 1.
- Produz: os elementos e as regras abaixo, que os tickets seguintes respeitam.

| Elemento | Padrão |
|---|---|
| `dominio-area` | `packages/dominio/src/*` (captura `area`) |
| `api-database` | `apps/api/src/database` |
| `api-module` | `apps/api/src/modules/*` |
| `app-api` | `apps/api` |
| `app-web` | `apps/web` |
| `package` | `packages/*` (captura `nome`) |
| `scripts` | `scripts` |

Regras (por omissão, tudo proibido):
- **Base de dados:** só o `api-database` importa `pg`, `drizzle-orm`, `drizzle-orm/*` e `pg-boss`. Mensagem: "Só o código em apps/api/src/database pode usar a base de dados."
- **Domínio:**
  - o `dominio` (e as suas áreas) só importa o `dinheiro` e bibliotecas externas que não sejam de base de dados, de interface ou de framework (`react*`, `@nestjs/*`);
  - uma área importa a sua própria pasta e a `comum`, e nunca o interior de outra área. Mensagem: "Uma área do domínio não importa outra área; o que é partilhado vai para comum/."
- **Pacotes:**
  - `dinheiro` não importa nenhum pacote nosso;
  - `ficheiros` importa `dominio` e `dinheiro`;
  - `contratos` importa `dinheiro`;
  - `api-client` importa `contratos`.
- **Apps:**
  - a `api` importa todos os pacotes menos o `api-client`;
  - a `web` importa `contratos`, `api-client` e `dinheiro`;
  - as apps nunca se importam uma à outra.
- **Pontos de entrada:**
  - um pacote só se importa pelo seu `src/index.ts`;
  - um módulo da API só se importa pelo seu `index.ts`.

- [ ] **Passo 1:** escrever o teste que falha.
  - O teste usa a classe `ESLint` com `cwd` na raiz, `lintText(codigo, { filePath })` e as regras com tipos desligadas (`tseslint.configs.disableTypeChecked`), porque os ficheiros são virtuais.
  - Casos:
    - `"o dominio não pode importar o pg"`: `packages/dominio/src/bancaria/x.ts` com `import pg from 'pg'` → 1 erro `boundaries/*`;
    - `"o dominio não pode importar a base de dados da API por caminho relativo"`: `import '../../../../apps/api/src/database/index.ts'` → erro;
    - `"uma área do domínio não importa outra"`: de `bancaria/x.ts`, `import '../efatura/index.ts'` → erro;
    - `"uma área pode importar comum"`: `import '../comum/index.ts'` → 0 erros;
    - `"a base de dados da API pode importar o pg"`: `apps/api/src/database/x.ts` com `import pg from 'pg'` → 0 erros;
    - `"a web não importa a api"`: `apps/web/src/x.ts` com `import '../../api/src/index.ts'` → erro;
    - `"o dinheiro não importa o dominio"`: `packages/dinheiro/src/x.ts` com `import '@bate-certo/dominio'` → erro.
  - Os nomes não levam identificador `R…`, porque não são regras de negócio.
- [ ] **Passo 2:** `pnpm --filter @bate-certo/scripts test`. Esperado: FALHAM os casos de erro (ainda não há regras).
- [ ] **Passo 3:** escrever as regras no `eslint.config.mjs`. A sintaxe de política do boundaries 7 é a do `packages/config/eslint/base.mjs` do CoopHousing, com `boundaries/root-path` na raiz.
- [ ] **Passo 4:** `pnpm --filter @bate-certo/scripts test && pnpm lint`. Esperado: tudo passa.
- [ ] **Passo 5:** commit `chore: fronteiras entre pacotes e áreas do domínio no ESLint`.

### Task 3: Check de NIFs e IBANs reais

**Ficheiros:**
- Criar: `scripts/src/dados-reais.ts`, `scripts/src/dados-reais-cli.ts`, `scripts/dados-ficticios.txt`
- Teste: `scripts/src/dados-reais.test.ts`
- Modificar: `package.json` (raiz), com o script `verificar:dados-reais` (`node scripts/src/dados-reais-cli.ts`, que o Node 24 corre sem compilar)

**Interfaces:**
- Produz:
  - `nifValido(nif: string): boolean`;
  - `ibanValido(iban: string): boolean`;
  - `lerFicticios(texto: string): Set<string>`: ignora as linhas vazias e o que vem depois de `#`, e tira os espaços dos IBANs;
  - `procurarDadosReais(texto: string, ficticios: ReadonlySet<string>): Achado[]`, com `type Achado = { tipo: 'NIF' | 'IBAN'; tapado: string; linha: number }`.
- Regras copiadas do hook do dono (`verificar-dados-reais.py`), com uma mudança:
  - NIF: `(?<![\w])(45\d{7}|[12356789]\d{8})(?![\w])`. Ao contrário do hook, inclui os começados por **7** (heranças, fundos e outras entidades);
  - controlo do NIF: a soma de `d[i] × (9 − i)` para i de 0 a 7, `resto = soma % 11` e controlo `0` se `resto < 2`, senão `11 − resto`;
  - IBAN: `(?<![\w])PT50(?:\s?\d){21}(?![\w])`, sem distinguir maiúsculas e minúsculas, com o controlo mod 97 (ISO 13616);
  - tapado: `NIF 123******` e `IBAN PT50 **** 12`, como no hook.
- CLI:
  - percorre `git ls-files -z`, salta os ficheiros com o byte `\0` (binários) e o próprio `scripts/dados-ficticios.txt`;
  - escreve `ficheiro:linha tapado` para cada achado;
  - sai com código 1 se houver algum, e no fim diz como juntar um número fictício à lista.

- [ ] **Passo 1:** escrever os testes que falham. Os NIFs válidos geram-se no teste com um auxiliar `comControlo(oitoDigitos)` que segue a fórmula acima.
  - `nifValido`: verdadeiro para `comControlo('12345678')`, falso com o último dígito trocado.
  - `ibanValido`: verdadeiro para um IBAN construído no teste (os dígitos de controlo calculados por mod 97), falso com um dígito trocado.
  - `procurarDadosReais`:
    - encontra um NIF válido na linha 3 de um texto;
    - não assinala um NIF inválido;
    - não assinala os 9 dígitos dentro de `1234567890123`;
    - não assinala um NIF válido que esteja nos fictícios;
    - encontra um IBAN com espaços e em minúsculas;
    - não assinala um IBAN fictício escrito com espaços quando a lista o tem sem espaços;
    - o `tapado` nunca contém os 9 dígitos.
  - `lerFicticios`: ignora os comentários e as linhas vazias, e normaliza os IBANs.
- [ ] **Passo 2:** `pnpm --filter @bate-certo/scripts test`. Esperado: FALHA (as funções não existem).
- [ ] **Passo 3:** implementar o `dados-reais.ts`, o CLI e o `dados-ficticios.txt`.
  - O `dados-ficticios.txt` tem só o cabeçalho de comentário do `nif-permitidos.txt` do hook.
  - No CLI, a leitura de ficheiros e o `git` ficam fora das funções puras.
- [ ] **Passo 4:** `pnpm --filter @bate-certo/scripts test && pnpm verificar:dados-reais`. Esperado: os testes passam, e o check sai com 0 no repositório atual.
- [ ] **Passo 5:** commit `chore: check de NIFs e IBANs reais nos ficheiros versionados`.

### Task 4: CI e Lefthook

**Ficheiros:**
- Criar: `.github/workflows/ci.yml`, `.github/actions/setup/action.yml`
- Modificar: `lefthook.yml`

**Interfaces:**
- Consome: os comandos das Tasks 1 a 3.
- Produz: os jobs com nomes estáveis, para o ruleset: `Verificar (ubuntu-latest)`, `Verificar (windows-latest)`, `Dados reais` e `Dependências`.

- [ ] **Passo 1:** `action.yml` igual ao do CoopHousing: `pnpm/action-setup`, `actions/setup-node` com `node-version-file: .nvmrc` e `cache: pnpm`, e `pnpm install --frozen-lockfile`.
- [ ] **Passo 2:** `ci.yml`.
  - Corre em `pull_request` para o `main`, com `permissions: contents: read`, `concurrency` por ref e `timeout-minutes: 15`.
  - Job `verificar`, com matriz `os: [ubuntu-latest, windows-latest]` e `name: Verificar (${{ matrix.os }})`: `pnpm lint`, `pnpm format:check`, `pnpm typecheck` e `pnpm test`.
  - Job `dados-reais` (`name: Dados reais`, em Linux): `pnpm verificar:dados-reais`.
  - Job `dependencias` (`name: Dependências`, em Linux): `pnpm audit --audit-level high`.
  - Nenhum filtro por caminhos (ADR-005: um check obrigatório corre sempre).
- [ ] **Passo 3:** no `lefthook.yml`, `piped: true`, com o Prettier (prioridade 2) e o ESLint (prioridade 3) sobre os ficheiros em stage com `stage_fixed`, como no CoopHousing.
  - O gitleaks fica na prioridade 1, sem mudanças.
  - Atualizar o comentário do topo ("Prettier e lint entram quando…").
- [ ] **Passo 4:** `pnpm exec lefthook run pre-commit` com um ficheiro em stage. Esperado: corre os três comandos sem erros.
- [ ] **Passo 5:** commit `ci: lint, tipos e testes em Linux e Windows, dados reais e audit`, e `git push -u`. Abrir o PR em rascunho para o CI correr. Esperado: os quatro jobs verdes. Se o Windows falhar, corrigir antes de seguir.

### Task 5: Documentação

**Ficheiros:**
- Modificar: `CLAUDE.md` (secção Convenções)

- [ ] **Passo 1:** trocar a linha "Comandos de build, teste e lint: ainda não existem…" por:
  - os comandos `pnpm install`, `pnpm lint`, `pnpm format`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm --filter <pacote> test` e `pnpm verificar:dados-reais`;
  - o `nvm use` (Node 24);
  - onde fica a lista de fictícios.
- [ ] **Passo 2:** propor ao dono, sem editar, para o `.claude/projeto.md`:
  - `fase: M1 Fundação`;
  - `verificar: pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm verificar:dados-reais`;
  - `loop: nenhum até o #55 (cobertura) estar feito`.
- [ ] **Passo 3:** commit `docs: comandos do monorepo no CLAUDE.md`. Pôr o PR como pronto para revisão, com `Closes #47`, e o ticket em "Em revisão".
- [ ] **Passo 4:** dizer ao dono que, depois do merge, deve pôr os quatro checks como obrigatórios no ruleset do `main`.
