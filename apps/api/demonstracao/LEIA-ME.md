# Ficheiros de demonstração e guião da demo ao gabinete

Uma empresa inventada, a **Sabores da Serra Exemplo, Lda** (uma padaria), com a contabilidade de
2026 e os extratos da sua conta à ordem no **Banco Fictício de Exemplo**. Tudo é fictício (ADR-004):
a empresa, os clientes e fornecedores, as moradas, os valores, o banco e o código do banco no IBAN
(9999). Os PDF dizem no cabeçalho que são documentos fictícios para demonstração.

| Ficheiro | O que é |
|---|---|
| `saft-2026.xml` | O SAF-T de contabilidade de 2026, exportado a 12/12/2026 (lançamentos até 11/12). O SAF-T é o ficheiro que o programa de contabilidade (o Primavera, no gabinete) exporta com o plano de contas e todos os lançamentos do ano. |
| `extrato-2026-11.pdf` | O extrato de novembro, em PDF com texto (como os que se descarregam do homebanking). |
| `extrato-2026-11-mt940.txt` | O mesmo extrato de novembro, em MT940, o formato de texto dos bancos que o Primavera importa. |
| `extrato-2026-10-digitalizado.pdf` | O extrato de outubro, impresso e digitalizado: uma imagem, sem texto. Só se lê por OCR (reconhecimento do texto na imagem). |
| `exemplo.json` | A lista dos ficheiros para a API (a forma do `exemplo.ts` do módulo `demonstracao`): o campo do pedido de cada um (`saft` ou `extratos`), os que o botão "Usar o exemplo" carrega (`usarNoExemplo`) e a data de referência. Não diz a conta, para o exemplo mostrar a conta sugerida. |
| `gerador/gerar.py` | O gerador: escreve os quatro ficheiros, sempre iguais. Ver "Como se regeneram". |

A conta bancária na contabilidade é a **12101** ("Banco Fictício de Exemplo c/ 1234567890"). Há uma
segunda, a 12102, de outro banco, só para a sugestão da conta ter por onde escolher.

## Antes da demo

```sh
pnpm install
pnpm --filter @bate-certo/web build
BATE_CERTO_DEMONSTRACAO=1 BATE_CERTO_PG_APP=postgres://… pnpm --filter @bate-certo/api start
# abrir http://127.0.0.1:3000/demonstracao
```

Para o passo 3 (o extrato digitalizado), o OCR precisa do modelo de português no computador
(`BATE_CERTO_PASTA_MODELO_OCR`, ver o `CLAUDE.md`). Ensaiar uma vez antes: o OCR da página leva uns
3 segundos.

⚠️ Enquanto os NIF e o IBAN fictícios não estiverem autorizados em `scripts/dados-ficticios.txt`, os
ficheiros saem com o dígito de controlo errado (como os do gerador de dados fictícios). Na demo
isso aparece como um aviso "O dígito de controlo do IBAN lido não bate" e, no SAF-T, como 10 NIF
inválidos. Depois da autorização, regeneram-se com `--numeros-validos` e os avisos desaparecem.

## O guião

### 1. Usar o exemplo (SAF-T + extrato de novembro em PDF)

Carregar no botão "Usar o exemplo", ou carregar à mão `saft-2026.xml` e `extrato-2026-11.pdf`.
Data de referência: 30/11/2026 (o fim do extrato).

1. **A conta.** O Bate Certo escolhe sozinho a conta 12101: o número da conta que está na descrição
   da 12101 aparece no IBAN do extrato. A 12102 fica com 0 pontos.
2. **O extrato lido.** 17 movimentos, de 02/11 a 30/11, saldo inicial 28 778,83 € e final
   25 479,84 €. Os saldos batem linha a linha.
3. **O mapa de reconciliação** (a comparação, a uma data, entre o saldo do banco e o da conta 12
   na contabilidade, com o que explica a diferença):

   | | Valor |
   |---|---:|
   | Saldo do banco a 30/11 | 25 479,84 € |
   | \+ Entradas na contabilidade que o banco ainda não mostra | 0,00 € |
   | − Saídas na contabilidade que o banco ainda não mostra | 4 045,79 € |
   | − Entradas no banco por lançar na contabilidade | 972,60 € |
   | \+ Saídas no banco por lançar na contabilidade | 1 262,91 € |
   | = Saldo calculado | 21 724,36 € |
   | Saldo da conta 12101 a 30/11 | 21 724,36 € |
   | **Diferença** | **0,00 €** |

   A diferença é zero: tudo o que separa o banco da contabilidade está explicado por um pendente (um
   movimento que só está de um dos lados). Os 9 pendentes estão abaixo.
4. **O que bateu certo.** 12 emparelhamentos um a um (um movimento com o lançamento do mesmo valor;
   um deles é o cheque de outubro, caso B) e um pagamento agrupado (caso A).
5. **Os pendentes**, um caso de cada vez (a tabela de baixo).
6. **Descarregar o MT940.** Como o extrato veio em PDF, o Bate Certo escreve o MT940 para importar
   no Primavera. Comparar com `extrato-2026-11-mt940.txt`: são os mesmos movimentos.

### 2. O mesmo com o MT940

Carregar `saft-2026.xml` e `extrato-2026-11-mt940.txt`. O resultado é o mesmo do passo 1 (o mesmo
extrato, noutro formato), sem MT940 para descarregar.

### 3. Juntar o extrato de outubro digitalizado

Carregar `saft-2026.xml`, `extrato-2026-10-digitalizado.pdf` e `extrato-2026-11.pdf`. Mostra:

- o OCR: o extrato de outubro lê-se a partir da imagem (13 movimentos, saldos de 31 370,78 € a
  28 778,83 €, todos certos). Os descritivos podem sair com pequenas imperfeições (um traço no início,
  palavras coladas), como numa digitalização verdadeira;
- dois extratos seguidos: o saldo final de outubro é o inicial de novembro;
- o cheque de outubro (caso B) passa a estar emparelhado dentro do período (25 emparelhamentos um a
  um e o pagamento agrupado). O mapa a 30/11 é o mesmo;
- o MT940 para descarregar é só o de outubro (o de novembro veio em MT940).

## Os casos feitos de propósito

| Caso | No banco | Na contabilidade (conta 12101) | O que o Bate Certo mostra | O que o gabinete faria |
|---|---|---|---|---|
| A. Pagamento agrupado | 10/11, uma transferência de 3 470,40 € (lote de fornecedores) | 10/11, três pagamentos: 1 230,00 € (Farinhas do Norte), 1 615,90 € (Moagem) e 624,50 € (Embalagens) | Um emparelhamento "vários para um": um movimento com três linhas | Nada: está certo |
| B. Cheque do mês anterior | 06/11, cheque n.º 0000123, 850,00 € | 28/10, o cheque passado | Só com novembro: "pendente do período anterior, movimentado no banco em 06/11/2026". Com outubro e novembro: emparelhado | Nada: o cheque foi descontado |
| C. Cheque por descontar | Ainda não aparece | 25/11, cheque n.º 0000131, 2 150,00 € | Pendente da contabilidade | Esperar: o fornecedor ainda não o depositou |
| D. Dígitos trocados | 13/11, pagamento à Moagem, 1 254,80 € | 13/11, 1 245,80 € | Dois pendentes e a sugestão "Valores próximos: banco 1 254,80 € × contabilidade 1 245,80 € (diferença 9,00 €) — parecem dígitos trocados." | Corrigir o lançamento para 1 254,80 € |
| E. Sinal trocado | 17/11, recebimento do Hotel Miradouro, +560,00 € | 17/11, lançado como pagamento: −560,00 € | Dois pendentes e a sugestão "Mesmo valor (560,00 €) mas em sentido contrário — o lançamento pode estar a débito/crédito trocado." | Trocar o débito e o crédito do lançamento |
| F. Lançamento duplicado | 19/11, débito direto das Telecomunicações, 89,99 € | 19/11 e 20/11, o mesmo débito direto lançado duas vezes | O de 19/11 emparelhado; o de 20/11 pendente, com a sugestão "Pode estar lançado em duplicado: existe outro lançamento de 89,99 € em 19/11/2026 já conferido com o banco." | Anular o lançamento de 20/11 |
| G. Lançado mais tarde | 28/11, vendas TPA de 27/11, +412,60 € | Lançadas só a 02/12 | Pendente do banco a 30/11, com a nota "lançado na contabilidade em 02/12/2026" | Nada: já está lançado em dezembro |
| H. Comissão por lançar | 30/11, comissão de manutenção 7,80 € e imposto do selo 0,31 € | Não estão | Dois pendentes do banco, sem nota nem sugestão | Lançar a comissão e o selo |

O caso F e o pagamento agrupado dependem de a demonstração aceitar os pares e os grupos prováveis
sem uma pessoa os confirmar (a API da demonstração faz assim, como a app; fora da demo, o R2 pede a
confirmação de uma pessoa): o movimento de 89,99 € tem dois lançamentos candidatos e fica com o do
mesmo dia.

Conferido a 16/12/2026 com a API da demonstração (branch da parte 1): os passos 1 e 3 dão este mapa,
estes pendentes e estas sugestões.

Os outros movimentos de outubro e novembro emparelham um a um, com o lançamento do mesmo valor,
no mesmo dia ou com poucos dias de diferença. Nenhum valor da conta 12101 se repete no ano, menos o
caso F, para não haver pares por acaso.

## O resto da contabilidade

Para o SAF-T ser coerente (as verificações do SAF-T passam todas, menos a dos NIF enquanto os
números não forem autorizados): de janeiro a setembro há recebimentos de quatro clientes, pagamentos
a seis fornecedores, vendas por TPA, ordenados e Segurança Social, com as faturas de venda e de
compra antes de cada recebimento e pagamento. O plano de contas é simplificado: os saldos de
abertura são só os dos bancos (do outro lado, os resultados transitados) e só as contas 12, 21 e 22
levam o código de taxonomia.

## Como se regeneram

```sh
pip install reportlab pillow   # e o pdftoppm: brew install poppler
python3 apps/api/demonstracao/gerador/gerar.py                    # dígitos de controlo errados
python3 apps/api/demonstracao/gerador/gerar.py --numeros-validos  # só com a autorização do dono
```

O gerador escreve sempre os mesmos ficheiros (a semente é fixa) e confere que nenhum valor da conta
12101 se repete por acaso. Com `--numeros-validos`, escreve no fim os NIF e o IBAN para juntar a
`scripts/dados-ficticios.txt`. Os NIF começam por 599 (os de empresas ainda não chegaram aí) e o IBAN
é do banco 9999: números que não devem ser de ninguém. O teste
`apps/api/testes/ficheiros-da-demonstracao.test.ts` confere os ficheiros com os leitores do Bate
Certo e os números deste guião.
