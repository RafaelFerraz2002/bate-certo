# Modelo de domínio das conciliações

- **Estado:** Rascunho. Parte do questionário ao gabinete (#4) e dos spikes (#5, #6). Atualizado a 2026-11-17 com as respostas do gabinete (#7) e o que se aprendeu com a app interna do gabinete (#28). Passa a **Aceite** com os requisitos validados (#8).
- **Tickets:** #9, #28 (épico #1)
- **Requisitos:** CB-01 a CB-06, CT-01 a CT-03, EF-01 a EF-03, GL-01 a GL-09

Marcas: ✅ confirmado pelo gabinete ou decidido com o utilizador · ⚠️ deduzido, por validar · ❓ em aberto.

Há um espelho desta página no Notion, na página principal do Bate Certo ("Modelo de domínio"). **A versão que vale é esta.** Uma mudança entra por PR e depois copia-se para o Notion.

## 1. Para que serve

- Dá nomes comuns às coisas: o que é um movimento, um emparelhamento, um pendente.
- Dá um identificador a cada regra de negócio (R1, R2…). Os testes levam esse identificador no nome (ADR-005, secção 5), e assim sabe-se que testes provam cada regra.
- É a base do ADR-001 (a lógica de negócio fica separada da base de dados e da interface), do ADR-003 (separação dos dados) e do ADR-004 (que dados se guardam).

Não é o esquema da base de dados. Esse faz-se na fundação (E1, #16), a partir daqui.

## 2. O fluxo

### Como o gabinete trabalha hoje ✅

1. O cliente entrega os extratos em PDF (alguns digitalizados) ou, num banco, por carta.
2. A app interna do gabinete converte cada PDF num ficheiro MT940.
3. O gabinete importa o MT940 no Primavera (Caixas e Bancos → Reconciliação Bancária). A **conciliação automática** do Primavera junta os pares e mostra as faltas.
4. As colaboradoras lançam as faltas à mão na contabilidade (comissões, prestações, TPA), voltam à reconciliação, atualizam e conciliam.

O trabalho manual está no passo 4. Hoje não importam lançamentos por ficheiro, e nenhum programa os gera (resposta da sessão #7).

### Onde entra o Bate Certo

```mermaid
flowchart LR
  SAFT[SAF-T de contabilidade] --> IMP[Importação]
  EXT[Extrato bancário<br/>em MT940] --> IMP
  TPAX[Extrato de fecho de TPA] -.-> IMP
  EF[Ficheiro do e-Fatura] -.-> IMP
  IMP --> NORM[Movimentos e lançamentos normalizados]
  NORM --> EMP[Emparelhamento<br/>pares sem dúvida juntam-se sozinhos]
  EMP --> REV[Faltas<br/>uma pessoa revê e aceita]
  REV --> TXT[Ficheiro de lançamentos propostos]
  REV --> FALTA[Lista de documentos em falta]
  TXT --> PRI[Primavera<br/>o gabinete importa]
  PRI -.->|SAF-T seguinte| SAFT
  FALTA --> CLI[Cliente do gabinete<br/>por email]
```

1. **Entradas:**
   - o SAF-T de contabilidade, exportado do Primavera, com os lançamentos e o plano de contas ✅;
   - os extratos bancários em MT940, o ficheiro que a app interna já gera ⚠️ (proposta: assim o Bate Certo não precisa de ler PDF);
   - o extrato de fecho de TPA, que alguns bancos dão, para encontrar as comissões dos TPA ⚠️;
   - o ficheiro exportado do e-Fatura, carregado à mão ⚠️ (proposta, por debater no #15).
2. **Normalizar:** cada fonte é convertida no mesmo formato interno: valores em cêntimos, datas e conta.
3. **Emparelhar:** o sistema junta os pares sem dúvida e propõe os outros, por níveis (R2, R6). Corre por trás.
4. **Rever as faltas:** o ecrã principal mostra **o que ficou sem par e o lançamento proposto para cada falta** ✅ (decidido a 2026-11-16). Uma pessoa aceita, corrige ou rejeita (R2). O que fica sem par passa a pendente, com uma causa (R11). A vista completa da conciliação, para gabinetes que não usam a conciliação automática do Primavera, fica para mais tarde.
5. **Saídas:** um ficheiro com os lançamentos propostos e aceites, para importar no Primavera (GL-03) ❓, e a lista de documentos em falta por cliente (GL-04) ✅.
6. **Regresso:** o gabinete importa o ficheiro no Primavera e concilia no Primavera, como hoje. No SAF-T seguinte, esses lançamentos voltam a entrar e ligam-se às propostas que os originaram (R14).

O Bate Certo **nunca escreve no Primavera** (R1): é o gabinete que importa o ficheiro.

❓ **O maior risco:** ainda não se sabe se o Primavera do gabinete importa lançamentos, em que formato, e se os lançamentos importados aparecem na reconciliação bancária para se conciliarem. Testa-se na empresa de demonstração antes de construir (#29).

## 3. Entidades

```mermaid
erDiagram
  GABINETE ||--o{ UTILIZADOR : tem
  GABINETE ||--o{ EMPRESA : acompanha
  GABINETE ||--o{ REGRA_CLASSIFICACAO : define
  EMPRESA ||--o{ CONTA_BANCARIA : tem
  EMPRESA ||--o{ REGRA_CLASSIFICACAO : "muda as suas"
  EMPRESA ||--o{ IMPORTACAO : recebe
  EMPRESA ||--o{ EXPORTACAO : recebe
  CONTA_BANCARIA ||--o{ PERIODO : "trabalha-se por mês"
  CONTA_BANCARIA ||--o{ MOVIMENTO : tem
  IMPORTACAO ||--o{ MOVIMENTO : cria
  IMPORTACAO ||--o{ LANCAMENTO : cria
  LANCAMENTO ||--|{ LINHA_LANCAMENTO : tem
  PERIODO ||--o{ EMPARELHAMENTO : "aceite em"
  EMPARELHAMENTO }o--o{ MOVIMENTO : liga
  EMPARELHAMENTO }o--o{ LINHA_LANCAMENTO : liga
  EMPARELHAMENTO |o--o| PROPOSTA_LANCAMENTO : "a diferença gera"
  MOVIMENTO ||--o| PENDENTE : "pode ficar"
  LINHA_LANCAMENTO ||--o| PENDENTE : "pode ficar"
  PROPOSTA_LANCAMENTO |o--o{ PENDENTE : resolve
  PENDENTE ||--o| DOCUMENTO_EM_FALTA : gera
  PROPOSTA_LANCAMENTO }o--o{ EXPORTACAO : "sai em"
  PROPOSTA_LANCAMENTO |o--o| LANCAMENTO : "confirmada por"
```

- Um movimento pode ter vários emparelhamentos ao longo do tempo (os desfeitos ficam no histórico), mas só um **aceite** (R7).
- Um emparelhamento liga movimentos a linhas de lançamento. Pode ter um dos lados vazio quando se anula a si próprio: um movimento e o seu estorno, que somam zero (R6).
- **Todas as entidades pertencem a uma empresa**, direta ou indiretamente, e tudo o que se liga entre si pertence à mesma empresa (R3, R15). O diagrama não mostra todas essas ligações, para se ler melhor.

| Entidade | O que é | O que guarda (principal) | Notas |
|---|---|---|---|
| **Gabinete** | O cliente do Bate Certo: um gabinete de contabilidade. | Nome, utilizadores, empresas. | É a primeira fronteira da separação dos dados (R3). |
| **Utilizador** | Uma pessoa do gabinete: contabilista certificado ou técnico. | Nome, nome de utilizador, papel (administrador ou colaborador, ADR-003), gabinete, empresas a que tem acesso, se está ativo. | Aceita propostas e fecha períodos. Fica registado quem fez o quê (GL-06): por isso desativa-se, nunca se apaga. O nome de utilizador tem letras minúsculas sem acentos, algarismos, pontos e hífenes, de 3 a 32 caracteres, e é único no gabinete ⚠️ (decidido com o dono a 2026-12-12, #166). Previstos 3 a 5 em simultâneo (GL-05) ⚠️. |
| **Empresa** | Um cliente do gabinete, com a sua contabilidade. | NIF, nome, plano de contas (do SAF-T). | Cerca de 45 por gabinete (GL-01) ✅. É a segunda fronteira da separação (R3). |
| **Conta bancária** | Uma conta de uma empresa num banco. | Empresa, banco, IBAN, conta contabilística correspondente (subconta da 12). | 2 a 3 por empresa (CB-02) ⚠️. **Sugerir a conta 12 de um IBAN novo** ⚠️ (como na app interna do gabinete 1.10.30, `app/recengine.js`, `suggestAccount`, e `app/rec_ui.js`, `chooseAcc`; #95, `packages/dominio/src/bancaria/sugerir-conta.ts`): só entram as contas da empresa do extrato (R15) e, entre elas, as da classe 1, se houver. Por esta ordem: a associação já guardada; se só há uma conta, essa; senão, pontuam-se as contas 12: 10 pontos mais o comprimento por cada grupo de 4 algarismos ou mais do nome que está no IBAN, 5 se o nome tem uma palavra do banco (por exemplo, CGD ou CAIXA GERAL) e 4 se o saldo da conta na data de referência é igual ao do banco. A melhor só se escolhe sem perguntar com 5 pontos ou mais e estritamente acima da segunda; senão, pergunta-se. A escolha é do sistema, fica registada como sugestão e pode mudar-se; não muda a contabilidade (não é uma decisão do R2). Os pontos, o limiar e as palavras são provisórios. |
| **Período** | Um mês de trabalho de uma conta bancária. | Conta, mês, estado, quem fechou e quando, a fotografia do fecho (saldo do banco, saldo da contabilidade e pendentes nesse momento) e as reaberturas (quem, quando, motivo). | É a unidade de trabalho (R10). A fotografia não muda depois do fecho. |
| **Importação** | O registo de um ficheiro carregado. | Tipo (SAF-T, extrato, e-Fatura), empresa, conta (nos extratos), quem, quando, impressão digital do ficheiro, intervalo de datas, saldo inicial e final (nos extratos). | Impede importar o mesmo ficheiro duas vezes e permite confirmar a cadeia de saldos (R4). |
| **Movimento** | Uma linha do extrato bancário. | Conta, data, data-valor, valor em cêntimos com sinal, descritivo, referência. | Sinal: positivo é dinheiro que entra, e corresponde a um débito na conta 12. A empresa é a da conta, e a importação tem de ser da mesma empresa e conta. |
| **Lançamento** | Um registo da contabilidade, lido do SAF-T. | Empresa, diário, número do documento, data, linhas. | O Bate Certo só o lê. |
| **Linha de lançamento** | Uma linha de um lançamento. | Conta, lado (débito ou crédito), valor em cêntimos, descrição. | Na bancária, interessam as linhas da conta 12 da conta bancária. |
| **Emparelhamento** | A ligação entre movimentos e linhas de lançamento que representam o mesmo dinheiro. | Empresa, conta, período onde foi aceite, nível (R6), estado, diferença, proposta que explica a diferença, quem aceitou e quando. | O coração do sistema. |
| **Pendente** | Um movimento ou uma linha sem par no fim da revisão. | Empresa, origem, causa (R11), estado. | Pode passar para o mês seguinte. |
| **Regra de classificação** | Uma regra que diz como tratar um tipo de movimento. | Gabinete, empresa (se for uma alteração de uma empresa), padrão do descritivo, conta, diário e, nas despesas, taxa de IVA e percentagem dedutível. | As regras são do gabinete e cada empresa pode mudar as suas (R8). Por exemplo, as comissões de um banco. |
| **Proposta de lançamento** | Um lançamento que o Bate Certo sugere: comissões, encargos, prestações, ou um fecho de TPA. | Empresa, dia do extrato, linhas a débito e a crédito, regra que a originou, pendentes ou emparelhamento que resolve, estado, quem aceitou, lançamento do Primavera que a confirmou. | Débito = crédito (R9). Só sai no ficheiro depois de aceite (R2). Junta os movimentos de um dia do extrato, com uma linha da conta 12 por movimento (R16). |
| **Exportação** | Um ficheiro gerado para importar no Primavera. | Empresa, propostas incluídas, motivo (primeira exportação ou reexportação), quem gerou, quando. | Um ficheiro é sempre de uma só empresa, porque o Primavera importa para uma empresa de cada vez. Formato ❓: o gabinete não importa lançamentos hoje (GL-03, #29). |
| **Documento em falta** | Um item da lista a enviar ao cliente. | Empresa, período, movimento ou fatura de origem, descrição, estado. | Vem do banco e do e-Fatura. Hoje a lista é feita em Word e enviada só por email (GL-04) ✅. |

A conciliação e-Fatura (EF-01) e a de terceiros (CT-01 a CT-03) ainda não estão modeladas. ⚠️ A hipótese é que usem o mesmo emparelhamento: no e-Fatura, um documento comunicado à AT ↔ um lançamento de compra; nos terceiros, uma fatura ↔ um ou mais pagamentos. Modela-se quando se decidir a ordem dos épicos (#15).

**R17. Números de documento nos descritivos** ⚠️ (#66, `packages/dominio/src/comum/numeros-de-documento.ts`): as regras da app interna para tirar os números de documento dos descritivos já estão portadas, como provisórias ⚠️ (`docs/origem-app-gabinete.md`). Num descritivo procuram-se: os números depois de «nº» (um algarismo chega, e uma lista separada por barras, vírgulas, pontos e vírgulas, hífenes ou espaços dá vários: «FT Nº 3141/3142» dá 3141 e 3142); os números das faturas referidas a seguir a um tipo de documento (FT, FA, FR, FS, FAT, Fatura, Factura, Doc…), com 2 algarismos ou mais; o número completo do primeiro documento depois de «nº», com letras, barras, pontos e hífenes; e todos os números com 2 algarismos ou mais. Nos números soltos, os zeros à esquerda saem sempre, e os mínimos contam-se depois disso («007» dá 7, que já não chega aos 2 algarismos). No número completo, o espaço entre a série e o número sai (só se aceita um) e os zeros só saem no início e a seguir a cada barra (não a seguir a um ponto ou a um hífen), antes de um algarismo («nº 0042/2025» dá «42/2025»; «nº FT 0007/025» dá «FT0007/25»; «nº 2025-0042» fica igual). Dois números de documento coincidem se forem iguais, ou se um acabar no outro e os dois tiverem 3 caracteres ou mais («2025788» e «788»; num número completo contam também as letras, as barras, os pontos e os hífenes, por isso «12/3» e «2/3» coincidem); um número vazio nunca coincide. ⚠️ Assim, dois números completos de documentos diferentes podem coincidir («2/2025» e «12/2025»); fica por validar quando se modelarem as contas correntes. Uma mudou ⚠️ (#112, a validar com o gabinete): o «nº» (`nº`, `n.º`, `n°`, `n.°`) só conta no início de uma palavra, e com a letra «O» logo a seguir ao N, no lugar do «º», só conta se vier logo um «.» ou um algarismo colado («NO.15», «NO15»; «n.o 15», com o ponto antes do «O», conta como na app). Um «nº» colado ao tipo («V/FTNº 0788») já não conta, porque o N não começa a palavra. Assim, «renda do ano 2025», «pago no 15» e «Nota 2025» já não dão um número depois de «nº» (a procura de todos os números continua a vê-los), e em «Nota 2025 nº 5310/19» o número é «5310/19».

**Movimento lido** (como na app interna do gabinete, #73; `packages/dominio/src/bancaria/extrato-lido.ts`): o leitor de extratos devolve cada linha com o montante sempre positivo e o lado, D (débito: o dinheiro sai) ou C (crédito: o dinheiro entra). Só ao passar a Movimento o valor ganha o sinal do R5. O extrato fala do ponto de vista do banco e a contabilidade do da empresa, por isso um crédito no extrato é um débito na conta 12. A linha lida não muda: as correções da pessoa guardam-se à parte, com o valor lido e o valor novo.
- **Estado da leitura** ⚠️ (nomes e significado da app): `ok`, o montante e o saldo lidos batem com a cadeia de saldos; `auto`, um deles bate e o outro foi corrigido pelo leitor; `rever`, uma pessoa tem de confirmar a linha.
- **Origem dos saldos do extrato** ⚠️ (como na app; o cálculo porta-se com o leitor): lido (está escrito no extrato); deduzido, só o inicial (calculado para trás a partir do primeiro movimento com saldo); pelos totais, só o final (o inicial mais os créditos menos os débitos da linha de totais).
- **Reconciliação da leitura dos extratos em PDF** ⚠️ (como na app interna do gabinete 1.10.30, `app/parser.js`, `reconcile`; #80, `packages/ficheiros/src/extratos/saldos.ts` e `reconciliacao.ts`): o leitor não confia em cada número lido. Escolhe o caminho de saldos mais coerente com os montantes e os saldos lidos, com pesos afinados pela app com extratos reais, e o montante e o lado de cada linha saem da diferença entre saldos. Os rótulos a meio (o transporte de página) e o saldo final lido puxam o caminho; o saldo disponível, autorizado ou cativo não puxa, porque não é o saldo contabilístico (desvio à app, decisão do dono, 2026-12-12). Sem saldo inicial, parte do zero, só com o aviso «Saldo inicial não encontrado» (a app dizia também, sem razão, que o tinha deduzido). **R2 (ganha o modelo):** quando o saldo final calculado difere do do extrato e aparece várias vezes no documento, a app trocava-o sozinha; aqui o saldo final do extrato não muda e só se sugere o calculado, com um aviso, para uma pessoa decidir. Os traços sozinhos (o zero de uma coluna vazia) não contam como aparições (desvio à app, decisão do dono, 2026-12-12).
- **Do PDF ao extrato lido** ⚠️ (como na app interna do gabinete 1.10.30, `app/parser.js`, `parse`; #81, `packages/ficheiros/src/extratos/ler-extrato.ts`): o leitor junta os passos pela ordem da app (linhas, metadados, tabela de cada página, movimentos, datas, saldos e reconciliação). Sem movimentos, ou sem coluna de saldo, dá o erro «é preciso um extrato com coluna de saldo». A geometria toma sempre a coluna de números mais à direita pelo saldo: com duas ou mais há saldo; com uma só em todas as páginas, só é o saldo se ficar debaixo do título «Saldo» do cabeçalho; sem esse título, é a dos montantes (a app lia-a como a do saldo). ⚠️ Quando a única margem de números é a do saldo (os montantes lidos com dúvidas, como «10/00» em vez de «10,00», não fazem margem), as colunas dos montantes vêm dos títulos de montante do cabeçalho à esquerda do saldo («Débito», «Crédito», «Valor», «Montante»…), na margem dos números duvidosos debaixo de cada título, sem os traços das células vazias (ou no fim do título), e os montantes lidos lá dentro contam para a reconciliação, também o do 1.º movimento, de onde se deduz o saldo inicial (decisão do dono, 2026-12-14, #180; a app perdia esse movimento e o saldo inicial ficava errado; provisório até se ver com extratos de demonstração). Sem esses títulos, fica como na app: a reconciliação tira os montantes dos saldos, e o 1.º movimento sem montante larga-se, com os avisos. ⚠️ Como na app, uma página com menos de 2 margens passa a usar as margens do extrato todo (as de todas as páginas juntas); nesse caso, juntam-se também as colunas dos títulos de montante dessa página que não tenham uma coluna perto (que não são o título mais próximo de nenhuma coluna, até 8 % da largura da página, a mesma distância que dá o tipo às colunas) e que tenham números duvidosos debaixo, na margem deles (um título sem eles não tem nada a recuperar e não dá coluna), e essas colunas só recebem os números lidos com dúvidas: os legíveis vão para as outras colunas, como na app (senão, um crédito legível mais perto da coluna do débito do título passava a débito, e o saldo inicial deduzido mudava); nas duas regras, a coluna de um título a até 2 % da largura de outra coluna, também da de outro título (fica a primeira, pela ordem do cabeçalho), é a mesma (a tolerância que junta as margens) e não se junta (estas condições vêm da revisão do PR do #196, para nenhum extrato que hoje se lê mudar; a regra é decisão do dono, 2026-12-18, #196; por exemplo, a 1.ª página só com débitos lidos com dúvidas e saldos, e outra com créditos e saldos legíveis: a 1.ª ficava com as margens do crédito e do saldo, e a app perdia o débito do 1.º movimento; provisório até se ver com extratos de demonstração). Com os títulos todos já perto de uma coluna, ou sem números duvidosos debaixo deles, fica como na app. Com duas colunas ou mais, a mais à direita debaixo do título «Débito» ou «Crédito» (sem distinguir maiúsculas nem acentos) quer dizer uma tabela com Débito e Crédito, mas sem Saldo, e dá o mesmo erro, também quando outra página não tem cabeçalho, a não ser que alguma a tenha debaixo de «Saldo» (decisão do dono, 2026-12-14, #173; a app lia a coluna do crédito como a do saldo, e os movimentos saíam errados sem aviso). Validado com os títulos das colunas de extratos de 6 bancos: em todos, a coluna mais à direita com números é o saldo (às vezes com outro título, como «Saldo contabilístico» ou «Valor»), por isso nenhum é recusado. Também dá o erro quando todas as linhas se largam por não terem montante (abaixo). O saldo de cada linha (`saldoLido`) é o do caminho escolhido pela reconciliação: o lido ou o corrigido pelas contas, como na app (decisão do dono, 2026-12-12, #81); uma linha corrigida fica `auto` ou `rever`, e o extrato fica com avisos até uma pessoa a ver. Como o movimento lido tem sempre um valor maior do que zero (ganha o modelo; a app deixava passar o zero), uma linha que a reconciliação deixa com o valor 0 fica `rever` com o montante e o lado lidos, se o montante lido for maior do que 0 (sem lado lido, o da reconciliação) e o saldo que não mudou: a cadeia de saldos parte-se de propósito nessa linha e a verificação do extrato mostra-a como erro, para uma pessoa a corrigir. Sem montante lido, ou com ele a 0, larga-se, com o aviso «Linha sem montante ignorada: DD/MM/AAAA descritivo», e aí a cadeia de saldos não muda. A confiança de cada linha (de 0 a 1) é a mais baixa das confianças lidas do montante e do saldo, e 0 se faltar uma delas (decisões do dono, 2026-12-12, a validar com o gabinete).
- **Texto ou OCR** ⚠️ (como na app interna do gabinete 1.10.30, `app/template.html`, `extract`; #82, `packages/ficheiros/src/extratos/texto-do-pdf.ts`): um PDF com texto (não digitalizado) lê-se do próprio texto, sem OCR, se tiver mais de 50 caracteres por página, em média. Fica-se com essa leitura se tiver movimentos, uma qualidade acima de 0,5 e nenhuma perda de texto; com perdas (caracteres em falta), o OCR completa-a; senão, o PDF precisa de OCR. Os dois limiares estão por validar.
- **OCR e junção do texto com o OCR** ⚠️ (como na app interna do gabinete 1.10.30, `app/template.html`, `extract` e `getOcr`; #83, `packages/ficheiros/src/extratos/ocr.ts`, `juntar-texto-e-ocr.ts` e `ler-extrato-do-pdf.ts`): um extrato digitalizado (só imagem) lê-se com OCR, sem rede, com o modelo de português num caminho do servidor. Cada página desenha-se em imagem com 1656 píxeis de largura, ou com 2480 se tinha mais de 50 caracteres de texto (texto ilegível, mais resolução). Quando o texto era bom mas tinha caracteres em falta, os dois juntam-se: com o mesmo número de movimentos, ficam os montantes do texto (exatos), as datas e a posição do OCR nas linhas em que o montante ou o saldo coincidem (dois saldos em falta não coincidem; nas outras, a linha fica sem posição, porque a do OCR pode ser outra; a app dava-lhe sempre a do OCR), os dados do cabeçalho em falta e o IBAN do OCR se só esse for válido; com um número diferente, fica o texto se só o saldo final do texto bater, senão o OCR. Os parâmetros, as resoluções e as regras da junção estão por validar.
- **Páginas sem texto num PDF com texto** ⚠️ (desvio à app interna do gabinete 1.10.30; decisão do dono, 2026-12-16, PR #188; #83, `packages/ficheiros/src/extratos/ler-extrato-do-pdf.ts`): num PDF com texto (mais de 50 caracteres por página, em média), uma página com menos de 50 caracteres de texto (por exemplo, uma página digitalizada no meio de um extrato digital) lê-se com OCR, e os movimentos que o OCR ler juntam-se aos do texto, pela ordem das páginas. Se o OCR dessa página também não der movimentos, ela conta como página em branco, sem erro, e o extrato lido leva o aviso dela (R21). O texto dessa página não se perde: os dados do cabeçalho que faltem na leitura (por exemplo, o período, que dá o ano às datas sem ano) leem-se nele, também quando se lê o PDF todo com OCR; quando o OCR da página também os lê, ficam os do OCR, como antes. O extrato continua a ter de bater (o saldo inicial mais os movimentos igual ao saldo final) na verificação de sempre. A app não fazia OCR de nenhuma página quando ficava com o texto, e perdia, sem aviso, os movimentos dessas páginas. *Porquê:* o gabinete vai receber PDFs com texto e digitalizações, e um PDF misto deve ler-se todo. *Rejeitado:* passar o PDF todo para OCR, porque se perde a leitura exata do texto nas outras páginas; e dar um erro, porque obrigava o gabinete a tratar o PDF à mão. O limiar é o mesmo da resolução (50 caracteres) e fica por validar com os extratos reais (#185). ⚠️ Uma página perdida nem sempre deixa o extrato sem bater: a reconciliação da leitura (como a app) põe a diferença dos saldos numa só linha, em `rever`, e o extrato fica com essa linha por verificar.
- **R21. Aviso das páginas do OCR sem movimentos** ⚠️ (decisão do dono, 2026-12-18, PR #188; #83, `packages/ficheiros/src/extratos/ler-extrato-do-pdf.ts`, `PAGINAS_SEM_TEXTO.aviso`): num PDF com texto, quando uma página com menos de 50 caracteres de texto se lê com OCR e não dá nenhum movimento ao extrato lido, junta-se aos avisos do extrato lido um aviso com o número da página, a pedir para a confirmar no PDF original: «O OCR não leu movimentos na página N, que não tem texto: confirme-a no PDF original.» Um aviso por página, pela ordem das páginas, depois dos outros avisos da leitura. Continua sem erro: a leitura não para. Vale também quando o texto não chega ou tem perdas e se lê o PDF todo com OCR. Num PDF todo com texto ou todo digitalizado, não há este aviso (como antes). Uma capa ou uma página de condições digitalizada leva também o aviso, mesmo sem movimentos para ler: é uma pessoa que confirma. *Porquê:* uma página digitalizada que o OCR não leu pode ter movimentos, e a verificação do extrato nem sempre o mostra (a reconciliação põe a diferença dos saldos numa só linha). *Rejeitado:* dar um erro, porque obrigava o gabinete a tratar o PDF à mão; e não avisar, porque a página perdida passava sem se ver. O texto do aviso e o limiar de 50 caracteres estão por validar com o gabinete (#185).

**R18. Tipo de conta** ⚠️ (como na app interna do gabinete, #68; `packages/dominio/src/comum/contas-snc.ts`): o número da conta do SNC diz o que ela é. Na classe 2 (terceiros) contam os dois primeiros algarismos: 21 clientes, 22 fornecedores, 23 pessoal, 24 Estado, 25 financiamentos, 26 sócios, 27 outros devedores e credores, 28 diferimentos, 29 provisões. Nas outras classes conta o primeiro: 1 meios financeiros (a 12 é um banco), 3 inventários, 4 investimentos, 5 capital, 6 gastos, 7 rendimentos, 8 resultados. O resto fica sem tipo.
- **R19. Contas picáveis** ⚠️: as 21, 22, 23, 25, 26 e 27 conferem-se documento a documento (cada fatura com o seu pagamento); nas outras, só os saldos e os lançamentos repetidos, a não ser que uma pessoa ligue a conferência nessa conta.
- **R20. Lado normal** ⚠️: o lado onde o saldo costuma estar. Débito e crédito são os dois lados de uma conta: saldo devedor quer dizer que o saldo fica do lado do débito, saldo credor do lado do crédito. Nas contas de terceiros, lê-se normalmente assim: devedor, alguém deve à empresa; credor, a empresa deve a alguém. Há contas que só servem para corrigir outra (como a 219, abaixo), e aí essa leitura não se aplica. Débito nos clientes (devem à empresa), crédito nos fornecedores (a empresa deve-lhes); nas outras contas, o lado com mais valor nos totais dos movimentos do período (sem a abertura), e o débito no empate.
  - ⚠️ **Exceções nas 21 e 22, pelos três primeiros algarismos** (#113, a validar com o gabinete). Há subcontas dos clientes e dos fornecedores que funcionam ao contrário:
    - **218 Adiantamentos de clientes → crédito.** Um adiantamento é um pagamento feito antes da fatura. Aqui foi o cliente que pagou primeiro, por isso é a empresa que lhe deve a mercadoria ou o serviço.
    - **219 Perdas por imparidade acumuladas → crédito.** Imparidade é o valor das dívidas de clientes que a empresa já dá como provavelmente perdido (por exemplo, um cliente em insolvência). Não é uma dívida da empresa a ninguém: é uma correção que abate ao que os clientes devem (por isso fica do lado contrário ao da 21).
    - **228 Adiantamentos a fornecedores → débito.** Aqui foi a empresa que pagou primeiro, por isso é o fornecedor que lhe deve.

    O resto da 21 continua a débito e o resto da 22 a crédito. A app Gabinete punha toda a 21 a débito e toda a 22 a crédito, e uma 218 com o seu saldo credor normal aparecia como "de sinal contrário"; o desvio foi decidido pelo dono (`docs/origem-app-gabinete.md`). Outras subcontas com exceções (por exemplo nas 23 a 27) ficam para quando o gabinete responder. Nessas contas o lado vem hoje dos totais, por isso pôr lá uma exceção quer dizer passar essa subconta para um lado fixo: é uma decisão à parte, não só mais uma linha na tabela.

**Lançamentos do SAF-T** ⚠️ (como na app interna do gabinete, #71; `packages/ficheiros/src/saft/regras-provisorias.ts`): o SAF-T traz cada lançamento com o diário, o período (`Period`), a data e as linhas a débito e a crédito. O Bate Certo lê-os pela ordem do ficheiro; quem junta linhas de vários lançamentos (por exemplo, para o saldo linha a linha de uma conta) ordena-as pela data, o período, o número do lançamento e o número da linha, como a app.
- **Períodos de apuramento:** os períodos 1 a 12 são os meses; os 13 a 16 são os lançamentos do fim do exercício, que apuram o resultado e fazem as regularizações. Nesses, a data passa a 31/12 e guarda-se o período original.
- **Apuramento:** um lançamento com alguma linha nas contas 811 (resultado antes de impostos) ou 818 (resultado líquido) é de apuramento: é o que fecha os gastos e os rendimentos no resultado do ano.
- **Abertura:** uma linha é de abertura (os saldos que passam do ano anterior) se o período for 0, se a data tiver o mês 00, ou se o descritivo tiver «PASSAGEM DE ANO» ou «ABERTURA». Fica marcada, sem se tirar: quem usa decide. ⚠️ Falta confirmar no SAF-T da empresa de demonstração do Primavera como se exporta a abertura, para não a contar duas vezes com o saldo de abertura do plano de contas (`OpeningDebitBalance`).

## 4. Regras de negócio

Cada regra tem um identificador que não muda. Se uma regra deixar de valer, marca-se como **retirada** e o número não se reutiliza.

As regras R1 a R12 foram propostas na conversa de 2026-11-04, a partir do questionário e dos spikes. As R13 a R15 nasceram na revisão deste documento. A R16 e as mudanças às R2, R6, R8, R10 e R11 foram decididas com o utilizador a 2026-11-16 e 2026-11-17, a partir das respostas do gabinete (#7) e da app interna do gabinete (#28). **O merge deste rascunho aprova a estrutura e as regras como hipótese de trabalho, não como decisão final.** Os pontos marcados ⚠️ ou ❓ continuam por validar, e o documento só passa a Aceite no #8.

As R17 a R20 são as regras novas dos #66, #67 e #68, portadas da app interna do gabinete como provisórias ⚠️, e estão na secção 3, junto do que descrevem: a R17, os números de documento nos descritivos; a R18, o tipo de conta; a R19, as contas picáveis; e a R20, o lado normal. Foram numeradas juntas no #114, pela ordem deste documento. As desses tickets que dão a forma concreta a uma regra que já existia ficam com o número dela: as palavras e números comuns e a procura do conjunto que soma o valor são do R6. As outras regras da app portadas para a secção 3 (o movimento lido e a leitura dos extratos, #73, #80 e #81, e os lançamentos do SAF-T, #71) ainda não têm identificador.

### R1. Nunca escreve no Primavera ✅

O Bate Certo não se liga à base de dados nem à API do Primavera para escrever. Entrega ficheiros (o TXT e a lista de faltas), e é o gabinete que os importa ou envia.

- **Porquê:** um erro de escrita no ERP estraga a contabilidade de um cliente. O gabinete já importa ficheiros hoje e prefere esse caminho (GL-03). Decidido a 2026-11-04.
- **Como se prova:** o sistema não tem credenciais nem ligação ao Primavera. Verifica-se na revisão de cada PR, e não por um teste.
- **Requisitos:** CB-01, GL-02, GL-03.

### R2. O que muda a contabilidade é sempre aceite por uma pessoa ✅

- **Propostas de lançamento:** nenhuma passa a "aceite" sem a ação de um utilizador. Fica registado quem aceitou e quando.
- **Emparelhamentos sem dúvida** (nível exato do R6: o mesmo valor e sentido, dentro da janela, e um só candidato possível) juntam-se sozinhos, sem ninguém ter de os ver. Ficam registados como aceites pelo sistema e podem ser desfeitos (R7). Não mudam nada no Primavera.
- **Emparelhamentos com dúvida** (por exemplo, valores repetidos) ficam sugeridos e confirmam-se por uma pessoa, um a um ou em lote, com um clique.

- **Porquê:** a responsabilidade pela contabilidade é do contabilista certificado, por isso nada chega ao Primavera sem uma pessoa. Juntar os pares sem dúvida não muda a contabilidade e poupa o trabalho que o Primavera já faz na conciliação automática. Decidido a 2026-11-16.
- **Como se prova:** unitário (sem um utilizador, uma proposta não muda de estado; um par com mais de um candidato nunca se junta sozinho) e ponta a ponta no fluxo de revisão.
- **Requisitos:** GL-06.

### R3. Os dados são separados por empresa e por gabinete

Cada dado pertence a uma empresa, e cada empresa a um gabinete. Um utilizador só vê e altera as empresas que lhe estão atribuídas; o administrador vê todas as do seu gabinete e dá ou retira os acessos ✅ (decidido a 2026-12-03). Uma operação numa empresa nunca lê nem altera os dados de outra.

- **Porquê:** sigilo profissional dos contabilistas (OCC) e RGPD. Uma fuga entre empresas ou entre gabinetes é o erro mais grave possível.
- **Como se prova:** integração com a base de dados real, sempre com três casos: o normal, sem permissão (recusado) e outra empresa (não vê, não altera) (ADR-005, secção 6). A forma técnica está no ADR-003: filtro na aplicação e Row-Level Security no PostgreSQL. A coerência dentro de uma operação é o R15.
- **Requisitos:** GL-01, GL-09.

### R4. As importações ficam registadas e nunca se duplicam

Cada ficheiro importado fica registado, com a sua impressão digital. O mesmo ficheiro carregado duas vezes é recusado.

Quando um extrato se sobrepõe a outro já importado (por exemplo, de 15/01 a 15/02, depois de um de 01/01 a 31/01), só se compara o **intervalo de datas em comum**. Nesse intervalo, os movimentos iguais contam-se, e fica o maior número visto num só ficheiro. Assim, duas transferências de 10 € no mesmo dia, com o mesmo descritivo, continuam a ser duas. Os saldos inicial e final de cada extrato confirmam o resultado: o saldo anterior mais os movimentos tem de dar o saldo final.

- **Porquê:** os extratos de meses seguidos sobrepõem-se muitas vezes. Um movimento duplicado gera uma diferença falsa, e um movimento apagado esconde dinheiro.
- ⚠️ **Por validar:** o que torna dois movimentos "iguais". A proposta é a conta, a data, o valor, o descritivo e a referência, quando o banco a dá. Os extratos quase sempre trazem o saldo inicial e o final; quando falta o final, avisa-se e a cadeia de saldos não se confirma.
- **Como se prova:** unitário (sobreposição parcial, movimentos repetidos legítimos) e invariante (importar o mesmo conteúdo duas vezes dá sempre o mesmo resultado que importar uma; a cadeia de saldos bate).
- **Requisitos:** CB-02.

**Juntar os extratos de uma conta** ⚠️ (como na app interna do gabinete 1.10.30, `app/recengine.js`, `mergeBank`, e `app/template.html`, `renderBatch`; #87, `packages/dominio/src/bancaria/juntar-extratos.ts`): os extratos com período ordenam-se pelo início (com o mesmo início, primeiro o que acaba mais tarde; com o mesmo período, pelo nome, pelos saldos e pelos movimentos, para o resultado não depender da ordem em que os ficheiros chegam), e o saldo corrente recomeça em cada extrato no seu saldo inicial. Cada extrato compara-se com o que, antes dele, cobre até mais tarde. Avisa-se: do mesmo período que o extrato anterior («extrato repetido?»); de uma falta, quando começa mais de 1 dia depois do maior fim já coberto; de uma sobreposição, quando começa antes desse fim ou no próprio dia do fim (por exemplo, de 31/01 a 15/02 depois de um de 01/01 a 31/01), ou está dentro de outro extrato («confirme que não há movimentos repetidos»); e de um saldo inicial diferente do saldo final do extrato que vem antes dele na cadeia. Esse é o que acaba no dia antes de ele começar (por exemplo, janeiro antes de fevereiro, mesmo que os dois estejam dentro de um extrato do trimestre); sem esse, numa sobreposição parcial, o que cobre até mais tarde (como a app); um extrato contido noutro, sem nenhum que acabe no dia antes, não continua nenhum e o saldo não se confere. Com uma falta ou um período repetido, o saldo também não se confere. Aqui só se avisa: tirar os movimentos repetidos no intervalo comum fica para a importação.
- **Sequência contínua a uma data de referência** ⚠️ (como na app, `app/recengine.js`, `reconcile`, 1.10.30): numa reconciliação a uma data, dos extratos que começam até essa data só se usa a sequência contínua mais recente: recua-se do último que começa até à data enquanto não houver uma falta (uma sobreposição ou um extrato contido não cortam). Os extratos que começam depois da data também entram, para se saber o que ficou regularizado depois, por isso o resultado pode ir além da data. Se a sequência for cortada, avisa-se em que dia começa a reconciliação; se os extratos que começam até à data acabarem antes dela, a sequência fica aquém da data e avisa-se até que dia chegam (`incompleta`). A tolerância de 1 dia e os textos dos avisos são provisórios.
- ⚠️ **Desvios à app** (erro da app; decisão do dono, 2026-12-10, no #87; a validar com o gabinete): a app comparava cada extrato só com o anterior na ordem do início, e um extrato contido noutro dava uma falta e um aviso de saldo falsos, cortava a sequência e o resultado dependia da ordem em que os ficheiros chegavam; a data de referência por omissão era o fim do extrato que começa por último, e passa a ser o maior fim coberto; quando os extratos não chegam à data de referência, a app não dizia nada, e passa a avisar até que dia chegam (`incompleta`).
- **Saldo do banco a uma data** (#89, `packages/dominio/src/bancaria/conta-12.ts`, `saldoBancoEm`): é o saldo depois do movimento de **data** mais recente até essa data; no mesmo dia, o último pela ordem da sequência. Sem movimentos até essa data, é o saldo inicial do último extrato que já começou; antes do primeiro extrato, não há saldo. ⚠️ Como na app (1.10.30, `app/recengine.js`, `bankBalanceAt`), um movimento de um extrato anterior conta antes do saldo inicial de um extrato seguinte que ainda não tem movimentos (dá o mesmo quando os saldos continuam). ⚠️ **Desvio à app** (erro da app; decisão do dono, 2026-12-11, no #89, coerente com o #87; a validar com o gabinete): a app tomava o último movimento pela ordem da sequência, e com um extrato contido noutro o saldo podia recuar (por exemplo, o movimento de 14/01 do extrato contido vinha depois do de 18/01 do extrato do mês e dava o saldo a 20/01).
- **Verificação do extrato revisto** ⚠️ (como na app interna do gabinete 1.10.30, `app/template.html`, `recalc`, `checkOf` e `summary`, e `app/dash_ui.js`, `estadoExtrato`; #84, `packages/dominio/src/bancaria/verificar-extrato.ts`): depois de uma pessoa corrigir o extrato lido, cada linha com saldo confere-se (o saldo da linha como o leitor o deixou: o do extrato ou, num PDF, o corrigido pela reconciliação; #81): o saldo da linha anterior (ou o esperado, se ela não o mostra; o saldo inicial, na primeira) mais ou menos o montante tem de dar o saldo desta linha. O saldo final calculado é o saldo inicial mais os movimentos (sem saldo inicial, parte do zero, como a app). O extrato fica num de cinco estados, por esta ordem: **não confere** (há linhas com erro ou o saldo final calculado não é o do extrato), **a confirmar** (`sem_saldo_inicial`: o extrato não tem saldo inicial), **sem saldo final** (a cadeia não se confirma), **com avisos** (tudo bate, mas há linhas que o leitor não deu como certas e nenhuma pessoa verificou) e **confere**. Exporta-se sem linhas com erro e com um saldo final que bate ou que não existe: sem saldo final exporta-se, como na app, mas o estado e o aviso dizem que a cadeia não se confirmou (a confirmar com o gabinete). **Sem saldo inicial** (decisão do dono, 2026-12-11, #84): o extrato não fica «confere», mesmo que o saldo final calculado a partir do zero bata; fica **a confirmar** e não se exporta, até uma pessoa indicar o saldo inicial (um zero indicado também conta). Com o saldo indicado, a verificação volta a correr e pode então dar «confere». As correções são um registo à parte (o valor lido e o novo), e uma pessoa pode marcar todas as linhas sem erro como verificadas de uma vez (R2: em lote, por uma pessoa), com uma correção por linha, que se desfaz (tirando-as do registo, ou com uma correção de volta ao estado que cada linha tinha antes de marcada, que pode não ser o lido); uma linha cujo montante, lado ou saldo uma pessoa corrigiu fica verificada se a cadeia bater nela (como a app). Avisa-se do saldo inicial em falta (a cadeia partiu do zero e não se confirma; este aviso não vem da app, #84) ou deduzido, do saldo final em falta ou diferente do calculado, do IBAN inválido ou em falta, das datas preenchidas pelo leitor e dos **movimentos repetidos** (a mesma data de lançamento, lado, valor e descritivo em maiúsculas que um anterior), sem os tirar: duas transferências de 10 € no mesmo dia continuam a ser duas.
- **Ler o MT940** ⚠️ (#86, `packages/ficheiros/src/mt940/ler.ts`; a app interna do gabinete 1.10.30 só o escreve, por isso a forma lida é a do seu escritor, `app/parser.js`, `toMT940`, mais as variantes comuns): um ficheiro tem um só extrato, com a conta (`:25:`), o saldo inicial (`:60F:`), os movimentos (`:61:`, com o descritivo no `:86:` a seguir) e o saldo final (`:62F:`), em euros. O saldo inicial mais os movimentos tem de dar o saldo final; se não der, o ficheiro é recusado (é a cadeia de saldos do R4). Um movimento com a data de lançamento depois do saldo final lê-se na mesma, com um aviso: conta para o saldo final, mas fica fora do período (decisão do dono, 2026-12-12, no #154). Nas marcas do `:61:`, **RC** (estorno de um crédito) é um **débito** e **RD** (estorno de um débito) é um **crédito**, pela norma SWIFT (decisão do dono, 2026-12-12, no #86; a validação da app fazia ao contrário). O período vai do dia a seguir ao do saldo inicial até ao dia do saldo final (ou só esse dia, se for o mesmo). As datas têm o ano com 2 algarismos (2000 a 2099) e a data de lançamento não tem ano: fica no ano que a deixa mais perto da data-valor (até meio ano); quando falta, usa-se a data-valor, como data preenchida pelo leitor, a confirmar. O descritivo junta as linhas do `:86:` sem separador, porque a app as corta a cada 65 caracteres; por isso uma linha que não comece por um campo da norma (por exemplo, `:30:45 HORAS`, ou só `-` com mais texto do extrato a seguir, que não seja outro extrato nem um bloco SWIFT, `{`) é do descritivo; depois de um `:86:` que não é de um movimento, o `-` acaba sempre o extrato.

**Verificações de integridade do SAF-T de contabilidade** ⚠️ (como na app interna do gabinete 1.10.30, `app/ccengine.js`, `saftIntegrity`; #72, `packages/dominio/src/comum/integridade-saft.ts`): antes de se usar um SAF-T, confirma-se que é coerente. Cada verificação dá um de três resultados: **passou**, **falhou** ou **a confirmar** (uma pessoa vê se é um erro; muitas vezes não é). São 11, por esta ordem:

1. cada lançamento está equilibrado, débito = crédito (R9);
2. os totais de controlo do ficheiro (o número de lançamentos, o total a débito e o total a crédito) são iguais aos calculados; só se confere o total que o ficheiro tem e que não é zero;
3. o balancete está equilibrado: os saldos de abertura das contas de movimento (as que recebem lançamentos, categoria GM) somam zero, e os de fecho também;
4. em cada conta de movimento, a abertura mais os movimentos dá o fecho;
5. cada conta agregadora (a conta-mãe, que junta outras) é igual à soma das suas filhas, na abertura e no fecho;
6. as datas dos lançamentos estão dentro do exercício e, nos períodos 1 a 12, o mês da data é o do período (a abertura e o apuramento do fim do ano ficam de fora); um lançamento com os dois problemas dá os dois itens, mas conta uma só vez no número de lançamentos a ver (a app contava-o duas vezes: erro da app, apanhado no review do #72);
7. todas as contas dos lançamentos existem no plano de contas (só aparece se falhar);
8. lançamentos repetidos, com a mesma data, as mesmas linhas (conta, lado e valor, por qualquer ordem) e a mesma descrição, sem contar acentos nem maiúsculas → **a confirmar**, porque muitas vezes são despesas iguais e legítimas (portagens, pequenas compras);
9. os NIFs das fichas de clientes e fornecedores são válidos; só se confere um NIF com 9 algarismos, e ficam de fora as fichas sem conta, as da conta «Desconhecido» e o NIF de consumidor final;
10. o mesmo NIF em várias contas → sempre **a confirmar**, só informação (é normal se a entidade é cliente e fornecedor), mesmo sem nenhum caso, como na app (decisão do dono, 2026-12-11, #72);
11. contas de clientes e fornecedores (21 e 22) com saldo de abertura ou de fecho, ou com movimento líquido (débito menos crédito), diferente de zero, sem uma ficha com NIF → **a confirmar** (só aparece com casos); as fichas que a verificação 9 deixa de fora (sem conta, da conta «Desconhecido» ou com o NIF de consumidor final) não contam como ficha com NIF, por isso uma conta só com uma ficha de consumidor final aparece aqui, como na app. O item é a conta e a sua descrição no plano de contas (`AccountDescription`), como na app, e essa descrição traz muitas vezes o nome do cliente ou do fornecedor.

Cada resultado leva os números (por exemplo, o número de lançamentos calculado) como valores, e não só no texto. As datas que se conferem são as `TransactionDate` lidas como o Primavera as escreve (#64), antes do ajuste pelo período com que a leitura do #71 passa o apuramento a 31/12, como na app. Não são o texto literal do ficheiro: um mês 00 escrito na data passa a 01/01 e um mês de 13 a 15 passa a 31/12, também como na app. As verificações correm sobre o que os leitores do SAF-T dão: um SAF-T com um valor, uma data de lançamento (`TransactionDate`) ou um período que não se leem é recusado pela leitura (#70, #71), antes de se verificar. As datas do exercício (`StartDate` e `EndDate`) não: se não se leem, só não se confere se os lançamentos estão dentro do exercício, como na app; uma data do exercício impossível (por exemplo, 30/02) conta também como sem data (desvio à app, decisão do dono, 2026-12-11, #72). Os itens das verificações 9 e 10 levam a conta, o nome da ficha do cliente ou do fornecedor (`CompanyName`) e o NIF, como na app; na 10, se a mesma conta tiver várias fichas com o mesmo NIF, fica o nome da última, como na app. Uma ficha sem nome, ou com o nome só com espaços, mostra só a conta e o NIF (decisão do dono, #139).
- ⚠️ **Por validar com o gabinete** (iguais à app): a verificação 6 compara o mês da data com o número do período, como se o período 1 fosse sempre janeiro; num exercício que não começa em janeiro, se o Primavera contar os períodos a partir do início do exercício, todos os lançamentos falham. Como a data já vem com o mês especial passado a 01/01 ou a 31/12, um mês de 13 a 15 escrito na data de um lançamento do período 12 não dá alerta de mês na verificação 6 (a data continua a ser conferida contra o exercício), e um mês 00 com um período de 2 a 12 dá (decisão do dono, 2026-12-12, #72). E um SAF-T sem a categoria das contas (sem nenhuma conta GM) passa nas verificações 3 e 4 sem nenhuma conta conferida (o detalhe diz «0 contas de movimento»).

### R5. Os valores guardam-se em cêntimos inteiros

Todos os valores em euros guardam-se e calculam-se como números inteiros de cêntimos. Nunca se usam números com vírgula flutuante. Num movimento, o sinal positivo é dinheiro que entra na conta (um débito na conta 12) e o negativo é dinheiro que sai (um crédito).

- **Porquê:** com vírgula flutuante, 0,10 + 0,20 não dá exatamente 0,30. Numa conciliação, um cêntimo de diferença é uma diferença.
- **Como se prova:** invariante (somar e separar valores nunca perde nem ganha cêntimos) e ficheiros de referência na leitura de cada formato.
- **Requisitos:** CB-05 (diferenças de cêntimos).

### R6. O emparelhamento faz-se por níveis

**A janela** ✅ (decidido a 2026-11-16, com os valores que a app interna do gabinete já usa): um movimento e uma linha podem ser par com **até 45 dias** de diferença, ou **até 60 dias** quando a contabilidade vem antes do banco (cheques). Conta a **data do movimento**, não a data-valor. Os valores mudam-se nas definições do gabinete.

**A janela de procura** ⚠️ (como a app interna do gabinete, 1.10.30, `app/recengine.js`, passo 1 de `reconcile`; #89, `packages/dominio/src/bancaria/conta-12.ts`): numa reconciliação a uma data de referência, as linhas da conta 12 que se podem emparelhar são as que têm data entre **90 dias antes do início** (o primeiro dia do primeiro extrato da sequência contínua) e **45 dias depois da data de referência**, inclusive. Os dias antes servem para os pendentes que vêm de trás (por exemplo, um cheque emitido antes do período); os dias depois, para o que só se lançou mais tarde. Não é a janela do par, acima: esta diz onde se procuram as linhas; aquela, a distância máxima entre um movimento e a sua linha. Entram as linhas da conta (pelo número exato), sem as de abertura e sem as de valor zero, com o sinal do R5 (débito menos crédito). Os valores mudam-se, mais tarde, nas definições do gabinete.

**Avisos da contabilidade** ⚠️ (como a app interna, a mesma origem e o mesmo ticket): antes de emparelhar, avisa-se se a contabilidade da conta 12 não cobre o período: o último movimento é de **mais de 20 dias antes** da data de referência (a reconciliação fica incompleta); o primeiro é de **mais de 31 dias depois** do início; ou a conta não tem movimentos (as linhas de abertura não contam). Contam todos os movimentos da conta, também os de fora da janela de procura. Os limites mudam-se, mais tarde, nas definições do gabinete.

O sistema tenta, por esta ordem:

1. **Exato:** o mesmo valor e sentido, dentro da janela, e **um só candidato possível**. Junta-se sozinho (R2).
2. **Provável:** o mesmo valor e sentido, mas mais do que um candidato. Desempata-se pela proximidade das datas e pelas palavras e números comuns no descritivo ou na referência. Fica sugerido para uma pessoa confirmar.
   - **Palavras e números comuns** ⚠️ (da app interna, 1.10.30; #66): os termos de um descritivo são as palavras com 4 caracteres ou mais (letras ou algarismos, desde que não sejam só algarismos) e os números com 3 algarismos ou mais, contados antes de se tirarem os zeros à esquerda (como na app, «007» dá 7 e «000» fica vazio), sem acentos, em maiúsculas e fora de uma lista de palavras de paragem (DE, TRF, PAGAMENTO, LDA…). Cada número em comum vale 2 e cada palavra vale 1; como na app, um termo que começa por algarismo conta como número. O termo vazio de um número só de zeros («000») não começa por algarismo e, por isso, vale 1.
   - **O custo do desempate** ⚠️ (da app interna, 1.10.30, `app/recengine.js`, passo 1:1 de `reconcile`; #90, `packages/dominio/src/bancaria/emparelhar-um-para-um.ts`): com `dias` = data da linha − data do movimento, o custo de cada par é `|dias| + 0,5 (se a contabilidade vier depois do banco) − 1,5 × min(palavras e números comuns; 6)`. Os pares sugeridos ordenam-se pelo custo, do menor para o maior, depois pela ordem dos movimentos e depois pela das linhas. Os pesos mudam-se quando o gabinete os validar. A app aceitava sozinha o par de menor custo; aqui só se aceita sozinho o exato, e os outros ficam sugeridos (R2).
3. **Vários para um:** um movimento corresponde a várias linhas, ou o contrário, com até 8 movimentos a ±7 dias uns dos outros ⚠️ (valores da app interna). Por exemplo, um pagamento que liquida várias faturas, ou a comissão e o imposto do selo contra um só lançamento. Se houver uma diferença (a comissão que o banco já descontou), o emparelhamento só fica completo com uma proposta de lançamento para essa diferença.
   A procura do conjunto que soma o valor (`procurarSoma`, #67) tem limites com nome, que cada uso pode mudar. Nestes grupos, são os da app interna ⚠️ (`LIMITES_SOMA_POR_OMISSAO`): procura só nos 22 primeiros candidatos, desiste ao fim de 60 000 passos e fica com a primeira solução que encontra. Quando desiste, diz que o limite foi atingido, em vez de dizer que não há solução.
   **Como se procuram os grupos** ⚠️ (da app interna, 1.10.30, `app/recengine.js`, `groupPass`; #91, `packages/dominio/src/bancaria/emparelhar-varios-para-um.ts`): só entre o que ficou sem nenhum candidato no 1:1. Primeiro, para cada linha, vários movimentos que lhe somem o valor; depois, para cada movimento ainda livre, várias linhas. Os candidatos são os do outro lado ainda livres, com o mesmo sinal, valor absoluto menor e a ±7 dias, do mais perto para o mais longe. Por agora a soma tem de ser exata, como na app: os grupos com uma diferença ficam para quando houver propostas de lançamento. Um elemento entra num só grupo, e o grupo fica sempre sugerido (R2), ao contrário da app, que o aceitava.
4. **Manual:** a pessoa escolhe o par.

Casos especiais:

- **Valores repetidos** (por exemplo, salários iguais): o sistema não escolhe sozinho um par. Quando há o mesmo número de movimentos e de linhas com o mesmo valor no período, propõe-nos como um grupo, para confirmar de uma vez (R2). Se não houver, vão para a escolha manual, com os candidatos à vista.
- **Anulações:** um movimento e o seu estorno (+100 € e −100 €) emparelham-se entre si, sem linha de lançamento, porque somam zero.
- **TPA** ✅ (sessão #7):
  - Cada **fecho** da maquineta dá uma entrada no banco, normalmente no próprio dia. Pode haver mais do que um fecho no mesmo dia, por isso junta-se por fecho, não por dia.
  - Nalguns bancos entra o valor bruto e a comissão sai numa linha à parte; noutros entra só o líquido (**comissão escondida**, a maior dor). Há TPA sem comissão.
  - A comissão escondida encontra-se comparando a entrada no banco com o talão de fecho do TPA ou com o extrato de fecho de TPA do banco, quando existe ⚠️.
- **Sugestões para os pendentes** ⚠️ (ideia da app interna): para o que fica sem par, o sistema aponta causas prováveis: dois dígitos trocados (45,30 ↔ 43,50), sinal trocado, duplicados e valores quase iguais.
  **Os parâmetros** ⚠️ (como a app interna, 1.10.30, `app/recengine.js`, passo 7 de `reconcile` e `digitsSwap`; #94, `packages/dominio/src/bancaria/sugerir-para-pendentes.ts`): só para os pendentes sem nota (os que ficaram sem par). **Sinal trocado:** um movimento e uma linha com o mesmo valor em sentidos contrários, a **10 dias** ou menos. **Valores quase iguais:** o mesmo sentido, a 10 dias ou menos, uma diferença maior do que zero e, ou dois algarismos seguidos trocados (os valores em cêntimos, como texto, com o mesmo comprimento, diferem em exatamente duas posições seguidas, trocadas), ou uma diferença até **max(1,00 €; 0,5 % do valor do banco)**, arredondado ao cêntimo. Cada movimento fica com a primeira linha que encontra e cada linha entra numa só destas sugestões. **Duplicado:** uma linha sem par com uma "gémea" já emparelhada com o banco: o mesmo valor, a **5 dias** ou menos e pelo menos **1 ponto de afinidade** (as palavras e números comuns, acima); a linha pode estar também numa sugestão de sinal ou de valor. São sugestões (R2): não mudam nada. Os limites mudam-se quando o gabinete os validar.

Em qualquer emparelhamento aceite: a soma dos movimentos = a soma das linhas + a diferença, e a diferença tem uma proposta de lançamento associada.

- **Porquê:** o gabinete emparelha sobretudo pelo valor e pela data, e concilia à mão os valores repetidos (CB-05). Os TPA são a maior dor (CB-03), e a comissão descontada tem de chegar à contabilidade, senão o saldo da conta 12 nunca bate com o extrato.
- **Como se prova:** unitário por nível, com os limites (fronteira da janela, cêntimos, fim do mês, dois fechos de TPA no mesmo dia). Invariante: a igualdade acima.
- **Requisitos:** CB-03, CB-04, CB-05.

### R7. Cada movimento tem no máximo um emparelhamento aceite

Um movimento, ou uma linha de lançamento, nunca está em dois emparelhamentos aceites ao mesmo tempo. Pode aparecer em várias sugestões (propostas pelo sistema), mas, quando uma é aceite, as outras caem.

Desfazer um emparelhamento ("despicar") é uma ação explícita e fica no histórico. Para tirar só um movimento de um grupo (por exemplo, um dia errado num depósito de TPA), desfaz-se o grupo e o sistema cria logo um grupo novo com o que resta, pronto a aceitar com um clique (R2). Assim, nenhum grupo aceite fica a violar a igualdade do R6.

- **Porquê:** hoje, um erro num documento de TPA obriga a despicar o documento todo e a refazê-lo à mão (CB-03). O Primavera recusa alterar um documento enquanto houver movimentos dele conciliados (visto na sessão #7).
- **Como se prova:** invariante (depois de qualquer sequência de emparelhar e desfazer, nenhum movimento tem dois emparelhamentos aceites) e unitário no desfazer parcial.
- **Requisitos:** CB-03.

### R8. As regras de classificação são do gabinete, e cada empresa pode mudar as suas ✅

O gabinete define como tratar tipos de movimento, e essas regras servem para todas as empresas: por exemplo, "o descritivo contém COMISS → conta de gastos X, imposto do selo na conta Y, diário Z". Uma empresa pode ter uma alteração sua a uma regra, que só vale para ela e se sobrepõe à do gabinete.

- **Porquê:** o gabinete usa as mesmas contas para quase todas as empresas (por exemplo, nos TPA: banco 1201, caixa 111, comissões 622714, definidas pelo gabinete) e a app interna já tem uma tabela de tipos de despesa igual para todas. Algumas empresas fogem à regra. Hoje as comissões, os encargos e as prestações lançam-se um a um (CB-04). Decidido a 2026-11-16.
- **Como se prova:** unitário (aplicar regras; a alteração da empresa ganha à do gabinete) e integração (a alteração de uma empresa não se aplica a outra).
- **Requisitos:** CB-04.

### R9. Em cada lançamento, débito = crédito

Nenhuma proposta de lançamento é aceite nem exportada se o total a débito for diferente do total a crédito.

- **Porquê:** é a regra base das partidas dobradas. Um lançamento desequilibrado é recusado pelo Primavera ou, pior, entra errado.
- **Como se prova:** invariante (toda a proposta gerada balanceia) e ficheiros de referência do TXT, comparados carácter a carácter.
- **Requisitos:** GL-03, CB-04.

### R10. Trabalha-se por empresa, conta e mês, com fecho

A conciliação faz-se por período: uma conta bancária de uma empresa, num mês. Um movimento pertence ao mês da sua data de movimento ✅ (não da data-valor). Um emparelhamento pertence ao período aberto onde é aceite, mesmo que ligue coisas de meses diferentes: um cheque lançado em janeiro e descontado em fevereiro emparelha-se em fevereiro, e janeiro não muda.

Ao fechar um período, guarda-se uma fotografia: o saldo do banco, o saldo da contabilidade e os pendentes desse momento. A fotografia não muda depois. Num período fechado não se aceitam emparelhamentos nem propostas. Se um ficheiro importado trouxer um movimento novo com data de um período fechado, o movimento entra, mas fica um alerta no período e só se trata depois de um utilizador o reabrir.

**Reabrir** ✅ (decidido a 2026-11-16): qualquer utilizador pode reabrir um período, mas tem de dizer o motivo, e fica registado quem reabriu e quando. Mais tarde, uma definição do gabinete ("só os administradores reabrem períodos") pode restringir isto.

**Dividir os extratos por mês** ⚠️ (como na app interna do gabinete 1.10.30, `app/template.html`, `porMes`; #88, `packages/dominio/src/bancaria/por-mes.ts`, `dividirPorMes`): os extratos de uma conta nem sempre coincidem com o mês (de 15 a 15, ou de vários meses), e dividem-se num extrato por mês de calendário. Só entram os extratos que se podem exportar (R4, verificação do extrato revisto). Juntam-se como no R4 (juntar os extratos de uma conta): um extrato coberto pelos anteriores (contido ou repetido) fica de fora, com um aviso; uma sobreposição parcial, uma falta ou um saldo inicial que não continua o anterior cancelam a conta, com a mensagem, e não sai nenhum mês. Cada movimento vai para o mês da sua data de movimento (não da data-valor); cada mês leva o saldo inicial transitado do mês anterior, o período cortado ao mês (parcial, se os extratos não cobrem o mês todo) e o n.º do extrato igual ao mês. ⚠️ **Desvios à app** (onde a app contraria o modelo, ganha o modelo; #88): o saldo final de cada mês é o saldo inicial mais os movimentos do mês (a app tomava o saldo do último movimento do mês pela ordem do extrato, que só dá o mesmo com os movimentos por ordem de data); um movimento com a data fora dos meses dos extratos cancela a conta (a app perdia-o, e um movimento apagado esconde dinheiro, R4).

**Meses cobertos por extratos** ⚠️ (como na app, 1.10.30, `app/db.js`, `cobertura`, e a regra de `situacao`; #88, `coberturaPorMes`): um mês de uma conta está coberto quando os extratos cobrem pelo menos (dias do mês − 3) dias dele, contando cada dia uma vez; os extratos que não conferem não contam. Os meses vão do primeiro ao último mês com extratos, com os meses sem extrato a zero. A tolerância de 3 dias é provisória.

**Os pendentes e o mapa de reconciliação a uma data** ⚠️ (como na app interna do gabinete 1.10.30, `app/recengine.js`, passos 4 e 5 de `reconcile` e `resumo`; #92, `packages/dominio/src/bancaria/pendentes.ts`): a fotografia do fecho mostra que o saldo do banco mais os pendentes dá o saldo da contabilidade. Depois do emparelhamento (só os emparelhamentos aceites, R2), à data de referência R e com o início do período: uma linha até R cujo par no banco é depois de R fica pendente da contabilidade, com a nota «movimentado no banco em DD/MM/AAAA»; uma linha do período (do início a R) sem par também; uma linha antes do início sem par ignora-se (foi tratada antes); uma linha antes do início cujo par no banco é todo a partir do início é um **pendente do período anterior já regularizado** (os `anteriores`, que não entram nos totais: já estão nos dois saldos). Um movimento até R cujo par na contabilidade é depois de R fica pendente do banco, com a nota «lançado na contabilidade em DD/MM/AAAA»; sem par, também. Num grupo, conta a data mais tardia do outro lado e o grupo conta inteiro, como na app: um movimento de 1 000 € emparelhado com 600 € lançados até R e 400 € depois fica pendente pelos 1 000 €, e o mapa mostra uma diferença de 600 € (⚠️ por validar se o grupo se divide pela data); um emparelhamento sem linhas (um movimento e o seu estorno) não deixa pendentes. As notas dizem a situação, não a causa (R11). O **mapa**: `saldo calculado = saldo do banco + entradas na contabilidade por movimentar − saídas na contabilidade por movimentar − entradas no banco por lançar + saídas no banco por lançar`, e `diferença = saldo da contabilidade − saldo calculado`; está reconciliado quando a diferença é 0. Guarda-se, como a app, os dois saldos, os quatro totais, o n.º de pendentes, a diferença e o detalhe dos pendentes. A classificação, os textos das notas e a fórmula são provisórios.

**A diferença de abertura** ⚠️ (como na app interna do gabinete 1.10.30, `app/recengine.js`, passo 6 de `reconcile`; #93, `packages/dominio/src/bancaria/diferenca-de-abertura.ts`): às vezes o mapa não bate só porque há pendentes de antes do início que ninguém viu (por exemplo, um cheque de dezembro descontado em janeiro, quando se começa a reconciliar em janeiro). A diferença de abertura é `saldo da contabilidade no dia anterior ao início − saldo inicial do banco − soma dos anteriores já regularizados`. Só se procura uma explicação quando a diferença do mapa não é 0 e é igual a esta. Primeiro (a), entre as linhas anteriores ao início sem par, da mais recente para a mais antiga: uma com o valor exato, ou até **6** que o somem (com sinais misturados também: a app perdia essas somas); passam a pendentes da contabilidade. Senão (b), entre os pendentes do banco sem nota até **45 dias** depois do início, do mais antigo para o mais recente: um com o valor exato, ou até **4**; passam aos anteriores. O que se encontra é sempre **provável** (R2): uma pessoa confirma, e só então o mapa muda (fica com diferença 0). Como na app, a soma de vários olha só para os primeiros 22 do *pool* (o valor exato procura-se no *pool* todo) e para ao fim de 60 000 passos; se parar aí, conta como sem explicação. A definição, os limites e a janela são provisórios.

- **Porquê:** é assim que o gabinete trabalha (mês a mês, no fecho). Um período já entregue não deve mudar sem se saber. São poucas pessoas que confiam umas nas outras, e trancar só atrapalhava; o registo chega para saber o que mudou.
- ❓ **Em aberto:** se o mês serve para todas as empresas: há empresas conciliadas só no trimestre ou só no fim do ano ("depende da empresa", GL-01).
- **Como se prova:** unitário com relógio controlado (fronteira do mês) e integração (num período fechado, as alterações são recusadas e um movimento novo gera alerta).
- **Requisitos:** CB-01, GL-01.

### R11. Cada pendente tem uma causa

No fim da revisão, cada movimento ou linha sem par fica como pendente, com uma causa: falta o documento, falta lançar, diferença de datas (por exemplo, um cheque ainda não descontado), erro, ou outra. Os pendentes por falta de documento alimentam a lista de documentos em falta. Os de "falta lançar" resolvem-se com uma proposta de lançamento, que junta os pendentes de um dia do extrato (R16). Os pendentes que passam de mês continuam na lista até se resolverem.

Como o gabinete trata hoje um movimento sem documento ✅ (questionário e sessão #7):

1. Se o documento se tira do banco (comissões, transferências), tira-se.
2. Se não, pede-se ao cliente, na lista de faltas, por email.
3. As faltas passam, no máximo, de dezembro para janeiro. O que continuar sem documento vai para despesas não devidamente documentadas.

- **Porquê:** a lista de faltas é trabalho comum às três conciliações (GL-04), e as faltas vêm do banco e do e-Fatura. As faltas que passam de ano ficam numa lista própria (CB-06).
- ⚠️ **Por validar:** os nomes que o gabinete dá às causas.
- **Como se prova:** unitário (um pendente sem causa não deixa fechar o período) e ficheiro de referência da lista de faltas.
- **Requisitos:** CB-06, GL-04, EF-01.

### R12. Não se guardam senhas da AT nem dados reais

O Bate Certo nunca guarda credenciais do Portal das Finanças nem do homebanking dos clientes. O código, os testes e os dados de exemplo nunca têm dados reais: são fictícios (gerador de dados do ADR-005) ou da empresa de demonstração do Primavera.

- **Porquê:** sigilo profissional e RGPD. Uma senha guardada é um risco que o gabinete não precisa de correr, porque os ficheiros exportados chegam.
- **Como se prova:** revisão de cada PR, secret scanning e a origem dos dados de teste (ADR-005, secção 7).
- **Requisitos:** EF-03.

### R13. Cada proposta exporta-se uma só vez, salvo pedido explícito

Uma proposta de lançamento que já saiu num TXT não volta a sair noutro, a não ser que um utilizador peça para a reexportar, com o motivo (por exemplo, a importação no Primavera falhou). Cada exportação fica registada.

Se for preciso anular uma proposta que já foi importada no Primavera (por exemplo, depois de reabrir o período), a proposta passa a **anulada** e o sistema propõe um estorno, que segue o caminho normal: aceitar, exportar, importar.

- **Porquê:** importar o mesmo TXT duas vezes no Primavera duplica os lançamentos. É o mesmo princípio do R4, mas na saída. E, como o Bate Certo não escreve no Primavera (R1), a única forma de corrigir um lançamento já importado é outro lançamento.
- **Como se prova:** unitário e invariante (gerar duas exportações seguidas sem pedido de reexportação nunca repete propostas).
- **Requisitos:** GL-03.

### R14. O SAF-T seguinte confirma o que foi exportado ⚠️

Quando chega um SAF-T novo, as linhas que correspondem a propostas exportadas ligam-se a essas propostas, que passam a **confirmadas no Primavera**. Não aparecem como pendentes novos, nem como lançamentos a propor outra vez.

Se o SAF-T novo mudar ou apagar um lançamento que está num emparelhamento aceite, o emparelhamento passa a precisar de revisão, com um alerta. Nunca se desfaz em silêncio.

- **Porquê:** sem isto, cada comissão exportada voltava como uma linha sem par, e o gabinete via o mesmo trabalho duas vezes ou lançava em dobro.
- ⚠️ **Por validar:** como reconhecer no SAF-T um lançamento que veio do ficheiro importado (número do documento, diário, descrição?). Depende do formato de importação do Primavera (#29).
- **Como se prova:** unitário e ficheiros de referência (um SAF-T de exemplo com as propostas importadas).
- **Requisitos:** GL-03.

### R15. Tudo o que se liga pertence à mesma empresa

Um emparelhamento só liga movimentos e linhas da mesma empresa e da mesma conta. Uma proposta só resolve pendentes da sua empresa. Um TXT só leva propostas de uma empresa. A importação de um extrato tem de ser da mesma empresa que a conta bancária.

- **Porquê:** é a separação dos dados (R3) dentro de cada operação, e o Primavera importa um TXT para uma empresa de cada vez.
- **Como se prova:** unitário (ligar elementos de empresas diferentes é recusado), logo na lógica de negócio, além da integração do R3.
  **Onde se confere** (#149): no domínio, as funções do emparelhamento (`emparelharUmParaUm` e `emparelharVariosParaUm`) e as sugestões para os pendentes (`sugerirParaPendentes`, #94), em `packages/dominio/src/bancaria/`, recebem a empresa e a conta bancária com as listas, e cada movimento e cada linha traz as suas; antes de procurar candidatos, recusam (com um erro) as listas com um elemento de outra empresa ou de outra conta. Na API e na base de dados, a separação é a do R3 (ADR-003).
- **Requisitos:** GL-01, GL-03.

### R16. As propostas de lançamento agrupam-se por dia do extrato ✅

As propostas de lançamento de uma conta bancária juntam-se num documento **por cada dia do extrato**. Dentro do documento, cada movimento do banco tem **a sua linha na conta 12**: por exemplo, uma comissão de 5 € e o seu imposto do selo são duas linhas no banco, cada uma com a sua contrapartida.

- **Porquê:** no Primavera, cada linha da conta 12 concilia-se à parte, por isso uma linha por movimento mantém a reconciliação fácil. Mas o Primavera não deixa alterar um documento enquanto houver linhas dele conciliadas (R7), por isso um erro obriga a despicar o documento todo. Um documento por mês tornava cada erro muito caro; um por movimento enchia a contabilidade de documentos. Um por dia é o que o gabinete já faz hoje (documento "Extrato" por data). Decidido a 2026-11-17, em vez de um lançamento por mês.
- ⚠️ **Por validar:** se o formato de importação do Primavera aceita vários movimentos da conta 12 num só documento, e se aparecem na reconciliação como linhas separadas (#29).
- **Como se prova:** unitário (as propostas de dias diferentes nunca ficam no mesmo documento; cada movimento tem uma linha da conta 12) e ficheiros de referência do ficheiro de importação.
- **Requisitos:** CB-03, CB-04, GL-03.

## 5. Estados

| Entidade | Estados | Quem muda |
|---|---|---|
| Emparelhamento | sugerido → aceite → desfeito · sugerido → rejeitado · aceite → por rever (R14) · (sem dúvida) aceite pelo sistema → desfeito | O sistema junta os pares sem dúvida e sugere os outros; uma pessoa aceita, rejeita ou desfaz (R2, R7). |
| Proposta de lançamento | proposta → aceite → exportada → confirmada no Primavera · proposta → rejeitada · exportada ou confirmada → anulada | O sistema propõe; uma pessoa aceita ou anula; a exportação e o SAF-T seguinte mudam o resto (R2, R13, R14). |
| Período | aberto → fechado → reaberto (volta a aberto) | Uma pessoa; a reabertura leva motivo (R10). |
| Pendente | aberto → resolvido | Resolve-se com um emparelhamento, uma proposta aceite ou uma decisão da pessoa (R11). |
| Documento em falta | em falta → pedido → recebido · em falta → pedido → sem documento | Uma pessoa. "Sem documento" corresponde às despesas não documentadas (CB-06). |

## 6. Ligação aos requisitos

| Requisito | Entidades | Regras |
|---|---|---|
| CB-01 Complementar a conciliação do Primavera | Período | R1, R10 |
| CB-02 Ler extratos | Importação, Movimento | R4 |
| CB-03 Tratar movimentos de TPA | Emparelhamento, Proposta de lançamento | R6 (TPA, nível 3), R7, R16 |
| CB-04 Propor lançamentos de comissões e encargos | Regra de classificação, Proposta de lançamento | R6, R8, R9, R16 |
| CB-05 Emparelhar por valor e data | Emparelhamento | R5, R6 |
| CB-06 Movimentos sem documento | Pendente, Documento em falta | R11 |
| CT-01 a CT-03 Terceiros | ⚠️ ainda não modelado | R17 a R20 ⚠️ (portadas da app, #66 e #68) |
| EF-01 Conferir o e-Fatura | ⚠️ ainda não modelado; Documento em falta | R11 |
| EF-02 Talões pequenos | ⚠️ ainda não modelado | — |
| EF-03 Sem credenciais da AT | — | R12 |
| GL-01, GL-09 Dimensão e onde ficam os dados | Gabinete, Empresa | R3, R10, R15 |
| GL-02 Primavera no servidor do gabinete | — | R1 |
| GL-03 Ficheiro de lançamentos | Proposta de lançamento, Exportação | R1, R9, R13, R14, R15, R16 |
| GL-04 Lista de documentos em falta | Pendente, Documento em falta | R11 |
| GL-05 Utilizadores em simultâneo | Utilizador | — |
| GL-06 Quem resolveu cada diferença | Utilizador | R2 |
| GL-07 Dashboard, GL-08 Acesso dos clientes | Fora deste rascunho | — |

## 7. Ainda por validar

As perguntas da sessão (#7) ficaram respondidas a 2026-11-17. Falta:

1. **Importar lançamentos no Primavera:** se o Primavera do gabinete importa lançamentos, em que formato, se os lançamentos importados aparecem na reconciliação bancária para se conciliarem, e como se reconhecem no SAF-T. Testa-se na empresa de demonstração (#29) (R13, R14, R16).
2. Confirmar com o gabinete a janela de 45 dias (60 nos cheques), a janela de procura (90 dias antes do início e 45 depois da data de referência) e os limites dos avisos da contabilidade (20 e 31 dias) (R6).
3. Que bancos dão o extrato de fecho de TPA, e como se encontram as comissões escondidas nos que não dão (R6).
4. Se há empresas que não se conciliam todos os meses (R10).
5. Os nomes que o gabinete dá às causas dos pendentes (R11).

## 8. Fora deste documento

- O esquema da base de dados: na fundação (E1, #16).
- A stack e os nomes no código: ADR-001 (#10).
- A forma técnica da separação dos dados: ADR-003 (#12).
- Que dados se guardam, por quanto tempo e quem os vê: ADR-004 (#13).
