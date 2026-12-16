# Demonstração ao gabinete (dezembro de 2026)

Branch de demonstração, decidido pelo dono a 2026-12-15: o trabalho da demo junta-se neste branch
**sem review do CodeRabbit e sem merge no `main`**. Depois da demo, cada parte entra no `main` pelo
fluxo normal (ticket, PR, CodeRabbit, merge do dono). Só dados fictícios (ADR-004).

O branch de integração é `claude/project-thread-xgfy42` (a thread "Estimar quando mostrar o produto
ao gabinete"). Cada thread trabalha no seu branch, a partir deste, e avisa quando tiver a sua parte
pronta; a integração faz o merge.

## O que se mostra

Um ecrã sem login: carregar um SAF-T e um extrato (MT940 ou PDF com texto), ou usar o exemplo já
carregado, e ver a reconciliação bancária a uma data:

- o extrato lido, com os avisos (saldos que não batem, IBAN, movimentos repetidos);
- o mapa de reconciliação (R10): saldo do banco, saldo da conta 12, pendentes de cada lado,
  diferença;
- os movimentos que bateram certo (1:1 e vários-para-um);
- os pendentes, com a nota (R11) e as sugestões (sinal trocado, valor próximo, duplicado);
- descarregar o MT940 para importar no Primavera, quando o extrato veio em PDF.

Se der tempo, também um extrato digitalizado, lido pelo OCR (#83, já no branch de integração pelo PR #188).

Fica de fora: login e guardar na base de dados.

## O contrato

`packages/contratos/src/demonstracao.ts`: as rotas, os campos do pedido, a resposta e os erros. As
partes trabalham contra ele em paralelo. Uma mudança ao contrato combina-se com a integração.

## As partes

| Parte | Onde | O que entrega |
|---|---|---|
| 1. API | `apps/api/src/modules/demonstracao/` | As rotas do contrato, ligadas só com `BATE_CERTO_DEMONSTRACAO=1`. Lê o SAF-T (XML ou ZIP), os extratos (MT940 e, com a parte 3, PDF), escolhe a conta 12 (pedida ou sugerida para o IBAN), junta os extratos, emparelha (1:1 e vários-para-um), classifica os pendentes, faz o mapa, a diferença de abertura e as sugestões, e escreve o MT940 dos extratos em PDF. Nada se guarda nem vai para os logs além de identificadores. |
| 2. Web | `apps/web/src/paginas/` | O ecrã de carregar (com o botão "Usar o exemplo") e o da reconciliação: resumo do mapa, extratos e avisos, emparelhados, pendentes com notas e sugestões, descarregar o MT940. Valores em euros à portuguesa. Enquanto a API não chega, usa uma resposta de exemplo que cumpre o contrato. |
| 3. PDF com texto e OCR | `packages/ficheiros/src/extratos/` (#82, #83) | Já feito pelo loop no PR #188 e juntado ao branch de integração (d5afa3b). O PR segue para o `main` pelo fluxo normal; a integração volta a juntá-lo se mudar. |
| 4. Ficheiros de demonstração | `apps/api/demonstracao/` | Um SAF-T de contabilidade em XML, um extrato em MT940 e o mesmo extrato em PDF com texto, de uma empresa fictícia, coerentes entre si, com casos feitos de propósito (comissão por lançar, cheque por descontar, pagamento agrupado, dígitos trocados, sinal trocado, lançamento duplicado). Um `LEIA-ME.md` diz o que cada caso mostra, e serve de guião da demo. |

## Como se corre (no portátil do dono)

```sh
pnpm install
pnpm --filter @bate-certo/web build
BATE_CERTO_DEMONSTRACAO=1 BATE_CERTO_PG_APP=postgres://… pnpm --filter @bate-certo/api start
# abrir http://127.0.0.1:3000/demonstracao
```
