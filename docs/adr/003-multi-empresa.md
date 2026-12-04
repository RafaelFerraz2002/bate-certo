# ADR-003: Multi-gabinete e multi-empresa

- **Estado:** Aceite
- **Data:** 2026-12-03
- **Ticket:** [#12](https://github.com/RafaelFerraz2002/bate-certo/issues/12) (épico [#1](https://github.com/RafaelFerraz2002/bate-certo/issues/1))
- **Requisitos:** GL-01 (cerca de 45 empresas por gabinete), GL-05 (3 a 5 utilizadores), GL-06 (quem fez o quê), GL-09 (segurança dos dados)

## Contexto

Um gabinete de contabilidade acompanha muitas empresas (cerca de 45 no primeiro gabinete, GL-01). Cada uma é um cliente com a sua contabilidade, os seus extratos e o seu SAF-T. Mais tarde, o Bate Certo pode ser vendido a outros gabinetes (M5).

Uma fuga de dados entre empresas, ou entre gabinetes, é o erro mais grave possível (R3 do modelo de domínio):

- Os contabilistas certificados estão obrigados a **segredo profissional** sobre os factos e documentos que conhecem no exercício das funções ([Estatuto da OCC](https://occ.pt/sites/default/files/public/2024-09/Estatuto_2024.pdf), art. 72.º, n.º 1, al. d)).
- O **Código Deontológico** (art. 10.º) estende esse dever aos colaboradores, que devem adotar "as medidas adequadas" para o proteger. O art. 13.º pede precauções para evitar fugas de informação entre clientes (mesma fonte).

### Critérios de decisão

| Critério | O que sabemos |
|---|---|
| Quem vê o quê | Cada pessoa do gabinete vê **só as empresas que lhe estão atribuídas**. O administrador do gabinete dá e retira o acesso a cada empresa (decisão do dono, 2026-12-03). |
| Volume | 3 a 5 utilizadores, cerca de 45 empresas, centenas de movimentos por mês e por empresa. É pouco para qualquer opção. |
| Onde corre | Primeiro uma instalação no servidor do gabinete (ADR-001, secção 7). Depois, talvez cloud com vários gabinetes (M5). |
| Base de dados | PostgreSQL com Drizzle (ADR-001), que tem Row-Level Security. |
| Testes | Cada acesso a dados traz um teste de integração com três casos: o normal, sem permissão (recusado) e outra empresa (não vê, não altera) (ADR-005, secção 6). |
| Trabalho do gabinete inteiro | O administrador precisa de vistas com todas as empresas: o que falta conciliar, os pendentes, o ponto de situação. |

## Opções consideradas

### A. Filtro na aplicação ✅ (com B)

Todas as tabelas de negócio levam a empresa. Um só ponto do servidor (um *guard* do NestJS mais uma camada de acesso aos dados) junta a cada consulta "só as empresas a que este utilizador tem acesso".

- **A favor:** simples, rápido, fácil de testar. As vistas do gabinete inteiro são uma consulta normal.
- **Contra:** **basta uma consulta que se esqueça do filtro** para mostrar dados de outra empresa. A proteção depende de cada linha de código estar certa.

### B. Row-Level Security (RLS) no PostgreSQL ✅ (com A)

A RLS é uma regra guardada na própria base de dados que diz que linhas cada pedido pode ver ou alterar. O PostgreSQL aplica-a a todas as consultas, mesmo àquelas em que o código se esqueceu do filtro. Em cada transação, a aplicação diz à base de dados que empresas o utilizador pode ver, e a regra só devolve essas linhas.

- **A favor:** é uma segunda barreira, independente do código da aplicação. Uma consulta esquecida devolve zero linhas, em vez de dados de outra empresa.
- **Contra:** mais configuração. A aplicação tem de usar um utilizador da base de dados que não seja o dono das tabelas, e cada transação tem de levar o contexto. É mais uma coisa a perceber quando uma consulta "não devolve nada".

### C. Uma base de dados ou um esquema por empresa ❌

Cada empresa fica fisicamente separada. Um *esquema* é uma pasta de tabelas dentro da mesma base de dados.

- **A favor:** a separação mais forte.
- **Contra:** são 45 bases de dados (ou esquemas) para criar, migrar, guardar em backup e vigiar num servidor Windows. As vistas do gabinete inteiro obrigam a juntar 45 origens. Tudo isto é desproporcionado para 3 a 5 utilizadores e um volume pequeno.

### D. Só o filtro na aplicação (A sem B) ❌

É a opção mais simples, e a mais comum em aplicações pequenas. É rejeitada pelo sigilo: num produto cujo pior erro possível é uma fuga entre empresas, uma única barreira, que depende de todas as consultas estarem certas, é pouco.

## Decisão

**A + B: cada dado pertence a uma empresa, o acesso é por empresa atribuída, e a separação é garantida duas vezes, na aplicação e na base de dados.**

### 1. Um gabinete por instalação, por agora

- Cada instalação (o servidor do gabinete) serve **um gabinete** e tem a sua base de dados.
- A tabela `gabinete` existe na mesma, e a `empresa`, o `utilizador` e as regras do gabinete (R8) levam o gabinete. Isto deixa o caminho aberto para a M5 sem migrações grandes.
- **O multi-gabinete numa só base de dados** (cloud) decide-se num ADR novo na M5. As tabelas com empresa já ficam separadas por gabinete, porque cada empresa é de um só gabinete. As tabelas do gabinete (empresas, utilizadores, acessos, regras gerais) não têm RLS por empresa: a sua separação por gabinete fica para esse ADR, com o registo de gabinetes, a faturação e os backups por gabinete.

### 2. A empresa está em todas as tabelas de negócio

- Todas as tabelas de negócio têm uma coluna `empresa_id`, obrigatória. Por exemplo: contas bancárias, importações, movimentos, lançamentos e as suas linhas, emparelhamentos, pendentes, propostas, exportações, períodos e documentos em falta. Isto vale mesmo quando a empresa se pudesse deduzir por outra tabela (o movimento através da conta, por exemplo), porque a RLS só filtra pelo que está na própria linha.
- **As ligações entre tabelas incluem a empresa.** Uma *chave estrangeira* é a regra da base de dados que diz "esta linha aponta para aquela, e a outra tem de existir". Aqui são *compostas*: um movimento aponta para `(empresa_id, conta_id)`, e não só para `conta_id`. Assim, a base de dados recusa ligar elementos de empresas diferentes. Isto reforça o R15 do modelo de domínio, que continua a ser verificado também na lógica de negócio.
- **As verificações de chaves estrangeiras e de valores únicos ignoram a RLS** ([documentação do PostgreSQL](https://www.postgresql.org/docs/15/ddl-rowsecurity.html)). Por isso, é a chave composta, e não a RLS, que impede as ligações entre empresas. E os valores únicos incluem a empresa: a impressão digital de um ficheiro (R4) é única **por empresa**, para que uma recusa não revele que outra empresa importou o mesmo ficheiro.
- **Regras de classificação (R8):** ficam em duas tabelas. As regras do gabinete, sem empresa, valem para todos e são vistas por todos os utilizadores do gabinete. As alterações de cada empresa têm empresa e RLS. O modelo de domínio continua a mostrar uma só entidade, porque é a mesma ideia.
- Outras exceções, sem `empresa_id`: as tabelas do próprio gabinete (a `empresa`, utilizadores, acessos) e as técnicas (fila do pg-boss, migrações). As do gabinete levam o gabinete. Estão protegidas pela primeira barreira (secção 4) e pelos papéis, não pela RLS por empresa.

### 3. Acesso por empresa atribuída

| Papel | O que vê | O que pode fazer |
|---|---|---|
| **Administrador** | Todas as empresas do gabinete. | Tudo o que um colaborador faz, em qualquer empresa. Também cria empresas, dá e retira acessos e gere utilizadores. |
| **Colaborador** | Só as empresas que lhe foram atribuídas. | O trabalho normal nessas empresas: importar, rever, aceitar propostas, exportar. |

- O papel é uma permissão da pessoa, não um tipo de pessoa diferente. O administrador também faz contabilidade, por exemplo das empresas que acompanha diretamente.
- Uma **empresa nova** só fica visível para os administradores até um deles a atribuir a alguém.
- Tem de haver **sempre pelo menos um administrador**: o último não pode retirar o próprio papel.
- **Dar e retirar acessos fica registado**: quem, a quem, que empresa, quando. O registo detalhado de ações é do ADR-004.
- Quem perde o acesso a uma empresa deixa de a ver. O histórico do que lá fez continua com o seu nome (GL-06).
- Os acessos guardam-se numa tabela própria (utilizador, empresa, quem deu, quando).

### 4. Primeira barreira: o filtro na aplicação

- Um único ponto no NestJS lê, em cada pedido, as empresas a que o utilizador tem acesso (todas, se for administrador).
- Um pedido que indique uma empresa sem acesso é **recusado com 403** (o código HTTP de "sem permissão"), antes de chegar à base de dados.
- As consultas passam por uma camada de acesso aos dados que acrescenta o filtro da empresa. Os módulos não montam consultas sem essa camada (ADR-001, secção 6: o ESLint `boundaries` impõe as fronteiras entre módulos).

### 5. Segunda barreira: RLS no PostgreSQL

- **Dois utilizadores da base de dados:**

  | Utilizador | Para quê | RLS |
  |---|---|---|
  | **Aplicação** | O serviço do Bate Certo. Não é dono das tabelas e não tem `BYPASSRLS`. | Sujeito à RLS. |
  | **Administração** | Dono das tabelas, com `BYPASSRLS`. Serve para as migrações, as cópias de segurança (`pg_dump`) e a manutenção. A password fica só no servidor e a aplicação nunca o usa. | Ignora a RLS. Tem de ser assim para o `pg_dump`, que dá erro se a RLS lhe esconder linhas ([pg_dump](https://www.postgresql.org/docs/15/app-pgdump.html)). |

- Todas as tabelas de negócio têm `ENABLE ROW LEVEL SECURITY` e uma regra por empresa. Uma tabela com RLS e sem regra não devolve nada, o que também falha do lado seguro.
- **Cada transação diz quem está a pedir.** Uma *transação* é um conjunto de operações na base de dados que acontecem todas ou nenhuma. No início de cada uma, a aplicação corre `set_config('app.empresas', $1, true)` com a lista de empresas permitidas. O `true` faz o valor durar só até ao fim da transação, como o `SET LOCAL`. Usa-se a função, e não o `SET LOCAL`, porque aceita o valor como parâmetro e não obriga a montar SQL com texto.
- A regra de cada tabela é, em resumo, `empresa_id = ANY (NULLIF(current_setting('app.empresas', true), '')::bigint[])`, tanto para ler como para escrever.
- **Sem contexto, não se vê nada.** Numa ligação nova, a variável não existe e a regra recebe `NULL`. Numa ligação reaproveitada, depois de uma transação anterior, a variável fica vazia (`''`), que é o comportamento normal do PostgreSQL. O `NULLIF` trata os dois casos da mesma forma: zero linhas. O esquecimento falha do lado seguro.
- **Trabalhos em segundo plano** (pg-boss: OCR, SAF-T grandes): cada trabalho leva a empresa a que diz respeito e corre numa transação com o contexto dessa empresa só.
- Os nomes exatos das variáveis e a forma de as definir com o Drizzle (uma função que abre a transação já com o contexto) ficam para a M1.

### 6. Testes

- Em cada acesso a dados, os três casos do ADR-005: o normal, sem permissão (recusado) e outra empresa (não vê, não altera).
- **Testes próprios da RLS**, com a base de dados real e o utilizador da aplicação:
  - com o contexto de uma empresa, as linhas de outra não aparecem nem se alteram;
  - sem contexto, nenhuma tabela de negócio devolve linhas, tanto numa ligação nova como numa ligação reaproveitada depois de outra transação;
  - nenhuma tabela de negócio está sem RLS. É um teste que percorre o catálogo do PostgreSQL e falha se aparecer uma tabela nova sem a regra.
- Estes testes são obrigatórios independentemente da cobertura (ADR-005, secção 6).

## Consequências

- **Mais fácil:**
  - Uma consulta esquecida não expõe dados de outra empresa.
  - As vistas do gabinete inteiro são consultas normais.
  - Um só esquema e uma só base de dados para migrar e guardar.
  - A M5 parte de uma base que já separa gabinetes.
- **Mais difícil:**
  - Cada tabela nova precisa da coluna da empresa, das chaves compostas e da regra de RLS. O teste do catálogo apanha o esquecimento.
  - Uma consulta que "não devolve nada" pode ser falta de contexto. Os logs da M1 devem mostrar se o contexto estava definido, sem mostrar dados.
  - O utilizador de administração da base de dados vê tudo, porque tem de ver para as cópias de segurança. A sua password é tão sensível como os próprios dados: fica só no servidor, fora do repositório (ADR-002 e ADR-004).
  - As migrações que mexem em dados, e não só na estrutura, correm com esse utilizador e têm de respeitar elas próprias a separação por empresa.
- **Riscos:**
  - Usar a RLS com o Drizzle obriga a abrir sempre a transação pela função que define o contexto. Valida-se logo na M1, com o primeiro esquema.
  - O desempenho da regra com listas de empresas é irrelevante a este volume. Revê-se se a M5 trouxer milhares de empresas por base de dados.
- **Fica para outros ADRs ou tickets:**
  - **Login** (como se entra, passwords, sessões): sem ADR atribuído. Tem de funcionar sem um serviço de identidade externo (ADR-001). Faz-se na M1.
  - **Registo de ações e retenção:** ADR-004.
  - **Multi-gabinete numa só base de dados:** ADR novo na M5.
  - **Acesso dos clientes do gabinete** (GL-08): mais tarde. Será um terceiro papel, limitado à própria empresa.
- **Modelo de domínio:** o R3 passa a dizer que cada utilizador vê as empresas que lhe estão atribuídas, e a entidade Utilizador passa a ter o papel (administrador ou colaborador) e os acessos. Muda neste mesmo PR.
