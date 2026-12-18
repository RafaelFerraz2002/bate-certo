# Bate Certo

Plataforma de conciliações contabilísticas: **bancária**, **contas correntes de clientes/fornecedores** e **e-Fatura/AT**. Primeiro para um gabinete de contabilidade concreto, que lança e concilia no Primavera; depois, se ficar boa, para vender. Também é portefólio e aprendizagem.

## Onde está cada coisa

- **Spec do arranque:** `docs/superpowers/specs/2026-10-14-arranque-bate-certo-design.md`.
- **Decisões de arquitetura:** `docs/adr/`. Começa pelo `docs/adr/README.md`. **Não contrariar um ADR aceite**; se algo pedir uma mudança, propõe-se um ADR novo.
- **Modelo de domínio e regras de negócio (R1, R2…):** `docs/modelo-dominio.md`. Os testes de uma regra levam o seu identificador no nome (ADR-005).
- **Tickets:** GitHub Issues + Project "Bate Certo" (`gh project view 4 --owner RafaelFerraz2002`). Épicos = issues com a label `epic` (`[E0]`…`[E5]`); as fases são as milestones M0–M5.
- **Requisitos funcionais, glossário, manual e diário:** no Notion. Os IDs dos requisitos (`CB-`, `CT-`, `EF-`, `GL-`) são referidos na secção "Requisitos" de cada ticket.

## Como se trabalha

1. Todo o trabalho nasce de um ticket. Se não houver ticket, cria-se um antes de começar, com a skill `/novo-ticket` (`.claude/skills/novo-ticket/SKILL.md`).
2. Branch `tipo/#nr-descricao` (ex.: `feat/#42-importar-extrato`) a partir de `main`, atualizado.
3. Tickets de arquitetura ou funcionalidades novas passam por brainstorming → desenho aprovado → plano, **antes** de escrever código. Um ticket com a etiqueta `loop` já traz o desenho aprovado no próprio corpo (Decisões e Critérios, sem ❓ por resolver): o loop faz-o sem brainstorming.
   Um ADR passa pelo agente `revisor-adr` (`.claude/agents/revisor-adr.md`) antes de se abrir o PR.
4. PR para `main` com `Closes #nr` e título em Conventional Commits (`feat(bancaria): …`, `docs(adr): …`). Entra por **squash merge**. A descrição do PR tem só "O que muda" (e um resumo, se ajudar) e `Closes #nr`. Sem secção "Como rever", sem rodapé "Generated with Claude Code" e sem link da sessão. Os commits também não levam a linha `Claude-Session`.
   O review, a definição de pronto e os testes que cada PR traz estão no ADR-005 (`docs/adr/005-processo-testes.md`).
   Logo a seguir a abrir um PR, pede-se o review do CodeRabbit: num repositório público com menos de 10 estrelas, ele não revê sozinho (decisão do dono, 2026-12-05). Só 1 review de PR por hora no repositório, e **um pedido feito no limite perde-se** (responde «rate limited» e esquece). Por isso, os pedidos fazem-se pela fila, `bash .claude/skills/ticket-em-loop/fila-coderabbit.sh` em segundo plano: espera que a vaga abra e pede o review do PR aberto mais antigo que precisa dele (com o loop ligado, é o loop que a lança; com `--ver`, só mostra quando abre a vaga). No Mac do dono, a fila também corre sozinha de 10 em 10 minutos, pelo launchd, para as vagas não se perderem quando a sessão do loop para: `bash .claude/skills/ticket-em-loop/fila-agendada.sh instalar` (também `estado`, `pausar`, `retomar` e `remover`; #168). Para saber se um PR está revisto: `bash .claude/skills/ticket-em-loop/revisto.sh <nr>`. Antes do PR, a CLI (`~/.local/bin/coderabbit review --agent --base origin/main`, 3 por hora, quota própria) apanha o grosso. Depois do primeiro review no GitHub, uma correção pequena dos achados (até 100 linhas) revista pela CLI conta como review, com a marca `<!-- revisto-cli: SHA -->` num comentário do PR (#131; o `revisto.sh` confere-a); com a CLI sem quota, a correção pode ser revista pela `/code-review` do Claude, com a marca `<!-- revisto-claude: SHA -->` e as mesmas regras (#142). O PR tem sempre pelo menos um review completo no GitHub. Nos PRs do Renovate, o dono pede-o à mão se quiser.
5. Ao começar um ticket, passa para "Em curso"; ao abrir o PR, para "Em revisão". Só o utilizador aprova o merge.
   Estados possíveis: `Backlog`, `Pronto`, `Em curso`, `Em revisão`, `Feito`.
   ```sh
   gh project item-edit 4 --owner RafaelFerraz2002 --url <url-do-issue> --field Status --value "Em curso"
   ```
6. **Tickets sem código** (pesquisa, levantamento, páginas do Notion) não têm branch nem PR, e o resultado fica no Notion. Só fecham depois de o utilizador concordar, com um comentário que tem os links para as páginas e o que se decidiu. A entrada no Diário e os termos do Glossário fazem-se no mesmo dia. Se o ticket mudar alguma coisa no repositório, segue o fluxo normal, com PR.
7. **Nunca** fazer push direto para `main`, force push, nem merge sem pedido explícito.
   Num clone novo: `brew install gitleaks && pnpm install` (o `pnpm install` liga os hooks do `lefthook.yml`: antes de cada commit, o gitleaks procura segredos e o Prettier e o ESLint corrigem os ficheiros em stage).
8. Uma funcionalidade só está "Feita" quando a sua página do **Manual da app** no Notion estiver escrita.
9. **Loop:** os tickets com a etiqueta `loop` podem ser feitos até ao PR pelo loop, com `/loop /ticket-em-loop` numa sessão aberta na cópia `bate-certo-loop` (`.claude/skills/ticket-em-loop/SKILL.md`; limites no `.claude/projeto.md`). O loop nunca faz merge; quando precisa de uma decisão, comenta no ticket e põe a etiqueta `dono`. Até 3 tickets da mesma área podem ir juntos num só PR do loop, um commit por ticket (um **lote**, campo `lote` do `.claude/projeto.md`). Cada PR do loop traz um comentário "Relatório para o dono". **O dono só faz merge de um PR do loop** com o CI verde, o review do CodeRabbit sobre o último commit (ou sobre um commit anterior, quando depois só entraram merges do `main` sem conflitos ou uma correção pequena revista pela CLI ou, com a CLI sem quota, pelo Claude: o `revisto.sh` confere-o), sem as etiquetas `dono` nem `sem-review`, e sem caminhos sensíveis tocados no relatório (ou com o motivo pedido pelo ticket). O check **Review do CodeRabbit** (#158) confere o review em todos os PRs com o `revisto.sh` do `main`. Depois de o dono o juntar aos checks obrigatórios da regra do `main`, sem ele verde o GitHub não deixa fazer merge, nem com o auto-merge ligado (nos PRs do Renovate sai verde sem review, porque o CodeRabbit não os revê).
   Nos tickets, **❓ marca o que trava o código** (o loop salta-os) e **⚠️ marca o que é provisório** ou fica por validar com o gabinete (não trava).
10. **A seguir:** o milestone da fase (`.claude/projeto.md`) tem sempre 2–3 tickets abertos com a etiqueta `a-seguir`: os que fazem mais sentido fazer a seguir, pelas dependências, pelo que desbloqueiam e pela prioridade. Ao fechar um ticket, ou quando a fase muda, revê-os: tira a etiqueta aos que deixaram de ser os próximos, põe-na nos novos com um comentário curto a dizer porquê, e diz ao dono o que mudou (ele pode trocar). O painel do Notion mostra-os.

## Regras que não se quebram

- **Nunca pôr dados reais** de clientes do gabinete (NIFs, nomes, extratos, SAF-T, valores, faturas) no repositório, em seeds, em testes, em issues nem no Notion. O repositório é público. Os dados de exemplo são fictícios ou vêm da empresa de demonstração do Primavera.
- **Nunca pôr segredos** (passwords, chaves, tokens, certificados de Open Banking) em ficheiros versionados. Só em variáveis de ambiente.
- Qualquer funcionalidade que guarde, mostre ou exporte dados fiscais ou bancários segue o ADR-004 (proteção de dados e sigilo profissional), quando existir. Na dúvida, pergunta-se.
- O repositório não tem licença open source, de propósito: o código é do autor.

## Convenções

- **Língua:** documentação, issues, PRs e mensagens ao utilizador em **português de Portugal**. **Nomes no código:** o negócio em português (sem acentos), a técnica em inglês (ADR-001, secção 8).
- **Decisões técnicas:** apresentar sempre o porquê **e** as alternativas rejeitadas. Escolher pelo que o projeto precisa.
- **Termos de contabilidade:** explicar sem jargão e acrescentar ao Glossário do Notion.
- **Comandos** (Node 24, pelo `.nvmrc`: `nvm use`; pnpm pelo `packageManager`, com `corepack enable pnpm`):

  | Comando | O que faz |
  |---|---|
  | `pnpm install` | Instala as dependências e liga os hooks de git (Lefthook). |
  | `pnpm lint` | ESLint em todo o monorepo, com as fronteiras entre pacotes e áreas (`eslint.config.mjs`). |
  | `pnpm format` / `pnpm format:check` | Prettier no código e na configuração (o Markdown fica de fora). |
  | `pnpm typecheck` | `tsc --noEmit` em cada pacote e no `vitest.config.ts` da raiz. |
  | `pnpm test` | Vitest da raiz (`vitest.config.ts`), com cada pacote como projeto. Só um pacote: `pnpm test --project @bate-certo/<pacote>` (com a configuração da raiz). |
  | PostgreSQL 15 (desenvolvimento) | `brew install postgresql@15 && brew services start postgresql@15`. Os testes do `apps/api` precisam dele e criam uma base própria em cada corrida (apagada no fim). Sem PostgreSQL, o arranque dos testes falha com esta indicação. Por omissão ligam a `postgres://localhost:5432/postgres` como superutilizador; noutra instalação, define `BATE_CERTO_PG_SUPERUTILIZADOR` com o URL de um superutilizador. |
  | `pnpm --filter @bate-certo/api gerar-migracao` / `... migrar` | Gera a migração a partir do esquema / aplica as migrações. O `migrar` usa a ligação do administrador em `BATE_CERTO_PG_ADMIN`. |
  | `pnpm --filter @bate-certo/api start` | Compila a API com o Vite (`dist/`) e arranca o servidor. Lê a configuração das variáveis de ambiente: `BATE_CERTO_PG_APP` (URL do utilizador `bate_certo_app`, obrigatória), `BATE_CERTO_PORTA` (3000), `BATE_CERTO_ENDERECO` (127.0.0.1), `BATE_CERTO_LOG_NIVEL` (`info`; os níveis do pino, `silent` não escreve), `BATE_CERTO_LOG_FICHEIRO` (`logs/api.log`, relativo à pasta de onde corre) e `BATE_CERTO_WEB_PASTA` (`../web/dist`, a web compilada, relativa à pasta de onde corre). As rotas ficam em `/api/…`; fora de `/api`, serve os ficheiros da web e o `index.html` (#164). Os logs técnicos nunca levam dados de clientes: identificadores, sim; NIFs, IBANs, nomes, descritivos e valores, não (ADR-004, secção 4; `apps/api/src/modules/logs/`). |
  | `pnpm --filter @bate-certo/api criar-admin --gabinete "<nome>" --nome "<nome>" --utilizador <nome>` | Cria o primeiro administrador de uma instalação (e o gabinete, se ainda não existir; sem gabinete, o `--gabinete` é obrigatório), com password temporária, e deixa-o no registo do gabinete. Recusa se já houver um administrador ativo. A password temporária lê-se do stdin, numa linha (nunca dos argumentos), e a ligação do administrador da base de dados lê-se de `BATE_CERTO_PG_ADMIN`. Sai com 0 (criado), 1 (recusado), 2 (uso errado) ou 3 (erro da base de dados, só com o código). |
  | `pnpm --filter @bate-certo/api gerar-api-client` | Gera o documento OpenAPI da API e os tipos do `packages/api-client` (`openapi.json` e `src/esquema.gen.ts`). Corre-se depois de mudar uma rota ou um contrato: um teste do `apps/api` falha se estiverem desatualizados. |
  | `pnpm test:cobertura` | Os testes com cobertura: resumo no terminal e `coverage/lcov.info`. Para ver as linhas alteradas como o CI: `pip install diff-cover==11.0.5`, `git fetch origin main` e `diff-cover coverage/lcov.info --compare-branch=origin/main`. |
  | `pnpm test:lento` | Só os testes lentos, os ficheiros `*.lento.test.*` (por exemplo, o OCR de ponta a ponta); um só: `pnpm test:lento <ficheiro>`. O `pnpm test`, o `pnpm test:cobertura` e o `test` de cada pacote deixam-nos de fora; correm todas as noites sobre o `main` e à mão, no workflow `testes-lentos.yml` (#181), e não nos PRs. Como a cobertura dos PRs não os conta, o código que um teste lento exercita precisa também de testes rápidos. O do OCR (#83) precisa do modelo de português, fora do repositório: `BATE_CERTO_PASTA_MODELO_OCR` com a pasta do `por.traineddata.gz` (por 4.0.0 best_int, o do pacote npm `@tesseract.js-data/por`); sem ele, o teste falha a dizer o que falta. |
  | `pnpm --filter @bate-certo/web dev` / `... build` | A web (React + Vite, `apps/web`): o servidor de desenvolvimento, que passa os pedidos de `/api` para a API na porta 3000, ou a compilação para `apps/web/dist`, que a API serve. Componentes novos do shadcn/ui: `pnpm dlx shadcn@latest add <componente>` em `apps/web`. |
  | `pnpm test:e2e` | Os testes ponta a ponta da web (Playwright, `apps/web/e2e/*.e2e.ts`): compila a web, arranca a API na porta 3100 e corre em Chromium, Firefox e WebKit, com a verificação de acessibilidade (axe). Os browsers instalam-se uma vez: `pnpm --filter @bate-certo/web exec playwright install`. Correm no CI, no job `Ponta a ponta`. |
  | `pnpm verificar:dados-reais` | Falha com um NIF ou IBAN de dígito de controlo válido. Os fictícios autorizados ficam em `scripts/dados-ficticios.txt`. |

  Depois de cada edição feita pelo Claude Code, um hook (`.claude/hooks/formatar-e-lint.mjs`, ligado em `.claude/settings.json`) formata o ficheiro e corre o ESLint; os erros voltam logo ao Claude. Para a documentação atual das bibliotecas, o Claude usa o MCP **context7** (configurado no utilizador, fora do repositório), sem dados de clientes nas perguntas.

  O CI (`.github/workflows/ci.yml`) corre o lint, a formatação, os tipos e os testes em Linux e Windows (instala um PostgreSQL 15 para os testes do `apps/api`, com passwords ao acaso e mascaradas; sem os testes lentos), os testes ponta a ponta da web (só em Linux), o check de dados reais, o `pnpm audit` e a cobertura: pelo menos 80% das linhas alteradas (ADR-005), com um comentário fixo no PR.
- **Código portado da app Gabinete** (a app interna do gabinete, `docs/origem-app-gabinete.md`): a regra da app porta-se como está, como provisória (⚠️), menos os erros encontrados, o que contraria o modelo de domínio e o que contraria o ADR-004. **Regista-se sempre a origem:**
  - no ticket, na secção `## Origem` (ficheiros e funções da app, versão);
  - no código, num comentário no topo do ficheiro: `// Portado da app Gabinete 1.10.30: app/parser.js (parseNum). Mudanças: …`;
  - numa linha em `docs/origem-app-gabinete.md`, começada pelo caminho do ficheiro e no seu lugar por ordem alfabética (os exports dos `index.ts` também; um teste confere-o, para dois PRs abertos não mexerem na mesma zona);
  - no `docs/modelo-dominio.md`, se a regra for de negócio (marcada ⚠️ e com a origem).

  O inventário e o código da app (só código, sem dados) estão fora do repositório, nas pastas privadas `../inventario-gabinete-1.10.30/` e `../app-gabinete-1.10.30/`. Os testes da app podem ter dados reais escritos à mão: nunca se copiam.
- **Pacotes:** `apps/api`, `apps/web` e `packages/*` (ADR-001, secção 1), mais `scripts/` (ferramentas do repositório). Um pacote importa outro pelo nome (`@bate-certo/…`, declarado com `workspace:*`) e só pelo `src/index.ts`. O que cada um pode importar está no `eslint.config.mjs` e nos testes em `scripts/src/fronteiras.test.ts`.
