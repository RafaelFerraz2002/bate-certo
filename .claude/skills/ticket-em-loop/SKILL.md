---
name: ticket-em-loop
description: Uma volta do loop do Bate Certo — trata dos PRs do loop (CI vermelho, comentários do CodeRabbit, conflitos) e põe agentes a fazer os próximos tickets com a etiqueta `loop`, cada um até ao PR. Usar com `/loop /ticket-em-loop` numa sessão própria, ou quando o dono disser /ticket-em-loop.
---

# /ticket-em-loop

Cada chamada é **uma volta**. O loop adianta trabalho; **o merge é sempre do dono**. Antes de tudo, lê o `CLAUDE.md` e o `.claude/projeto.md`. Se o campo `loop:` disser `nenhum`, para e diz porquê.

## O que nunca se faz

- Merge, aprovar PRs, push para o `main`, force push, apagar branches que não são do loop.
- Mudar ADRs com `Estado: Aceite`, o ruleset, as definições do repositório, segredos ou os workflows do CI (a não ser que o ticket o peça).
- Usar dados reais de clientes do gabinete (CLAUDE.md, "Regras que não se quebram"). Os dados de teste são fictícios.
- Escrever no Primavera, no Portal das Finanças ou em qualquer serviço do gabinete.
- Inventar uma decisão do dono ou do gabinete: se o ticket precisar de uma, para (passo 3).

## Passos de cada volta

### 1. Preparar
```sh
git -C <repo> fetch -q && gh pr list -R RafaelFerraz2002/bate-certo --label loop --state open --json number,headRefName,mergeStateStatus
```
Os PRs do loop levam a etiqueta `loop`. Conta-os: são os **PRs à espera do dono**.

### 2. Primeiro, os PRs do loop que já existem
Para cada PR aberto com a etiqueta `loop`, pela ordem do número:
- **CI vermelho:** abre o log, corrige no branch do PR (sempre com um teste que mostra a falha, se for código) e faz push. Ao fim de **3 tentativas** sem ficar verde, comenta no PR o que falha, põe a etiqueta `dono` e não voltes a mexer nele.
- **Conversas do CodeRabbit por resolver:** verifica cada achado contra o código. Se for válido, corrige; se não for, responde com o porquê. Depois resolve a conversa (o ruleset exige-o). Um achado que peça mudar um ADR aceite **não se corrige mudando o ADR**: procura a saída que cumpre o ADR, ou comenta e põe `dono`.
- **Conflito com o `main`:** faz merge do `main` no branch (nunca rebase com force push), corre o `verificar:` do `.claude/projeto.md` e faz push.

### 3. Escolher tickets novos
Só se houver menos de **3 PRs do loop à espera do dono**. Escolhe até `3 − PRs abertos` tickets, no máximo **2 por volta**, que cumpram tudo:
- abertos, com a etiqueta `loop`, sem a etiqueta `dono`, sem PR nem branch aberto;
- todas as dependências (`Depende de #NN` nas Notas) fechadas;
- sem ❓ por resolver nas Decisões.

Ordem: milestone mais baixo, depois `a-seguir`, depois o número mais baixo. Passa cada um para `Pronto` (se estava em `Backlog` só pelas dependências) e logo para `Em curso`.

### 4. Um agente por ticket
Lança um agente por ticket, em paralelo, cada um com `isolation: "worktree"`, com este encargo (preenche o número):

> Fazes o ticket #NN do Bate Certo até ao PR, sozinho. Lê o `CLAUDE.md`, os ADRs que o ticket cita, o `docs/modelo-dominio.md` e o ticket (`gh issue view NN -R RafaelFerraz2002/bate-certo`). Branch `tipo/#NN-descricao` a partir do `main`. Testes primeiro (superpowers:test-driven-development); dados só fictícios; dinheiro em `Cents`. Se o ticket tiver a secção **Origem**, lê o inventário em `../inventario-gabinete-1.10.30/` e o código da app em `../app-gabinete-1.10.30/` (pastas privadas ao lado do repositório; só código, sem dados — e os ficheiros de teste da app podem ter dados reais escritos à mão: nunca os copies); regista a origem como diz o `CLAUDE.md` (Convenções, "Código portado da app Gabinete"). Para a API de uma biblioteca (NestJS, Drizzle, Vitest, React…), consulta a documentação atual pelo MCP context7 em vez de confiar na memória; nunca ponhas dados de clientes nessas perguntas. Corre o `verificar:` do `.claude/projeto.md` até ficar verde. Depois corre o `/simplify` sobre o que escreveste e volta a correr o `verificar:`. Antes do PR, pede uma revisão independente (um agente novo com superpowers:requesting-code-review) e corrige o que for Critical ou Important. Abre o PR com `Closes #NN`, a etiqueta `loop` e a descrição do `CLAUDE.md`; pede o review do CodeRabbit; passa o ticket para `Em revisão`. **Se precisares de uma decisão que o ticket, os ADRs e o modelo não dão:** não inventes — comenta a pergunta no ticket, põe a etiqueta `dono`, passa-o para `Backlog`, apaga o teu branch local e para. Nunca faças merge.

### 5. Fechar a volta
Responde com uma tabela curta: PRs tratados (o que se fez), tickets começados, tickets parados com `dono` (e a pergunta). Com `/loop` sem intervalo:
- havia trabalho → próxima volta daqui a **20 minutos**;
- 3 PRs à espera do dono ou nada para fazer → **60 minutos**;
- nada elegível e nenhum PR do loop aberto durante duas voltas seguidas → para o loop e diz ao dono.
