# Base de dados e separação por empresa (#49): plano de implementação

> **Para quem executa:** usar superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans, tarefa a tarefa. Os passos usam caixas (`- [ ]`).

**Objetivo:** PostgreSQL 15 com Drizzle, dois utilizadores da base de dados e a primeira tabela de negócio (`conta_bancaria`) separada por empresa com RLS, provado por testes com uma base nova em cada corrida.

**Arquitetura:** tudo em `apps/api/src/database/`. As tabelas vêm do esquema Drizzle (migração gerada); a RLS e as permissões numa migração em SQL escrita à mão. O resto da API só entra pela `criarBaseDeDados(...).comEmpresas(...)`. Os testes do `apps/api` têm um arranque global que prepara os utilizadores, cria uma base única, aplica as migrações e apaga a base no fim.

**Tecnologia:** PostgreSQL 15, `drizzle-orm` 0.45.4, `drizzle-kit` 0.31.11, `pg` 8.23.1 (+ `@types/pg` 8.23.1), Vitest 5 (`globalSetup`, `provide`/`inject`), `ikalnytskyi/action-setup-postgres` v9 (`325155bfd7807b2a21ac9c2c7bb9b9a6eacc44df`).

**Desenho:** `docs/superpowers/specs/2026-12-10-base-de-dados-rls-design.md` (aprovado pelo dono a 2026-12-10). Ler antes de começar.

## Restrições globais

- PostgreSQL **15** (o do gabinete). Sem Docker e sem base de dados simulada.
- Versões exatas: `drizzle-orm@0.45.4`, `pg@8.23.1` (dependências do `@bate-certo/api`); `drizzle-kit@0.31.11`, `@types/pg@8.23.1` (`devDependencies`). Não usar as `1.0.0-rc`.
- Utilizadores: `bate_certo_admin` (`LOGIN`, `BYPASSRLS`, dono da base e das tabelas) e `bate_certo_app` (`LOGIN`, `NOBYPASSRLS`, `NOSUPERUSER`, dono de nada).
- Regra RLS, igual em todas as tabelas de negócio, para `bate_certo_app`, em `USING` e em `WITH CHECK`: `empresa_id = ANY (NULLIF(current_setting('app.empresas', true), '')::bigint[])`.
- O contexto define-se só com `select set_config('app.empresas', $1, true)`, com parâmetro. Nunca SQL montado com texto.
- Identificadores `bigint generated always as identity`, lidos como `number` (`{ mode: 'number' }`); um `int8` fora de `Number.MAX_SAFE_INTEGER` dá `RangeError`.
- Nenhuma password, ligação real ou segredo em ficheiros versionados. Os testes **nunca mudam a password** de um utilizador que já existe.
- Sem PostgreSQL, o arranque dos testes **falha** com uma mensagem a dizer como instalar (`brew install postgresql@15 && brew services start postgresql@15`). Nunca salta testes.
- Nomes: o negócio em português sem acentos (`snake_case` na base de dados, `camelCase` no TypeScript); mensagens e comentários em pt-PT. Os testes da separação levam `R3` no nome.
- Variáveis de ambiente (só nos testes e no CI): `BATE_CERTO_PG_SUPERUTILIZADOR` (URL; por omissão `postgres://localhost:5432/postgres`, com o utilizador do sistema), `BATE_CERTO_PG_SENHA_ADMIN` e `BATE_CERTO_PG_SENHA_APP` (opcionais; só se usam quando o arranque **cria** o utilizador). O `drizzle.config.ts` lê `BATE_CERTO_PG_ADMIN` (URL do administrador) para o `drizzle-kit migrate`.
- Node 24 à frente no PATH: `export PATH="$HOME/.nvm/versions/node/v24.14.0/bin:$PATH"`. O `psql` local está em `/opt/homebrew/opt/postgresql@15/bin`.
- O `verificar:` do `.claude/projeto.md` verde no fim de cada tarefa, e pelo menos 80 % das linhas alteradas cobertas (`diff-cover`).

## Foco do review

Casos que o desenho implica e que nenhuma tarefa provava; cada um tem o seu teste na tarefa que dona do código:

1. **Duas corridas a preparar os utilizadores ao mesmo tempo** (o loop e uma sessão, no primeiro arranque): a segunda não pode falhar com "role already exists". → Tarefa 1, teste `prepararBase em paralelo não falha`.
2. **Um `trabalho` que lança um erro a meio:** a transação volta atrás e o contexto não passa para a ligação seguinte do pool. → Tarefa 3, teste `R3: um erro no trabalho desfaz a transação e não deixa contexto`.
3. **Mudar uma linha para outra empresa** (`UPDATE ... SET empresa_id = B` com o contexto de A): recusado pelo `WITH CHECK`. → Tarefa 2, teste `R3: não se muda uma conta para outra empresa`.
4. **Listas de empresas estranhas** (repetidas, negativas, zero, decimais, acima do limite seguro): recusadas antes de abrir a transação. → Tarefa 3, testes `recusa a lista ...`.
5. **IBAN com espaços ou minúsculas** chega à base de dados: recusado pela verificação da forma (normalizar é trabalho do domínio, #77). → Tarefa 2, teste `a forma do IBAN é verificada`.

---

## Estrutura dos ficheiros

| Ficheiro | Responsabilidade |
|---|---|
| `apps/api/package.json` | Dependências; scripts `gerar-migracao` (`drizzle-kit generate`) e `migrar` (`drizzle-kit migrate`). |
| `apps/api/drizzle.config.ts` | `dialect: 'postgresql'`, `schema: './src/database/esquema/index.ts'`, `out: './src/database/migracoes'`, `dbCredentials.url` de `BATE_CERTO_PG_ADMIN`. |
| `apps/api/vitest.config.ts` | Projeto do Vitest do `apps/api` com `globalSetup: ['./testes/arranque-global.ts']`. |
| `apps/api/testes/arranque-global.ts` | Arranque e fim dos testes (fora do `src/`: não conta para a cobertura). |
| `apps/api/src/database/preparar-base.ts` | `prepararBase`, `criarBase`, `apagarBase`: utilizadores e base, como superutilizador. Reaproveitado pelo #54. |
| `apps/api/src/database/esquema/*.ts` | `gabinete.ts`, `empresa.ts`, `conta-bancaria.ts`, `index.ts`. |
| `apps/api/src/database/migracoes/` | Migrações do `drizzle-kit` (a gerada e a de RLS em SQL). |
| `apps/api/src/database/migrar.ts` | `migrarBase(ligacaoAdmin)`: aplica as migrações (usado pelo arranque dos testes). |
| `apps/api/src/database/tipos-pg.ts` | Leitura do `int8` como `number` seguro. |
| `apps/api/src/database/base-de-dados.ts` | `criarBaseDeDados` e `comEmpresas`. |
| `apps/api/src/database/index.ts` | Só exporta `criarBaseDeDados`, o tipo `BaseDeDados` e os tipos das tabelas. |
| `apps/api/src/database/*.test.ts` | Testes de cada tarefa. |
| `eslint.config.mjs`, `scripts/src/fronteiras.test.ts` | A entrada única pelo `database/index.ts`. |
| `.github/workflows/ci.yml` | PostgreSQL 15 nos jobs que correm testes. |
| `.prettierignore` | A pasta `apps/api/src/database/migracoes/meta/` (JSON gerado). |
| `CLAUDE.md` | O PostgreSQL em desenvolvimento e os comandos das migrações. |

---

### Tarefa 1: Utilizadores, base de testes por corrida e arranque global

**Ficheiros:**
- Modificar: `apps/api/package.json`, `pnpm-lock.yaml`
- Criar: `apps/api/vitest.config.ts`, `apps/api/testes/arranque-global.ts`, `apps/api/src/database/preparar-base.ts`, `apps/api/src/database/migrar.ts`, `apps/api/drizzle.config.ts`
- Teste: `apps/api/src/database/preparar-base.test.ts`

**Interfaces:**
- Produz (`preparar-base.ts`):
  - `prepararBase(superutilizador: ClientConfig, senhas?: { admin?: string; app?: string }): Promise<void>`: cria os dois utilizadores se não existirem (com a password só se for dada); idempotente; uma corrida em paralelo que encontre o utilizador já criado (`42710 duplicate_object`) não falha. Nunca faz `ALTER ROLE ... PASSWORD`.
  - `criarBase(superutilizador: ClientConfig, nome: string): Promise<void>`: `CREATE DATABASE` com dono `bate_certo_admin` e `GRANT CONNECT` ao `bate_certo_app`. O nome só aceita `^[a-z][a-z0-9_]{0,62}$` (`RangeError` em contrário), porque vai num identificador.
  - `apagarBase(superutilizador: ClientConfig, nome: string): Promise<void>`: `DROP DATABASE IF EXISTS ... WITH (FORCE)`.
- Produz (`migrar.ts`): `migrarBase(admin: ClientConfig): Promise<void>`, com o `migrate` de `drizzle-orm/node-postgres/migrator` e `migrationsFolder` resolvido a partir do próprio ficheiro.
- Produz (arranque, para os testes, por `inject`): `pgApp: ClientConfig` e `pgAdmin: ClientConfig` (só dados serializáveis: host, porta, utilizador, password, base) e `pgSuperutilizador: ClientConfig`. Declarar no `ProvidedContext` do `vitest`.

- [ ] **Passo 1:** acrescentar as dependências (versões das Restrições), os scripts `gerar-migracao` e `migrar`, o `drizzle.config.ts` e o `vitest.config.ts`. Correr `pnpm install`. Se o pnpm bloquear o build de uma dependência do `drizzle-kit` (por exemplo o `esbuild`), acrescentá-la ao `allowBuilds` do `pnpm-workspace.yaml` com um comentário. Se o `pnpm audit --audit-level high` acusar alguma coisa, parar e dizer ao dono.
- [ ] **Passo 2:** escrever os testes em `preparar-base.test.ts` (com `inject('pgSuperutilizador')`):
  - `prepararBase é idempotente`: chamar duas vezes seguidas não lança;
  - `prepararBase em paralelo não falha`: `Promise.all` de duas chamadas não lança;
  - `o utilizador da aplicação não ignora a RLS`: `select rolbypassrls, rolsuper from pg_roles where rolname = 'bate_certo_app'` → `false, false`;
  - `o administrador ignora a RLS`: `rolbypassrls` → `true`;
  - `criarBase recusa um nome perigoso`: `criarBase(su, 'x; drop')` → `RangeError`;
  - `criarBase e apagarBase`: cria `bate_certo_teste_<aleatório>`, o dono (`pg_database.datdba`) é o `bate_certo_admin`, e depois de apagar já não existe.
- [ ] **Passo 3:** correr `pnpm test --project @bate-certo/api` e ver falhar (os módulos não existem).
- [ ] **Passo 4:** implementar `preparar-base.ts`, `migrar.ts` (a pasta `migracoes/` ainda vazia, com o `meta/_journal.json` inicial que o `drizzle-kit generate` criaria; se o `migrate` não aceitar a pasta vazia, a migração vazia entra na Tarefa 2 e o arranque só chama `migrarBase` quando houver migrações) e `testes/arranque-global.ts`:
  - `setup(project)`: lê as variáveis de ambiente; se não conseguir ligar como superutilizador, lança `Error` com a mensagem de instalação; chama `prepararBase`, `criarBase` com `bate_certo_teste_<8 caracteres aleatórios>`, `migrarBase` e faz `project.provide` das três ligações;
  - `teardown`: `apagarBase`.
- [ ] **Passo 5:** correr de novo e ver passar; correr o `verificar:` do `.claude/projeto.md`.
- [ ] **Passo 6:** confirmar à mão a mensagem sem PostgreSQL: `brew services stop postgresql@15`, `pnpm test --project @bate-certo/api` falha com a mensagem, `brew services start postgresql@15`.
- [ ] **Passo 7:** commit `feat(api): utilizadores da base de dados e base de testes por corrida (#49)`.

### Tarefa 2: Tabelas, RLS e permissões

**Ficheiros:**
- Criar: `apps/api/src/database/esquema/{gabinete,empresa,conta-bancaria,index}.ts`, as migrações em `apps/api/src/database/migracoes/`
- Modificar: `.prettierignore`
- Teste: `apps/api/src/database/rls.test.ts`

**Interfaces:**
- Consome: `pgApp`, `pgAdmin` (Tarefa 1).
- Produz (`esquema/index.ts`): as tabelas `gabinete`, `empresa`, `contaBancaria` do Drizzle, e os tipos `ContaBancaria` (`$inferSelect`) e `NovaContaBancaria` (`$inferInsert`).

Colunas e regras (do desenho, 4.3):
- `gabinete`: `id` (identity, chave primária), `nome text not null`.
- `empresa`: `id` (identity, chave primária), `gabinete_id` (FK → `gabinete.id`, not null), `nome text not null`, `nif text not null` com `check (nif ~ '^[0-9]{9}$')`; único `(gabinete_id, nif)`.
- `conta_bancaria`: `empresa_id` (FK → `empresa.id`, not null), `id` (identity, chave primária), `iban text not null` com `check (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$')`, `conta_contabilistica text` (opcional) com `check (conta_contabilistica ~ '^12[0-9]*$')`; únicos `(empresa_id, id)`, `(empresa_id, iban)` e `(empresa_id, conta_contabilistica)`.

- [ ] **Passo 1:** escrever o esquema e gerar a migração das tabelas (`pnpm --filter @bate-certo/api gerar-migracao`). Gerar a segunda migração vazia com `drizzle-kit generate --custom --name=rls-e-permissoes` e escrever nela: `ENABLE ROW LEVEL SECURITY` na `conta_bancaria`; a política `por_empresa` (`FOR ALL TO bate_certo_app`, `USING` e `WITH CHECK` com a regra das Restrições); `GRANT SELECT, INSERT, UPDATE, DELETE ON conta_bancaria TO bate_certo_app`; `GRANT SELECT ON gabinete, empresa TO bate_certo_app`. Acrescentar `apps/api/src/database/migracoes/meta/` ao `.prettierignore`.
- [ ] **Passo 2:** escrever os testes em `rls.test.ts`. A preparação (como `pgAdmin`) cria um gabinete, as empresas A e B e uma conta em cada. Os testes ligam como `pgApp` com o `pg` direto e definem o contexto à mão (`begin; select set_config('app.empresas', '{<A>}', true)`), para provar a barreira da base de dados sem a função da Tarefa 3:
  - `R3: com o contexto de A, só se veem as contas de A`;
  - `R3: com o contexto de A, não se altera nem se apaga uma conta de B` (`rowCount` 0, e a conta de B fica igual, confirmada como admin);
  - `R3: com o contexto de A, uma conta nova da empresa B é recusada` (erro `42501`, `new row violates row-level security policy`);
  - `R3: não se muda uma conta para outra empresa` (`update ... set empresa_id = B where id = <conta de A>` com o contexto de A → erro `42501`);
  - `R3: sem contexto, numa ligação nova, zero contas`;
  - `R3: sem contexto, numa ligação reaproveitada depois de outra transação com contexto, zero contas`;
  - `R3: nenhuma tabela do esquema public está sem RLS, salvo as exceções` (catálogo: `pg_class` com `relkind = 'r'` em `public`; cada uma, fora de `['empresa', 'gabinete']`, tem `relrowsecurity = true` e pelo menos uma linha em `pg_policies`; a mensagem do erro diz o nome da tabela);
  - `R3: a chave composta recusa ligar uma conta de A a uma linha de B` (como admin, dentro de `begin ... rollback`: `create table filha_teste (empresa_id bigint not null, conta_id bigint not null, foreign key (empresa_id, conta_id) references conta_bancaria (empresa_id, id))`; inserir `(B, <conta de A>)` → erro `23503`);
  - `a forma do IBAN é verificada` (com espaços, com minúsculas e curto → erro `23514`; um IBAN do gerador de dados fictícios passa);
  - `a subconta da 12 é opcional e única na empresa` (duas contas sem subconta passam; duas com a mesma subconta na mesma empresa → `23505`; a mesma subconta em empresas diferentes passa).
  
  Os IBANs e os NIFs vêm de `criarGerador(SEMENTE_DOS_TESTES).gabinetes()` (`@bate-certo/dados-ficticios`, a acrescentar às `devDependencies` do `@bate-certo/api`). Nunca escrever um IBAN ou um NIF à mão.
- [ ] **Passo 3:** correr e ver falhar pelas razões certas (antes da migração de RLS, os testes de separação falham; depois, só passam se a regra estiver certa). Correr com a migração de RLS comentada uma vez, para ver o teste do catálogo falhar a dizer `conta_bancaria`.
- [ ] **Passo 4:** correr e ver passar; correr o `verificar:`.
- [ ] **Passo 5:** commit `feat(api): tabelas do gabinete, da empresa e das contas bancárias com RLS (#49)`.

### Tarefa 3: A entrada única com contexto e o `bigint` como `number`

**Ficheiros:**
- Criar: `apps/api/src/database/tipos-pg.ts`, `apps/api/src/database/base-de-dados.ts`
- Modificar: `apps/api/src/database/index.ts`
- Teste: `apps/api/src/database/base-de-dados.test.ts`

**Interfaces:**
- Consome: o esquema (Tarefa 2), `pgApp` e `pgAdmin`.
- Produz (`tipos-pg.ts`): `TIPOS_PG` (o objeto `types` para a `Pool`), com o `int8` (OID 20) lido por `lerInt8(texto: string): number`, que lança `RangeError` fora de `Number.MIN_SAFE_INTEGER`..`Number.MAX_SAFE_INTEGER`. Por `Pool`, não com o `types.setTypeParser` global.
- Produz (`base-de-dados.ts`, exportado pelo `index.ts`):
  - `type Transacao` (a transação do Drizzle com o esquema);
  - `interface BaseDeDados { comEmpresas<T>(empresas: readonly number[], trabalho: (tx: Transacao) => Promise<T>): Promise<T>; fechar(): Promise<void> }`;
  - `criarBaseDeDados(ligacao: PoolConfig): BaseDeDados`: uma `Pool` com `types: TIPOS_PG` e o `drizzle` com o esquema.
- `comEmpresas`: recusa (`RangeError`, antes de pedir uma ligação) uma lista vazia, com repetidos, ou com um valor que não seja um inteiro seguro positivo. Abre `db.transaction`, corre `select set_config('app.empresas', $1, true)` com o texto `{1,2}` como parâmetro (`sql\`select set_config('app.empresas', ${texto}, true)\``) e depois o `trabalho`.

- [ ] **Passo 1:** escrever os testes em `base-de-dados.test.ts` (preparação como na Tarefa 2):
  - `R3: comEmpresas([A]) só vê as contas de A`;
  - `R3: comEmpresas([A, B]) vê as duas`;
  - `R3: o contexto não passa para a transação seguinte` (`criarBaseDeDados` com `max: 1`, para a segunda transação usar a mesma ligação: depois de `comEmpresas([A])`, um `comEmpresas([B])` só vê B. A ligação reaproveitada sem contexto já está provada na Tarefa 2);
  - `R3: um erro no trabalho desfaz a transação e não deixa contexto` (`max: 1`; um `trabalho` que insere uma conta e lança; a conta não existe, confirmada como admin; o `comEmpresas([B])` seguinte só vê B);
  - `recusa a lista vazia`, `recusa a lista com repetidos`, `recusa 0, -1, 1.5 e Number.MAX_SAFE_INTEGER + 1` (`RangeError`);
  - `os identificadores chegam como number` (`typeof conta.id === 'number'`);
  - `lerInt8 recusa um valor fora do limite seguro` (`lerInt8('9007199254740993')` → `RangeError`; `lerInt8('5')` → `5`).
- [ ] **Passo 2:** correr e ver falhar.
- [ ] **Passo 3:** implementar `tipos-pg.ts`, `base-de-dados.ts` e o `index.ts` (só `criarBaseDeDados`, `BaseDeDados`, `Transacao` e os tipos das tabelas).
- [ ] **Passo 4:** correr e ver passar; correr o `verificar:` e o `diff-cover`.
- [ ] **Passo 5:** commit `feat(api): entrada única na base de dados com o contexto de empresas (#49)`.

### Tarefa 4: Só se entra na base de dados pelo `index.ts`

**Ficheiros:**
- Modificar: `eslint.config.mjs`, `scripts/src/fronteiras.test.ts`

**Interfaces:**
- Consome: `apps/api/src/database/index.ts` (Tarefa 3).
- Produz: a mensagem `'A base de dados só se usa pelo seu index.ts.'`.

- [ ] **Passo 1:** escrever os testes em `fronteiras.test.ts`, num `describe('base de dados da API (#49)')`:
  - `o resto da API só importa o index.ts da base de dados`: `apps/api/src/exemplo.ts` com `export * from './database/base-de-dados.ts';` → contém a mensagem;
  - `o resto da API importa o index.ts da base de dados`: `export * from './database/index.ts';` → `[]`;
  - `a base de dados importa os seus ficheiros`: `apps/api/src/database/exemplo.ts` com `export * from './base-de-dados.ts';` → `[]`.
- [ ] **Passo 2:** correr `pnpm test --project @bate-certo/scripts -- fronteiras` e ver falhar o primeiro.
- [ ] **Passo 3:** no `eslint.config.mjs`, uma política `disallow` para `to: { element: { type: 'api-database' }, file: { path: '!**/database/index.ts' } }`, a partir de elementos que não sejam o `api-database`, com a mensagem acima (no mesmo estilo da regra dos módulos da API).
- [ ] **Passo 4:** correr e ver passar; `pnpm lint`.
- [ ] **Passo 5:** commit `feat(lint): a base de dados da API só se usa pelo index.ts (#49)`.

### Tarefa 5: PostgreSQL no CI e documentação

**Ficheiros:**
- Modificar: `.github/workflows/ci.yml`, `CLAUDE.md`

- [ ] **Passo 1:** nos jobs `verificar` (Linux e Windows) e `cobertura`, antes do `pnpm test` / `pnpm test:cobertura`:
  - um passo que gera duas passwords ao acaso para `$GITHUB_ENV` (`BATE_CERTO_PG_SENHA_ADMIN`, `BATE_CERTO_PG_SENHA_APP`), com `shell: bash` (corre também em Windows);
  - `uses: ikalnytskyi/action-setup-postgres@325155bfd7807b2a21ac9c2c7bb9b9a6eacc44df # v9` com `id: postgres` e `postgres-version: '15'`;
  - `BATE_CERTO_PG_SUPERUTILIZADOR: ${{ steps.postgres.outputs.connection-uri }}` no `env` do passo dos testes.
  
  Os nomes dos jobs não mudam.
- [ ] **Passo 2:** no `CLAUDE.md`, na tabela dos comandos, acrescentar: o PostgreSQL 15 em desenvolvimento (`brew install postgresql@15 && brew services start postgresql@15`; os testes do `apps/api` precisam dele e criam uma base própria em cada corrida) e os scripts `pnpm --filter @bate-certo/api gerar-migracao` e `... migrar` (com `BATE_CERTO_PG_ADMIN`).
- [ ] **Passo 3:** push do branch e confirmar o CI verde em Linux e Windows (`gh pr checks` depois de abrir o PR, ou `gh run watch`). Se o Windows falhar na ligação, ver a saída da action e corrigir antes de continuar.
- [ ] **Passo 4:** commit `ci: PostgreSQL 15 nos testes, em Linux e Windows (#49)`.

### Depois das tarefas

- [ ] `/simplify`, `/code-review` e a CLI do CodeRabbit sobre o diff do branch; corrigir o que for válido, com teste.
- [ ] PR com `Closes #49`, a descrição do `CLAUDE.md`, e a fila do CodeRabbit.
