# ADR-004: Proteção de dados, RGPD e sigilo profissional

- **Estado:** Aceite
- **Data:** 2026-12-04
- **Ticket:** [#13](https://github.com/RafaelFerraz2002/bate-certo/issues/13) (épico [#1](https://github.com/RafaelFerraz2002/bate-certo/issues/1))
- **Requisitos:** GL-06 (quem fez o quê), GL-08 (acesso dos clientes, mais tarde), GL-09 (onde ficam os dados e segurança)

## Contexto

O Bate Certo guarda e mostra dados fiscais e bancários dos clientes de um gabinete de contabilidade: extratos, movimentos, SAF-T, faturas, NIFs, IBANs e valores. Os ADRs anteriores já decidiram parte da proteção:

- **ADR-002:** a app só está na rede do gabinete, usa HTTPS, o PostgreSQL só aceita ligações locais e há backups diários.
- **ADR-003:** cada pessoa só vê as empresas que lhe estão atribuídas, e a separação é garantida duas vezes, na aplicação e na base de dados.

Este ADR fecha o resto: entrar na app, registo de ações, logs, cifra, retenção e o que nunca sai do gabinete.

### O que a lei e a Ordem exigem

| Fonte | O que diz | Consequência aqui |
|---|---|---|
| **Estatuto da OCC, art. 72.º, n.º 1, al. d)** | O contabilista certificado guarda segredo sobre os factos e documentos que conhece no exercício das funções. A quebra pode levar a suspensão (art. 89.º) ([Estatuto](https://occ.pt/sites/default/files/public/2024-09/Estatuto_2024.pdf)). | Os dados não saem do gabinete, e cada acesso tem dono. |
| **Código Deontológico da OCC, arts. 10.º e 13.º** | O sigilo estende-se aos colaboradores, com "as medidas adequadas" para o proteger. Pede precauções para evitar fugas de informação entre clientes (mesma fonte). | A separação por empresa (ADR-003) e o registo de ações (secção 3). |
| **RGPD, art. 5.º, n.º 1, al. c) e e)** | Minimização (só os dados necessários) e limitação da conservação (só o tempo necessário) ([RGPD](https://eur-lex.europa.eu/legal-content/PT/TXT/?uri=CELEX:32016R0679)). | Retenção com prazo e eliminação (secção 6). |
| **RGPD, art. 28.º** | Quem trata dados por conta de outro tem um contrato com instruções, confidencialidade, segurança e eliminação ou devolução no fim (mesma fonte). | O gabinete trata os dados dos seus clientes; o Bate Certo tem de permitir devolver e apagar os dados de uma empresa (secção 6). |
| **RGPD, art. 32.º** | Medidas de segurança adequadas ao risco, incluindo cifra, confidencialidade, capacidade de repor os dados e testes regulares (mesma fonte). | Cifra (secção 5), backups testados (ADR-002), registo (secção 3). |
| **RGPD, art. 33.º** | O responsável pelo tratamento comunica uma violação de dados pessoais à CNPD em 72 horas, salvo se for improvável que traga risco (n.º 1). O subcontratante avisa o responsável sem demora injustificada (n.º 2) (mesma fonte). | O registo de ações tem de permitir saber o que foi visto e por quem (secção 3). Quem avisa quem depende do papel do gabinete (abaixo). |
| **DL 28/2019, art. 19.º** | Os livros, registos e documentos de suporte da contabilidade guardam-se durante 10 anos. Os n.ºs 4 a 7 do art. 123.º do CIRC, citados muitas vezes, foram revogados por este DL ([Portal das Finanças](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/CIRC_2R/Pages/irc123.aspx)) ⚠️ (o DL não foi lido no Diário da República). | Prazo de retenção (secção 6). |

**O papel do gabinete no RGPD** ❓. Para um gabinete que trata os dados dos clientes segundo a sua lei profissional, as orientações europeias admitem tanto "responsável pelo tratamento" como "subcontratante" com instruções detalhadas do cliente ([EDPB, Diretrizes 07/2020](https://edpb.europa.eu/system/files/2023-10/edpb_guidelines_202007_controllerprocessor_final_pt.pdf), p. 18). Não muda nada na app, mas muda os contratos do gabinete com os clientes. Fica para o gabinete confirmar.

**O papel do dono do projeto** ❓. Tem acesso ao servidor por VPN e guarda chaves (secção 5). Se for colaborador do gabinete, está abrangido pelo sigilo e pelas instruções do gabinete. Se for externo, é subcontratante do gabinete e precisa de um contrato do art. 28.º, n.º 3, e não só de um acordo de confidencialidade. Nesse caso, se o gabinete também for subcontratante dos clientes, precisa ainda da autorização deles (art. 28.º, n.º 2).

## Opções consideradas

As escolhas deste ADR são várias e pequenas, por isso as alternativas rejeitadas estão em cada secção da decisão. As duas de fundo:

### A. Proteção proporcional, dentro do gabinete ✅

Login por pessoa, registo de ações, logs sem dados, cifra do disco e das cópias, retenção com prazo. Tudo sem serviços externos.

- **A favor:** cumpre o que a lei e a Ordem pedem, com o que já existe no servidor. Não há dados a sair do gabinete.
- **Contra:** depende de o gabinete cuidar do servidor e das chaves.

### B. Cifra ao nível de cada campo (pgcrypto ou na aplicação) ❌

Cifrar NIFs, IBANs e valores coluna a coluna, dentro da base de dados.

- **A favor:** quem copiar a base de dados sem a chave não lê esses campos.
- **Contra:** a conciliação compara e pesquisa valores, datas e descritivos: com tudo cifrado, ou não funciona, ou a chave tem de estar sempre no servidor, e então protege pouco. O próprio PostgreSQL avisa que, com o pgcrypto, os dados e as chaves passam em claro pelo servidor ([PostgreSQL](https://www.postgresql.org/docs/15/pgcrypto.html)). A cifra do disco (secção 5) protege contra o roubo do disco ou de uma cópia, que é o risco real.

## Decisão

### 1. Entrar na app

O ADR-001 e o ADR-003 deixaram o login sem ADR; fica decidido aqui.

- **Uma conta por pessoa**, com nome de utilizador e password. Nunca contas partilhadas: cada ação fica com o nome de quem a fez (GL-06).
- **Tudo dentro do NestJS, sem serviço de identidade externo** (ADR-001): o gabinete pode estar sem internet.
- **Passwords:**
  - guardadas só como *hash* Argon2id, uma impressão digital da password que não se consegue reverter, com os parâmetros mínimos da [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html): 19 MiB de memória, 2 passagens, 1 fio. A biblioteca escolhe-se na M1: o `crypto.argon2` do próprio Node (desde a 24.7, ainda experimental) evita uma dependência nativa no Windows ⚠️;
  - com pelo menos 15 caracteres, porque não há segundo fator nesta fase ([NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html), secção 3.1.1.2). Sem regras de "uma maiúscula e um símbolo" nem mudanças obrigatórias periódicas, que levam a passwords piores (mesma fonte). A mudança é obrigatória só quando há indício de que a password foi comprometida;
  - recusadas se estiverem numa lista de passwords conhecidas, que vem dentro do pacote, sem consultar a internet.
- **Tentativas falhadas:** depois de várias seguidas, a conta espera cada vez mais tempo antes de aceitar outra. Fica no registo (secção 3).
- **Esqueci-me da password:** o administrador do gabinete define uma password temporária, que a pessoa muda ao entrar. Não há recuperação por email. Se o único administrador se esquecer da sua, um script no servidor (`repor-admin.ps1`), corrido por um administrador do Windows, define-lhe uma temporária. Fica no registo.
- **Sessões:**
  - cookie `HttpOnly`, `Secure`, `SameSite=Strict`;
  - termina ao fim de 8 horas e depois de 30 minutos sem atividade ⚠️ (a ajustar com o gabinete);
  - sair termina a sessão no servidor, não só no browser.
- **Segundo fator:** não nesta fase, porque a app só está na rede local e de fora só se entra pela VPN (ADR-002). **Passa a obrigatório** se a app alguma vez ficar acessível pela internet (cloud, M5).

### 2. Quem vê o quê

É o ADR-003: o administrador vê todas as empresas e dá e retira os acessos; cada colaborador vê só as empresas atribuídas. Este ADR acrescenta que **descarregar ficheiros e exportar** também fica no registo (secção 3), porque é a forma de os dados saírem da app.

### 3. Registo de ações

- **O que fica registado:**
  - entradas na app, as bem-sucedidas e as falhadas, e saídas;
  - dar e retirar acessos e papéis (ADR-003);
  - importar e apagar ficheiros;
  - corrigir movimentos, com o valor antes e depois (CB-09);
  - aceitar e rejeitar propostas e emparelhamentos;
  - fechar e reabrir períodos, com o motivo (modelo de domínio);
  - exportar e descarregar ficheiros;
  - apagar uma empresa (secção 6).
- **Cada registo tem:** quem, quando, que empresa, que ação, que objeto e, nas correções, o antes e o depois.
- **Duas tabelas**, para respeitar o ADR-003:
  - o **registo da empresa** (correções, propostas, importações, exportações), com `empresa_id` e RLS, como qualquer tabela de negócio;
  - o **registo do gabinete** (entradas na app, acessos e papéis, empresas apagadas, eliminações por prazo), sem empresa, só visível para o administrador.
- **Só se acrescenta, nunca se altera.** O utilizador da aplicação na base de dados (ADR-003) só tem permissão para inserir e ler estas tabelas, não para alterar nem apagar. Nem um erro no código, nem alguém com a conta da app, consegue apagar o rasto.
- **A única exceção é a eliminação por prazo ou de uma empresa** (secção 6). É feita por uma função da base de dados que pertence ao utilizador de administração (ADR-003), e não pela app diretamente. A função apaga e escreve no registo do gabinete o que apagou (empresa, períodos, quantidades, quem pediu), sem os dados. Esse registo sobrevive à eliminação.
- **Quem o vê:** o administrador, no ecrã da app.
- **Para que serve:** responder a "quem viu ou mudou isto?", tanto no dia a dia (GL-06) como numa suspeita de violação de dados (RGPD, art. 33.º).
- **Rejeitado:** usar os logs técnicos (secção 4) como registo de ações. Os logs rodam e apagam-se, e não podem ter os dados de que o registo precisa.

### 4. Logs técnicos

- **Nunca com dados de clientes:** nada de NIFs, IBANs, nomes, descritivos de movimentos, valores ou conteúdo de ficheiros. Os logs levam identificadores (empresa 12, importação 345), não os dados.
- **Como se garante:**
  - o pino apaga campos conhecidos antes de escrever (`redact`) ([pino](https://getpino.io/#/docs/redaction));
  - os cabeçalhos com segredos (`cookie`, `authorization`) apagam-se também, porque o registo dos pedidos HTTP os inclui;
  - os erros registam o tipo e o sítio, nunca o pedido inteiro;
  - **um teste automático** corre os testes ponta a ponta com dados fictícios e falha se encontrar nos logs um NIF, um IBAN ou um valor desses dados.
- **Onde ficam:** no servidor, em `logs\` (ADR-002), rodados, guardados 90 dias ⚠️.
- **Rejeitado:** serviços externos de erros e de métricas (Sentry, Datadog e semelhantes). Mesmo com cuidado, um erro pode levar dados de clientes para fora do gabinete.

### 5. Cifra

| O quê | Como | Porquê |
|---|---|---|
| **Na rede** | HTTPS (ADR-002). | Passwords e dados não passam em claro. |
| **No disco do servidor** | **BitLocker** no disco com a pasta de dados do PostgreSQL (que o instalador põe por omissão em `C:\Program Files\…` e que na instalação se muda para este disco), os ficheiros importados, os ficheiros temporários dos uploads e as cópias locais. A chave de recuperação fica fora do servidor, guardada pelo administrador do gabinete e pelo dono do projeto ❓. | Protege contra o roubo do disco ou do servidor. O PostgreSQL recomenda este tipo de cifra para esse risco ([PostgreSQL](https://www.postgresql.org/docs/15/encryption-options.html)). |
| **Nas cópias de segurança** | Cada cópia é cifrada (AES-256) **antes de sair do servidor**, para a NAS ou para fora do gabinete. Fica decidido aqui o ponto que o ADR-002 deixou em aberto. A ferramenta escolhe-se na M1 (por exemplo, o 7-Zip ou o age, um só executável) ⚠️. A chave fica em `config\backup\` e tem uma cópia em papel ou pen, guardada fora do servidor em dois sítios ❓. O teste de restauro mensal (ADR-002) prova também que a chave funciona. | Uma NAS e um disco que vai para casa perdem-se ou são roubados. Sem a chave, uma cópia não se lê. |

- **BitLocker no Windows Server 2016:**
  - instala-se como funcionalidade (`Install-WindowsFeature BitLocker -IncludeAllSubFeature -IncludeManagementTools -Restart`) e exige um reinício ([Microsoft](https://learn.microsoft.com/en-us/windows/security/operating-system-security/data-protection/bitlocker/install-server));
  - **com TPM:** cifram-se o disco do sistema e o de dados, e o de dados desbloqueia-se sozinho em cada arranque. O desbloqueio automático de um disco de dados só funciona com o disco do sistema também cifrado ([FAQ do BitLocker](https://learn.microsoft.com/en-us/windows/security/operating-system-security/data-protection/bitlocker/faq));
  - **sem TPM** ❓, o disco do sistema precisa de uma pen de arranque (mesma fonte), e cada reinício, incluindo os das atualizações do Windows, fica à espera dela. As opções, a decidir com o técnico antes da M2:
    - a pen fica no servidor: arranca sozinho, mas quem levar o servidor leva também a chave;
    - só o disco de dados é cifrado e desbloqueia-se à mão, por VPN, depois de cada reinício. O PostgreSQL e o Bate Certo só arrancam depois disso, e as atualizações do Windows passam a reiniciar a horas combinadas;
    - EFS (a cifra de pastas do Windows) só nas pastas de dados: não precisa de TPM, mas protege menos e complica os backups.
- **Rejeitado:** cifra campo a campo (opção B).
- **Rejeitado:** cópias sem cifra na NAS. Seria mais simples, mas a NAS é exatamente o sítio por onde os dados podem sair do gabinete.
- **Risco:** perder a chave das cópias torna-as inúteis. Por isso há duas cópias da chave e o teste mensal.

### 6. Retenção e eliminação

- **Prazo:** os dados de cada empresa (ficheiros importados, movimentos, conciliações e registo de ações) guardam-se **10 anos** a contar do fim do ano a que dizem respeito, por omissão. É escolha minha ⚠️:
  - o prazo legal de 10 anos (DL 28/2019) aplica-se aos documentos de suporte da contabilidade, e os extratos são provavelmente documentos de suporte;
  - o trabalho de conciliação é um papel de trabalho do gabinete, e ainda não se sabe se o gabinete o quer tão tempo ❓;
  - na dúvida, guardar é reversível e apagar não é.
- **O prazo é uma definição do gabinete:** pode encurtá-lo, por exemplo para os ficheiros que já existem no arquivo do gabinete.
- **A unidade que se apaga é o período fechado de uma empresa**, do mais antigo para o mais recente. Um período só se apaga se nada o ligar a um período que fica: um cheque de dezembro emparelhado em janeiro (R10) ou um pendente que passou de ano (R11) seguram-no até o outro período também passar o prazo. O saldo inicial do primeiro período que fica é preservado, para que a cadeia de saldos (R4) continue a bater certo.
- **Eliminação automática:** uma tarefa (pg-boss) corre uma vez por mês e chama a função de eliminação (secção 3). Fica no registo do gabinete o que apagou, de que empresa e de que períodos, sem os dados.
- **Empresa que deixa de ser cliente** (RGPD, art. 28.º, n.º 3, al. g)): o administrador pode **exportar** tudo o que há dessa empresa e **apagá-la**, com confirmação dupla. Fica no registo do gabinete.
- **Nas cópias de segurança**, os dados apagados ficam até a rotação os eliminar: no máximo 12 meses, por causa das cópias mensais (ADR-002). Diz-se isto ao cliente quando se apaga uma empresa. Se for preciso restaurar uma cópia antiga, o script de restauro volta a aplicar as eliminações que estão no registo do gabinete, para que nada apagado regresse.
- **Rejeitado:** guardar para sempre. Contraria a limitação da conservação (RGPD, art. 5.º).

### 7. O que nunca sai do gabinete

- **Dados reais nunca vão para o desenvolvimento.** Nunca entram no repositório, em testes, no CI, em issues, no Notion nem em ferramentas de IA. Os dados de teste são fictícios ou da empresa de demonstração do Primavera (CLAUDE.md; ADR-005). Hoje há duas defesas: o hook do Claude Code no computador do dono, que pede confirmação antes de escrever um NIF ou IBAN válido, e o gitleaks, que procura segredos antes de cada commit (CLAUDE.md). O hook não corre nos commits. Por isso, **na M1 acrescenta-se um check no CI** que falha se encontrar um NIF ou IBAN com dígito de controlo válido fora da lista de fictícios autorizados.
- **Suporte e diagnóstico:** fazem-se no servidor do gabinete, por VPN (ADR-002), por quem está obrigado ao sigilo. Não se copiam bases de dados, ficheiros nem logs com dados reais para fora do gabinete. Se for preciso reproduzir um problema, reproduz-se com dados fictícios.
- **Nomes dos ficheiros importados:** guardam-se com um identificador e não com o nome original, que muitas vezes tem o nome do cliente. O nome original fica na base de dados, protegido pela RLS.
- **Dependências:** o Renovate e a auditoria de dependências no CI (ADR-001) reduzem o risco de uma biblioteca com falhas conhecidas. A app não manda nada para a internet. Uma dependência que tente fazê-lo é um alerta.

### 8. Violação de dados

- Se houver suspeita de violação (um acesso indevido, um disco perdido, um vírus), o administrador do gabinete decide com o registo de ações (secção 3) o que foi afetado.
- Se o gabinete for responsável pelo tratamento, comunica à CNPD em 72 horas, e aos titulares dos dados se for preciso (RGPD, arts. 33.º e 34.º). Se for subcontratante, avisa os seus clientes sem demora, e são eles que comunicam à CNPD ❓.
- O dono do projeto ajuda a ler o registo e os logs, no servidor.

### 9. Testes

Somam-se aos do ADR-003 e do ADR-005. São obrigatórios independentemente da cobertura:

- **Login:**
  - password errada recusada;
  - espera crescente depois de várias falhas;
  - sessão expirada recusada;
  - sair invalida a sessão.
- **Passwords:** só se guarda o hash, nunca a password; as passwords curtas ou conhecidas são recusadas.
- **Registo de ações:** cada ação da lista da secção 3 deixa registo, e o utilizador da aplicação não consegue alterar nem apagar registos.
- **Logs sem dados:** o teste da secção 4.
- **Retenção:**
  - a eliminação automática apaga só o que passou o prazo, e só da empresa certa;
  - não apaga um período ligado a outro que fica;
  - o registo da eliminação sobrevive.
- **Dados reais no repositório:** o check de NIF e IBAN no CI (secção 7).

## Consequências

- **Mais fácil:**
  - Responder a "quem viu ou mudou isto?".
  - Cumprir o sigilo e o RGPD com o que o servidor já tem.
  - Um disco ou uma cópia roubada não se lê.
  - Os logs podem ser vistos por quem dá suporte sem quebrar o sigilo.
- **Mais difícil:**
  - Guardar e não perder as chaves: a do BitLocker e a das cópias.
  - O registo de ações cresce, embora pouco a este volume.
  - Os logs sem dados tornam alguns erros mais difíceis de perceber: diagnostica-se no servidor.
- **Por confirmar com o gabinete (❓):**
  - o papel no RGPD e os contratos com os clientes;
  - o papel do dono do projeto (colaborador do gabinete ou externo, com contrato do art. 28.º);
  - se o servidor tem TPM;
  - quem guarda as chaves;
  - se o trabalho de conciliação se guarda 10 anos;
  - o tempo de sessão;
  - quem comunica uma violação.
- **Para a M1:** login, sessões, registo de ações (tabelas só de acrescentar), `redact` do pino, o teste dos logs e o check de NIF e IBAN no CI. A eliminação automática e a exportação de uma empresa podem ficar para a M2, antes de entrarem dados reais.
- **Antes do piloto com dados reais (M2):** BitLocker e cifra das cópias ligados, as chaves guardadas, e as perguntas ❓ respondidas pelo gabinete.
- **Mais tarde:** o acesso dos clientes do gabinete (GL-08) e o segundo fator na cloud (M5).
