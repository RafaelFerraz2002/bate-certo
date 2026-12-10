# Base de dados e separação por empresa (#49)

- **Data:** 2026-12-10
- **Estado:** Aprovado pelo dono (2026-12-10)
- **Ticket:** #49 (épico #16, M1 Fundação). Requisitos: GL-01, GL-09.
- **Decisões de que parte:** ADR-001 (PostgreSQL 15, Drizzle, `bigint` como `number`), ADR-003 (separação por empresa com duas barreiras), ADR-004 (o utilizador da aplicação e o registo), ADR-005 (base de dados real nos testes, sem Docker).

## 1. Para que serve

Pôr a base de dados de pé e a separação por empresa a funcionar **antes da primeira tabela de negócio**. Uma fuga de dados entre empresas é o erro mais grave possível (R3: sigilo profissional da OCC e RGPD), e corrigir a separação depois de haver dados é das mudanças mais caras. Este ticket deixa o padrão provado e vigiado por testes, para que cada tabela nova da M2 em diante já nasça separada.

## 2. Objetivos, não objetivos e anti-objetivos

**Objetivos**
- PostgreSQL 15 com Drizzle e migrações versionadas no repositório.
- Os dois utilizadores da base de dados do ADR-003, secção 5: o da **aplicação**, sujeito à RLS, e o de **administração**, dono das tabelas e com `BYPASSRLS`.
- As tabelas `gabinete`, `empresa` e uma tabela de negócio real, `conta_bancaria`, com RLS por empresa.
- **Uma só função** para trabalhar na base de dados como aplicação, que abre a transação já com a lista de empresas permitidas.
- Os testes do ADR-003, secção 6, e o PostgreSQL 15 nativo no CI, em Linux e em Windows.

**Não objetivos** (tickets próprios)
- Utilizadores, acessos, papéis, login e o registo de ações (#51, #52).
- O NestJS, os endpoints e a primeira barreira no pedido HTTP (403 antes da base de dados): entra com o #51.
- As tabelas dos extratos, dos lançamentos e do emparelhamento (M2).
- A instalação no servidor do gabinete, as passwords reais e as cópias de segurança (#54).

**Anti-objetivos** (seria um fracasso mesmo que funcionasse)
- Uma forma de a aplicação ler ou escrever uma tabela de negócio **sem** passar pela função com o contexto de empresas.
- Um teste que "passa" sem a base de dados ter sido testada (por exemplo, por saltar quando o PostgreSQL não está lá).
- Passwords, ligações reais ou qualquer segredo em ficheiros versionados.
- Docker, ou uma base de dados simulada nos testes (ADR-001, ADR-005).

## 3. Abordagens consideradas

**Tabela de negócio de exemplo** (escolhida pelo dono: A)
- **A. Uma tabela real, `conta_bancaria`** ✅: vai ser precisa na M2 (R15, #95) e prova o padrão numa tabela verdadeira. A chave estrangeira composta testa-se com uma tabela filha criada só dentro do teste.
- B. Uma tabela de exemplo, a apagar depois: não antecipa nada da M2, mas deixa trabalho para deitar fora, e o teste do catálogo vigiaria uma tabela que não existe no produto.

**Base de dados dos testes** (escolhida pelo dono: A)
- **A. Uma base nova por corrida de testes** ✅: o Vitest cria uma base com nome único, aplica as migrações e apaga-a no fim. O loop e as sessões do dono correm testes ao mesmo tempo no mesmo computador, e assim nunca se pisam. Cada corrida também prova que as migrações funcionam de raiz.
- B. Uma base fixa, limpa entre testes: um pouco mais rápida, mas duas corridas em simultâneo apagam os dados uma da outra (falhas intermitentes).

## 4. Desenho

### 4.1 Onde fica

Tudo em `apps/api/src/database/` (o elemento `api-database` do `eslint.config.mjs`, o único que pode importar o `pg` e o `drizzle-orm`). O resto da API só importa o `apps/api/src/database/index.ts`, que exporta a função com contexto (4.5) e os tipos das tabelas, e **não** exporta a ligação, o `pool`, nem nada do utilizador de administração.

**Ler o `gabinete` e a `empresa` sem contexto de empresas fica para o #51** *(decisão de quem desenhou, depois da revisão)*. O login e os acessos precisam de ler as empresas antes de haver contexto (um administrador vê todas, por isso tem de as listar primeiro). Mas a forma certa dessa segunda entrada depende das tabelas de utilizadores e acessos, que nascem no #51. Aqui só se dá ao `bate_certo_app` a permissão de `SELECT` nessas duas tabelas, e nenhuma função a usa ainda. Quando o #51 acrescentar a entrada, ela só pode tocar nas tabelas do gabinete; as de negócio continuam a devolver zero linhas sem contexto, pela RLS. Se o lint ainda não impuser a entrada pelo `index.ts` para o `api-database`, acrescenta-se a regra e o seu teste em `scripts/src/fronteiras.test.ts`.

### 4.2 Os dois utilizadores da base de dados

| Utilizador | Atributos | Para quê |
|---|---|---|
| `bate_certo_admin` | `LOGIN`, `BYPASSRLS`, dono da base e das tabelas | Migrações, manutenção e, mais tarde, o `pg_dump` (#54). A aplicação nunca o usa. |
| `bate_certo_app` | `LOGIN`, sem `BYPASSRLS`, não é dono de nada | O serviço do Bate Certo. Só tem as permissões que as migrações lhe dão. |

- Os utilizadores existem ao nível do servidor PostgreSQL, não da base. Cria-os um **script de preparação** idempotente (cria-os se não existirem e cria a base com o dono certo), corrido como superutilizador. Os testes e o CI usam-no agora; o instalador (#54) reaproveita-o.
- **As passwords nunca estão no repositório.** Os dois utilizadores são do servidor inteiro, partilhados por todas as corridas de testes, por isso o arranque **nunca muda as passwords** a meio (uma corrida mudava-as à outra que estivesse a correr). *(Decisão de quem desenhou, depois da revisão.)*
  - **Em desenvolvimento:** o PostgreSQL do Homebrew aceita as ligações locais sem password (confiança local). O arranque cria os utilizadores sem password, se ainda não existirem.
  - **No CI:** cada job corre uma só vez; as passwords vêm de variáveis de ambiente geradas no próprio job e definem-se quando o arranque cria os utilizadores.
  - **Em produção:** vêm do instalador (#54).
- As migrações dão ao `bate_certo_app` só o que precisa: `SELECT`, `INSERT`, `UPDATE` e `DELETE` nas tabelas de negócio, e `SELECT` nas do gabinete (`gabinete`, `empresa`). O `bate_certo_app` não cria tabelas.

### 4.3 As tabelas

Nomes em português, sem acentos, em `snake_case` (ADR-001, secção 8). Identificadores `bigint` gerados (`GENERATED ALWAYS AS IDENTITY`), lidos como `number` (`bigint(..., { mode: 'number' })`).

- **`gabinete`:** `id`, `nome`. Sem RLS por empresa (ADR-003, secção 2: é uma tabela do gabinete).
- **`empresa`:** `id`, `gabinete_id` (chave estrangeira para `gabinete`), `nome`, `nif`, com o NIF único por gabinete. Sem RLS por empresa, pela mesma razão; está protegida pela primeira barreira e pelas permissões.
- **`conta_bancaria`** (a primeira tabela de negócio): `empresa_id` (obrigatório, chave estrangeira para `empresa`), `id`, `iban` (obrigatório) e `conta_contabilistica` (a subconta da 12, **opcional**). *(Decisões de quem desenhou, depois da revisão, ⚠️ a confirmar com o gabinete:)*
  - **A subconta da 12 pode faltar:** uma conta pode aparecer primeiro num extrato, com o IBAN, antes de estar ligada à contabilidade; o #95 sugere-a depois. Quando existe, é única na empresa (uma subconta da 12 corresponde a uma só conta bancária).
  - **Sem `banco_codigo`:** o banco tira-se do IBAN quando for preciso (#77), e guardá-lo à parte repetia a informação e não servia para um banco estrangeiro.
  - **O IBAN guarda-se normalizado** (maiúsculas, sem espaços). A base de dados só confirma a forma (duas letras, dois algarismos e o resto em letras ou algarismos, com o comprimento máximo de um IBAN), **não o dígito de controlo**: esse confirma-se no domínio (#77), e assim os testes podem usar os IBANs fictícios do gerador, que têm sempre o dígito errado.

  Regras:
  - um valor único em `(empresa_id, id)`, para que as tabelas filhas da M2 lhe apontem com uma **chave estrangeira composta** (ADR-003, secção 2);
  - o IBAN único **por empresa** (`(empresa_id, iban)`), e não no gabinete inteiro, para uma recusa não revelar que outra empresa tem a mesma conta (ADR-003, secção 2);
  - RLS ligada, com a regra por empresa (4.4).

### 4.4 A regra RLS

Em cada tabela de negócio: `ENABLE ROW LEVEL SECURITY` e uma regra para o `bate_certo_app`, para ler e para escrever (`USING` e `WITH CHECK`):

```sql
empresa_id = ANY (NULLIF(current_setting('app.empresas', true), '')::bigint[])
```

Sem contexto, a regra recebe `NULL` (ligação nova) ou `''` (ligação reaproveitada), e o `NULLIF` trata os dois da mesma forma: zero linhas, e nenhuma escrita aceite. O esquecimento falha do lado seguro (ADR-003, secção 5).

### 4.5 A função com contexto

Uma só função, `comEmpresas(empresas, trabalho)` (nome final no plano), que:
1. recusa uma lista vazia ou com valores que não sejam identificadores inteiros positivos;
2. abre uma transação com o utilizador da aplicação;
3. corre `select set_config('app.empresas', $1, true)` com a lista como parâmetro (nunca SQL montado com texto; o `true` faz o valor durar só até ao fim da transação);
4. corre o `trabalho` com essa transação, e faz `commit` ou `rollback`.

Os módulos da API nunca recebem o `pool` nem uma ligação sem contexto.

**Mudanças da revisão final (2026-12-10):** no mesmo `select` do contexto lê-se `row_security_active('public.conta_bancaria')` e, se a ligação não estiver sujeita à RLS (administrador, superutilizador ou dono das tabelas), a transação desfaz-se com um erro, sem correr o trabalho. E o `comEmpresas` passa a ser dono do ciclo da ligação (`pool.connect()`, o Drizzle sobre essa ligação só, `release`): o `tx` é recusado depois de a transação acabar, e uma ligação em estado incerto é deitada fora em vez de voltar ao pool.

### 4.6 `bigint` como `number`

O driver `pg` devolve `int8` como texto. O Drizzle usa `{ mode: 'number' }` nas colunas e, para as consultas em SQL direto, o tipo `int8` é lido como número, recusando valores fora do limite seguro dos inteiros (ADR-001, secção 2, ponto 5). Um teste confirma-o.

**Mudança na construção (Rulings 4 e 5 do registo do SDD):** o Drizzle 0.45.4 passa os seus próprios leitores a cada consulta, por isso a leitura do `int8` na `Pool` não chega às colunas do esquema, e o `{ mode: 'number' }` converte sem verificar o limite. As colunas `bigint` usam um tipo próprio e seguro (`esquema/bigint-seguro.ts`, uma subclasse do `PgBigInt53Builder`) que dá `RangeError` fora dos inteiros seguros, ao ler e ao escrever. No SQL direto pelo Drizzle (`tx.execute`) o `int8` chega como texto e converte-se com `lerInt8`.

### 4.7 Os testes

Correm com o `pnpm test` normal, num projeto do Vitest para o `apps/api` com um arranque global:

- **Arranque:** liga-se como superutilizador (por omissão, o utilizador do sistema pelo socket local; no CI, pela variável de ambiente que a action do PostgreSQL define), corre o script de preparação, cria uma base com nome único (por exemplo `bate_certo_teste_<aleatório>`), aplica as migrações como `bate_certo_admin` e passa aos testes as ligações dos dois utilizadores. **No fim, apaga a base.**
- **Sem PostgreSQL**, o arranque falha com uma mensagem clara a dizer como o instalar (Homebrew em desenvolvimento). Nunca salta os testes.
- **O que se prova** (os nomes dos testes levam `R3`):
  - com o contexto da empresa A, as linhas da B não aparecem, não se alteram e não se apagam; e uma linha nova com a empresa B é recusada;
  - sem contexto, zero linhas, numa ligação nova e numa ligação reaproveitada depois de outra transação;
  - a função com contexto recusa uma lista vazia ou inválida, e o contexto não passa para a transação seguinte;
  - **o teste do catálogo:** percorre as tabelas do esquema `public` e falha se alguma não tiver RLS ligada com uma regra, a não ser que esteja numa **lista de exceções explícita** (`gabinete`, `empresa`). As tabelas do próprio Drizzle ficam fora do `public`. Uma tabela nova esquecida faz o teste falhar;
  - **a chave composta:** dentro de uma transação do administrador que acaba em `rollback`, cria-se uma tabela filha que aponta para `conta_bancaria (empresa_id, id)`, e ligar uma linha da empresa B a uma conta da empresa A é recusado;
  - o `bigint` chega como `number`;
  - as migrações aplicam-se de raiz numa base vazia (o arranque já o prova em cada corrida).

### 4.8 O CI

Nos jobs que correm testes (`Verificar` em Linux e em Windows, e `Cobertura`), uma action instala o **PostgreSQL 15 nativo**, sem Docker, antes do `pnpm test`. A action escolhe-se no plano (ADR-001 deixou-a para a M1), fixada pelo SHA, como as outras. Os nomes dos jobs não mudam (o ruleset do `main` usa-os).

### 4.9 Documentação

- `CLAUDE.md`: como instalar e ligar o PostgreSQL em desenvolvimento (Homebrew) e o comando das migrações.
- `docs/modelo-dominio.md`: nada muda (é o esquema da fundação que o documento remete para o #16).

## 5. O que fica para quem constrói

- A action exata do PostgreSQL no CI e a forma de a ligar em Windows.
- Se as regras RLS e as permissões se escrevem no esquema do Drizzle (se a versão instalada o suportar bem) ou numa migração em SQL escrita à mão.
- Os nomes finais dos ficheiros, da função com contexto e do comando das migrações.
- O nome e a forma da variável de ambiente do superutilizador e das passwords do CI.
- O comprimento e a expressão exata da verificação da forma do IBAN.
