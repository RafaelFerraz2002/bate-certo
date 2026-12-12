---
name: novo-ticket
description: Cria um ticket do Bate Certo no GitHub pelo template, com labels, milestone, épico, Project e Status, e diz o nome do branch. Usar quando for preciso criar um ou vários tickets (por exemplo, ao partir um épico) ou quando o dono disser /novo-ticket.
---

# /novo-ticket

Cria tickets no repositório `RafaelFerraz2002/bate-certo` sempre da mesma forma. Todo o trabalho nasce de um ticket (`CLAUDE.md`, regra 1).

## O que pedir ou deduzir

Para cada ticket é preciso:

| Campo | Exemplo | Notas |
|---|---|---|
| Título | `Pacote dinheiro: cêntimos e leitura de valores` | Em português, curto, sem prefixo de tipo. |
| Tipo | `feat`, `fix`, `chore`, `docs`, `spike` | Dá a label e o prefixo do branch. |
| Módulo | `plataforma`, `bancaria`, `terceiros`, `efatura` | Dá a label `mod:*`. |
| Milestone | `M1 Fundação` | Pela fase do trabalho (`gh api repos/RafaelFerraz2002/bate-certo/milestones`). |
| Épico | `#16` | O épico a que pertence. |
| Conteúdo | Contexto, Requisitos, Decisões, Critérios de aceitação, Fora de âmbito, Notas | As secções do template `.github/ISSUE_TEMPLATE/ticket.md`. |

Se faltar alguma coisa que mude o que se constrói, pergunta ao dono. O resto deduz-se da conversa, dos ADRs e do modelo de domínio.

## Passos

1. **Ver se já existe:** `gh issue list -R RafaelFerraz2002/bate-certo --state all --search "<palavras do título>"`. Se existir, não dupliques: diz qual é.
2. **Escrever o corpo** num ficheiro temporário, com **todas** as secções do template e sem os comentários HTML:
   - **Requisitos:** IDs da base Requisitos do Notion (`CB-`, `CT-`, `EF-`, `GL-`), ou `—`.
   - **Decisões:** o que já está decidido, com a origem (ADR, regra R do modelo de domínio, conversa com o dono e a data), e o que fica em aberto, marcado com ❓.
   - **Critérios de aceitação:** caixas `- [ ]` verificáveis, incluindo os testes que o ADR-005 (secção 6) exige para o tipo de mudança.
   - **Origem:** só se o ticket portar lógica da app Gabinete (ficheiros, funções, versão, o que muda, regras provisórias). Ver `CLAUDE.md`, Convenções.
   - **Notas:** `Épico: #NN` e as dependências (`Depende de #NN`, uma por número: o loop lê-as).
   - **Nunca dados reais** de clientes do gabinete: só fictícios ou da empresa de demonstração.
3. **Criar:**
   ```sh
   gh issue create -R RafaelFerraz2002/bate-certo --title "<título>" --body-file <ficheiro> \
     --label <feature|bug|chore|docs|spike> --label mod:<módulo> --milestone "<milestone>"
   ```
   Não pôr labels `estado:*`: um workflow copia-as do Status do Project.
   Acrescentar `--label origem:gabinete` se portar lógica da app Gabinete, e `--label loop` se o ticket puder ser feito pelo loop até ao PR (sem ❓ que travem o código).
4. **Project e Status:**
   ```sh
   gh project item-add 4 --owner RafaelFerraz2002 --url <url-do-issue>
   gh project item-edit 4 --owner RafaelFerraz2002 --url <url-do-issue> --field Status --value "<Pronto|Backlog>"
   ```
   **Pronto** só se não houver decisões em aberto (❓) nem dependências por fechar. Caso contrário, **Backlog**.
5. **Ligar ao épico como sub-issue** (#125): o GitHub conta o progresso sozinho e o Project mostra o épico-pai. Não se acrescentam linhas ao corpo do épico.
   ```sh
   ID=$(gh api repos/RafaelFerraz2002/bate-certo/issues/<NN> --jq .id)
   gh api -X POST repos/RafaelFerraz2002/bate-certo/issues/<épico>/sub_issues -F sub_issue_id="$ID"
   ```
6. **`a-seguir`:** não mexer, a não ser que o dono peça ou que se esteja a rever a etiqueta (`CLAUDE.md`, regra 9).
7. **Dizer ao dono:** o link do ticket, o Status e o nome do branch, `tipo/#NN-descricao-curta` (ex.: `feat/#52-pacote-dinheiro`). O branch só se cria quando o ticket começa.

Vários tickets de uma vez (partir um épico): faz os passos 1 a 5 para cada um e, no fim, mostra uma tabela com número, título, Status e dependências.
