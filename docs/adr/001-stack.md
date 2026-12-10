# ADR-001: Escolha da stack

- **Estado:** Aceite
- **Data:** 2026-12-03
- **Ticket:** [#10](https://github.com/RafaelFerraz2002/bate-certo/issues/10) (épico [#1](https://github.com/RafaelFerraz2002/bate-certo/issues/1))
- **Requisitos:** GL-01 (cerca de 45 empresas por gabinete), GL-03 (lançamentos para o Primavera)

## Contexto

O Bate Certo é uma aplicação web para as conciliações de um gabinete de contabilidade: bancária, contas correntes e e-Fatura (ver `docs/modelo-dominio.md`). Fica **ao lado do Primavera**, nunca escreve nele e só lhe entrega ficheiros. Recebe ficheiros (extratos, SAF-T, CSV do e-Fatura), compara valores, propõe lançamentos e gera o Excel que o gabinete importa no Primavera.

### Critérios de decisão

| Critério | O que sabemos |
|---|---|
| Onde corre primeiro | No **servidor do gabinete**: Windows Server 2016, que só será atualizado depois de 2027. É gerido pelo gabinete com a ajuda de um técnico externo. |
| Como corre | **Nativo, sem Docker** (decisão do dono, 2026-12-03): no gabinete como serviço do Windows, na cloud como um serviço normal. Isto também se aplica ao ADR-002. |
| Para onde vai | Depois de provar o valor, cloud na UE e venda a outros gabinetes, **por módulos** (bancária, contas correntes, e-Fatura), que se compram em separado. |
| Utilizadores e volume | 3 a 5 pessoas por gabinete, cerca de 45 empresas, centenas de movimentos por mês e por empresa (ADR-005). |
| Dinheiro | Um cêntimo errado é uma conciliação errada. Os valores têm de ser exatos do princípio ao fim. |
| Ficheiros de entrada | Extratos em PDF, alguns digitalizados, o que exige OCR. Também MT940, SAF-T (XML, que pode ser grande) e CSV do e-Fatura. |
| Ficheiro de saída | Excel no formato do **Importador de Dados** do Primavera v10 (spike [#29](https://github.com/RafaelFerraz2002/bate-certo/issues/29)). O ADR-005 e o modelo de domínio ainda falam de um TXT de largura fixa, que era a hipótese antes do #29. As decisões do ADR-005 (ficheiros de referência no CI e importação na empresa de demonstração antes de cada versão) **aplicam-se ao Excel**, comparando célula a célula em vez de carácter a carácter. O ADR-005 não se reescreve; o modelo de domínio corrige-se num PR de documentação. |
| Código que já existe | A **app interna do gabinete** (JavaScript, com autorização do autor para ser usada) já converte extratos PDF em movimentos e MT940. É **um leitor genérico**, que se guia pela posição das palavras na página e não tem código por banco. É **lógica pura**, sem browser nem base de dados, e guarda os valores **em cêntimos inteiros lidos a partir do texto**. Usa `pdf.js` e `tesseract.js` (OCR em WASM, com o português incluído) e já corre como serviço Node no mesmo servidor. |
| Testes | O ADR-005 exige que a lógica de negócio fique separada da base de dados e da interface, e deixa para aqui as ferramentas de teste, de lint e de cobertura. |
| Equipa | Um programador com apoio de IA. Está mais à vontade em TypeScript e mantém o CoopHousing, que é TypeScript. |
| Custo | Ferramentas grátis ou de código aberto. |

## Opções consideradas

### A. TypeScript (Node.js) de ponta a ponta ✅

- **Prós:**
  - **uma só linguagem** da interface à base de dados, com as validações e os tipos partilhados;
  - a lógica da app interna (leitor de extratos, sugestões para os pendentes) **passa para TypeScript quase sem mudanças**, e o `pdf.js` e o `tesseract.js` continuam a servir;
  - o Node.js 22 e o 24 suportam oficialmente o Windows Server 2016 (Tier 1);
  - a mesma estrutura e as mesmas ferramentas do CoopHousing.
- **Contras:**
  - **não há tipo decimal nativo**. Resolve-se com as regras do dinheiro (Decisão, secção 2), demonstradas num teste a 2026-12-03: as somas, a leitura de valores e as comissões dão erro sem as regras e ficam exatas com elas, e a verificação de tipos recusa misturar cêntimos com números soltos;
  - instalar como serviço do Windows exige uma ferramenta externa.

### B. .NET (C#)

- **Prós:**
  - tem o tipo `decimal` nativo;
  - é o terreno natural do Windows: serviço, instalador e atualizações;
  - as extensões do Primavera v10 são em .NET.
- **Contras:**
  - a lógica da app interna teria de ser **reescrita**;
  - a interface ficaria em React (duas linguagens) ou em Blazor (um ecossistema menor);
  - a vantagem do Primavera não conta, porque o Bate Certo não escreve nele e lê os dados pelo SAF-T.
  - Voltava a ser a melhor opção se um dia se decidisse integrar diretamente com o Primavera.

### C. Python

- **Prós:**
  - tem `Decimal` nativo;
  - tem as melhores bibliotecas para PDFs e tabelas.
- **Contras:**
  - a lógica da app interna teria de ser reescrita;
  - obriga a duas linguagens (a interface web é JavaScript);
  - é o mais trabalhoso de instalar e manter como serviço no Windows.
  - Só ganharia se ler PDFs fosse o centro do produto e não houvesse nada feito.

*Não consideradas:* Java/Spring, que tem as desvantagens da B sem a ligação ao Windows, e soluções low-code, que não servem para produto vendável nem para o controlo que os números exigem.

## Decisão

**Opção A.** O detalhe por camada está a seguir. Cada decisão indica o porquê e o que foi rejeitado.

### 1. Estrutura do repositório

```
bate-certo/
├─ apps/
│  ├─ api/          NestJS: API REST e serve também a web; um módulo Nest por área
│  └─ web/          React (Vite), aplicação de página única
├─ packages/
│  ├─ dinheiro/     tipo Cents, conversões e percentagens (secção 2)
│  ├─ dominio/      lógica de negócio pura: comum/, bancaria/, contas-correntes/, efatura/
│  ├─ ficheiros/    leitores (extratos PDF/OCR, MT940, SAF-T, CSV e-Fatura) e escritor (Excel do Importador de Dados)
│  ├─ contratos/    schemas Zod partilhados entre a API e a web
│  ├─ api-client/   cliente gerado a partir do OpenAPI da API (nunca escrito à mão)
│  └─ dados-ficticios/  gerador de dados fictícios dos testes, com semente (ADR-005 §7; só nos testes, #63)
└─ docs/
```

| Decisão | Porquê | Rejeitado |
|---|---|---|
| **Monorepo com workspaces do pnpm** | Um só repositório, mas a separação é garantida pela ferramenta: `dominio` não tem a base de dados nas dependências e não a consegue importar (ADR-005). As validações e o `Cents` partilham-se sem publicar pacotes. Uma mudança na API e no ecrã cabe num só PR. | **Projeto único com pastas:** a separação ficaria entregue à disciplina. **Vários repositórios:** obrigam a sincronizar versões e a coordenar PRs, sem benefício para um só programador. |
| **Sem Turborepo, por agora** | Com 4 a 6 pacotes, o pnpm já corre os comandos pela ordem certa e só no que mudou (`pnpm -r`, `--filter`). | **Turborepo:** a cache só compensa com muitos pacotes. Acrescenta-se se o CI ficar lento: é um ficheiro de configuração e não mexe no código. |
| **Áreas separadas dentro de `dominio`** | Cada área (bancária, contas correntes, e-Fatura) é uma pasta com fronteiras impostas pelo lint (secção 6) e um módulo Nest correspondente na API. Assim cada área pode ser ligada ou desligada por gabinete. | **Um pacote por área desde já:** mais configuração sem ganho enquanto só há um cliente. Passa-se a pacotes quando a venda por módulos o pedir. |

O **mecanismo** que liga cada módulo por gabinete (licença, configuração) fica para quando houver um segundo gabinete. Aqui fica só a obrigação de as fronteiras existirem desde o primeiro dia.

### 2. Dinheiro

Regras obrigatórias em todo o código:

1. **Todos os valores em cêntimos inteiros**, na base de dados, no código e nos testes: `12,34 €` é `1234`. Os inteiros do JavaScript são exatos até cerca de 90 biliões de euros em cêntimos.
2. **Um tipo próprio, `Cents`** (um `number` marcado), em `packages/dinheiro`. O TypeScript recusa misturá-lo com um `number` qualquer.
3. **Converter só nas bordas, e por texto.** `"1.234,56"` → `123456` sem passar por um número com casas decimais. O Excel para o Primavera recebe o caminho inverso, `123456` → `"1234.56"`. É o que a app interna já faz.
4. **Percentagens (comissões, IVA) com `decimal.js`** e uma só função de arredondamento. ⚠️ A regra de arredondamento (meio para cima ou outra) confirma-se com o gabinete ou com o que o Primavera faz.
5. **Na base de dados:** colunas `bigint` em cêntimos, lidas como `number` dentro do limite seguro. O driver do Postgres devolve `bigint` como texto por omissão, por isso configura-se explicitamente (no Drizzle, `bigint(..., { mode: 'number' })`) e um teste confirma-o. Nunca `real` ou `double precision`.
6. **Lint:** proíbe `parseFloat`, `Number()`, `toFixed` e a aritmética com números decimais nos pacotes que lidam com dinheiro (secção 6).
7. **Testes com valores aleatórios (fast-check):** converter para texto e de volta não perde cêntimos, a ordem das parcelas não muda a soma, e os arredondamentos dão sempre cêntimos inteiros.

| Rejeitado | Porquê |
|---|---|
| Números com casas decimais (`number` em euros) | `0.1 + 0.2 ≠ 0.3`: os totais deixam de bater certo. |
| Uma biblioteca de decimais em todo o lado (`decimal.js`, `dinero.js`) | Mais lenta e mais verbosa para somas e comparações, que são quase tudo o que o Bate Certo faz. Fica só nas percentagens. |
| `bigint` do JavaScript em todo o código | Não se mistura com `number`, não passa diretamente para JSON e os limites de `number` chegam com muita margem. |

### 3. Backend (`apps/api`)

| Decisão | Porquê | Rejeitado |
|---|---|---|
| **NestJS** | Estrutura modular obrigatória (módulos, injeção de dependências, guards), adequada às áreas vendáveis em separado. É o mesmo do CoopHousing. | **Express ou Fastify sozinhos:** sem estrutura. **Hono:** pensado para APIs pequenas. |
| **Monólito modular, num só processo** | No servidor do gabinete instala-se **um único serviço**, que serve a API e os ficheiros da web. Os módulos só comunicam pelos serviços públicos. | **Microserviços:** vários serviços para instalar e vigiar num servidor Windows, sem ganho a esta escala. **Web num servidor à parte (IIS, CDN):** mais uma peça no gabinete. Pode vir a fazer sentido na cloud (ADR-002). |
| **PostgreSQL** | Dados relacionais com integridade e transações. Na cloud é o padrão, com serviços geridos na UE. Tem Row-Level Security, se o ADR-003 a escolher para separar gabinetes e empresas. É o mesmo do CoopHousing. No gabinete, **versão 15**, a última que o instalador oficial testa no Windows Server 2016 ([tabela de plataformas](https://www.postgresql.org/download/windows/)), com suporte até novembro de 2027. Sobe-se de versão quando o servidor for atualizado. Se for preciso, muda-se mais tarde. | **SQLite:** o mais simples no gabinete (um ficheiro), mas obrigava a mudar de base de dados na cloud. **SQL Server do Primavera:** misturaria os nossos dados com os do sistema crítico do gabinete, e a licença que vem com o Primavera pode não permitir outros usos ⚠️. Na cloud é caro. |
| **Drizzle + drizzle-kit** | Quase SQL, com tipos, controlo direto das transações e migrações versionadas no repositório. | **Prisma:** esconde o SQL e complica o RLS. **TypeORM:** tipos fracos. |
| **Zod (`packages/contratos`) + OpenAPI** | As regras de validação escrevem-se uma vez e valem na API, nos formulários e no `api-client` gerado. | **class-validator:** não serve no frontend e duplicava as regras. |
| **pg-boss** | Fila de trabalhos dentro do próprio Postgres, para ler PDFs com OCR e SAF-T grandes em segundo plano sem bloquear os pedidos. Não precisa de mais nenhum serviço. | **BullMQ + Redis:** mais um serviço para instalar no Windows. |
| **Ficheiros importados no disco**, atrás de uma interface de armazenamento | No gabinete, uma pasta de dados do servidor, incluída nas cópias de segurança. Na cloud troca-se por armazenamento compatível com S3 sem mexer no resto. | **Dentro da base de dados:** backups enormes. **S3 desde já:** desnecessário no gabinete. |
| **Registos (logs) com pino, em ficheiro** | Num serviço do Windows não há consola: os erros têm de ficar num ficheiro com rotação. | **Serviços externos de erros (Sentry, etc.):** decide-se no ADR-004, porque podem levar dados de clientes para fora. |

O login e as permissões ainda não têm ADR. A única restrição daqui é que tenham de funcionar dentro do NestJS **sem um serviço de identidade externo**, porque o gabinete pode estar sem internet.

### 4. Frontend (`apps/web`)

| Decisão | Porquê | Rejeitado |
|---|---|---|
| **React + Vite, como aplicação de página única** | Está tudo atrás de login, por isso não há SEO a ganhar. Os ficheiros compilados são servidos pela própria API (secção 3). É o mesmo do CoopHousing. | **Next.js:** a renderização no servidor obrigava a mais um processo Node e não traz ganho. **Blazor, Angular:** outra linguagem ou mais peso. |
| **TanStack Router + TanStack Query** | Rotas e filtros com tipos e guardados no URL (empresa, mês, conta). Cache e estados de carregamento e erro. | **React Router:** tipos fracos. **fetch à mão:** erros de cache. |
| **Tailwind CSS + shadcn/ui + TanStack Table** | As listas de movimentos e emparelhamentos são o centro do ecrã: tabelas grandes, com filtros, ordenação e seleção. Os componentes ficam no repositório e são nossos. | **Mantine, MUI, Ant Design:** visual genérico ou pesado. **AG Grid:** as funções que nos interessam são pagas. |
| **React Hook Form + Zod** | Usa os mesmos schemas da API. | Formulários da biblioteca de UI. |
| **Formatação em pt-PT** com `Intl` e as funções de `packages/dinheiro` | Datas e valores como o gabinete os lê (`1.234,56 €`). | Formatação feita à mão em cada ecrã. |

Não há PWA nem app móvel: o trabalho faz-se num computador do gabinete.

### 5. Ficheiros (`packages/ficheiros`)

| Decisão | Porquê | Rejeitado |
|---|---|---|
| **`pdfjs-dist`** para extrair as palavras e as suas posições | É o mesmo da app interna e corre em Node sem binários nativos. | **pdf-parse:** perde as posições, de que o leitor genérico precisa. **Poppler e similares:** binários para instalar no Windows. |
| **`tesseract.js`** para OCR, com o modelo de português **guardado no repositório ou no instalador** | É WASM: corre no Windows sem Python nem programas extra. É o mesmo da app interna. Por omissão, o `tesseract.js` descarrega o modelo da internet; aqui isso fica **desligado**, para funcionar sem rede e não depender de terceiros. | **Tesseract nativo:** um programa para instalar e manter no servidor. **OCR na cloud:** os extratos sairiam do gabinete (sigilo). |
| **Leitor de extratos portado da app interna** | Já está provado com extratos reais de muitos bancos portugueses e já guarda os valores em cêntimos. Passa para TypeScript, com o tipo `Cents` e testes com ficheiros de referência **fictícios** (ADR-005). ⚠️ O modelo de domínio ainda pondera receber só o MT940 que a app interna gera. A stack serve os dois casos. | Escrever um leitor de raiz. |
| **SAF-T lido por streaming** (um leitor de XML aos bocados, como o `saxes`) | O SAF-T de contabilidade de um ano pode ter dezenas de MB. Lido de uma vez, ocupa muita memória. | Carregar o XML inteiro na memória. |
| **`exceljs`** para o Excel do Importador de Dados | Escreve `.xlsx` com folhas, tipos e estilos. É muito usado e estável, mas não tem versões novas desde 2023 ⚠️. Fica atrás de uma função nossa (`writeImportadorDados`), por isso trocar de biblioteca não mexe no resto. | **SheetJS (`xlsx`) do npm:** a versão publicada no npm está desatualizada e com vulnerabilidades conhecidas. A atual só existe no site do autor. É a alternativa se o `exceljs` der problemas, instalada a partir daí. |
| **`csv-parse`** para o CSV do e-Fatura | Lida com o separador `;`, aspas e acentos. | Separar à mão com `split`. |

### 6. Qualidade e ferramentas

*O que se testa, e quanto, está no ADR-005. Aqui ficam só as ferramentas.*

| Decisão | Porquê | Rejeitado |
|---|---|---|
| **Node.js 24 LTS**, fixado no `.nvmrc` e em `engines` | Suporte até abril de 2028 e suporte oficial ao Windows Server 2016. | **Node 22:** o suporte acaba em abril de 2027. |
| **TypeScript `strict`** | Apanha `null`, `undefined` e tipos errados antes de correr, incluindo a mistura de `Cents` com números soltos. | Modo permissivo. |
| **ESLint (typescript-eslint, regras com tipos) + Prettier** | Inclui o **eslint-plugin-boundaries**, que impede o `dominio` de importar a base de dados e uma área de importar o interior de outra, e as **regras do dinheiro** da secção 2. | **Biome:** ainda sem equivalente às regras de fronteiras. |
| **Vitest + fast-check** | Uma só ferramenta de testes em todo o monorepo, com testes de invariantes (valores aleatórios) para as regras do dinheiro e do emparelhamento. A cobertura é a do Vitest (v8). | **Jest:** mais lento e com configuração à parte para TS/ESM. |
| **PostgreSQL real nos testes de integração, instalado sem Docker** | Postgres.app ou Homebrew em desenvolvimento. No CI, uma action que instala o PostgreSQL diretamente na máquina, na **mesma versão do gabinete** ⚠️ (a action exata escolhe-se no M1). | **Testcontainers** (do CoopHousing): depende de Docker. **Mocks da base de dados:** os testes passam e a produção falha. |
| **Testing Library + Playwright** | Componentes e alguns testes ponta a ponta, nos browsers e com a verificação de acessibilidade que o ADR-005 define (Chromium, Firefox e WebKit). | **Cypress:** mais lento e sem WebKit. |
| **CI no GitHub Actions, em Linux e em Windows** | Linux para tudo e Windows para o build, os testes unitários e um arranque de fumo. A produção vive em Windows, e as diferenças (caminhos, fim de linha, serviços) apanham-se antes. As máquinas Windows do GitHub são Windows Server 2022/2025, não 2016: o teste no sistema real (uma máquina virtual 2016 ou o próprio servidor) decide-se no ADR-002. | Só Linux. |
| **Lefthook** (já instalado, com o gitleaks) | Formatação e lint dos ficheiros alterados antes de cada commit. | Husky + lint-staged. |

### 7. Execução no gabinete

- **Um serviço do Windows** com o processo Node da API, que serve também a web e corre os trabalhos do pg-boss. Arranca com o servidor e reinicia sozinho se falhar.
  - A ferramenta que regista o serviço (WinSW, NSSM ou outra) escolhe-se no M1. ⚠️
  - A app interna usa uma tarefa agendada, que não reinicia sozinha em caso de falha.
- **PostgreSQL 15** como outro serviço do Windows, com o instalador oficial.
- **Cópias de segurança:** `pg_dump` mais a pasta dos ficheiros importados. A forma concreta fica para o ADR-002.
- **Instalação e atualizações:** um pacote com o Node, o build e um script de instalação. O detalhe fica para o ADR-002.

### 8. Nomes no código

**O negócio em português (sem acentos), a parte técnica em inglês**, como no CoopHousing.

- O teste para decidir: a palavra aparece nos requisitos, no ecrã ou num URL? Então é português.
- Exemplos:
  - entidades e regras: `Movimento`, `Lancamento`, `Emparelhamento`, `Cents`;
  - técnico: `MovimentosService.findByConta()`, `parseEuros()`, `*.controller.ts`.
- Os nomes dos testes, as mensagens ao utilizador, os comentários e a documentação ficam sempre em português.
- Os testes de uma regra levam o seu identificador (`R6 …`), como diz o ADR-005.

## Consequências

- **Fica mais fácil:**
  - aproveitar o leitor de extratos e as sugestões da app interna;
  - partilhar validações e tipos entre a API e o ecrã;
  - testar a lógica sem base de dados;
  - passar do gabinete para a cloud sem mudar de linguagem nem de base de dados.
- **Fica mais difícil:**
  - o dinheiro exige disciplina, imposta pelo tipo `Cents`, pelo lint e pelos testes;
  - instalar no Windows pede uma ferramenta de serviço e um script, que o .NET traria de raiz;
  - o PostgreSQL é mais um serviço para o gabinete manter e incluir nas cópias de segurança.
- **Riscos:**
  - O PostgreSQL 15 deixa de ter suporte em novembro de 2027. Se o servidor não for atualizado até lá, é preciso testar uma versão mais recente no Windows Server 2016 ⚠️.
  - O OCR em WASM é mais lento do que o nativo. Corre em segundo plano (pg-boss), e o volume do gabinete (cerca de 45 empresas, com uma ou mais contas cada, por mês) deve caber nisso. Revê-se se não couber.
  - Muitas dependências de código aberto. Vigiam-se com o Renovate, que já está configurado no repositório, e com `pnpm audit` no CI.
  - **O Windows Server 2016 deixa de receber atualizações de segurança a 12 de janeiro de 2027**, antes da atualização prevista do servidor. Não muda a stack, porque o Node 24 e o PostgreSQL 15 continuam a correr nele, mas é um risco para os dados do gabinete. Trata-se no ADR-002 e no ADR-004.
- **Fica para outros ADRs:**
  - **ADR-002:** alojamento, instalação, atualizações e cópias de segurança, no gabinete e na cloud. Partem de "nativo, sem Docker".
  - **ADR-003:** separação entre gabinetes e empresas (por exemplo, RLS no PostgreSQL).
  - **ADR-004:** proteção de dados e sigilo (cifra, registos, serviços externos de erros).
  - **Login e permissões:** sem ADR atribuído. Têm de funcionar sem um serviço de identidade externo.
  - **Venda por módulos:** o mecanismo que liga cada módulo por gabinete.
- **No M1 (scaffolding):** o esqueleto, o lint, os testes, o CI e o pacote `dinheiro`. Portar o leitor da app interna e os outros leitores fica para os tickets de cada importador. As configurações partem das do CoopHousing (`RafaelFerraz2002/senior-care-platform`), exceto onde este ADR diz o contrário (por exemplo, sem Docker nem Testcontainers). Ficam também para o M1:
  - a ferramenta do serviço do Windows;
  - a action do PostgreSQL no CI;
  - os comandos de build, teste e lint, que vão para o `CLAUDE.md`.
