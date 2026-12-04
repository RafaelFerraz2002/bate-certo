# ADR-002: Alojamento e servidor

- **Estado:** Aceite
- **Data:** 2026-12-04
- **Ticket:** [#11](https://github.com/RafaelFerraz2002/bate-certo/issues/11) (épico [#1](https://github.com/RafaelFerraz2002/bate-certo/issues/1))
- **Requisitos:** GL-02 (Primavera num servidor no gabinete), GL-05 (3 a 5 utilizadores, também à distância), GL-09 (onde ficam os dados e segurança)

## Contexto

O ADR-001 decidiu a stack e que o Bate Certo corre **nativo, sem Docker**: no gabinete, um serviço do Windows com o Node e outro com o PostgreSQL 15 (ADR-001, secção 7). Deixou para aqui onde corre, como se instala e atualiza, como se fazem as cópias de segurança e onde se testa.

### Critérios de decisão

| Critério | O que sabemos |
|---|---|
| Servidor | Windows Server 2016 no gabinete, onde já corre o Primavera. É gerido pelo gabinete com a ajuda de um técnico externo. Só será atualizado depois de 2027 (GL-02). |
| Suporte do sistema | O suporte alargado do Windows Server 2016 acaba a **12/01/2027**. A partir daí, as atualizações de segurança só continuam com as **ESU** (Extended Security Updates, pagas), que a Microsoft oferece até janeiro de 2030 ([Microsoft](https://learn.microsoft.com/en-us/lifecycle/products/windows-server-2016)). O Node 24 LTS e o PostgreSQL 15 suportam o Windows Server 2016 (ADR-001). |
| Quem acede e de onde | 3 a 5 pessoas na rede do gabinete. **De fora, hoje, só o administrador do servidor, por VPN e ambiente de trabalho remoto do Windows** (dono, 2026-12-03). O questionário dizia que 2 de 3 pessoas trabalham também à distância ❓. |
| Cópias de segurança | Os backups do gabinete vão para uma **NAS** (um disco de rede) (dono, 2026-12-04). |
| Preferência do gabinete | O contabilista certificado aceitaria cloud na UE, mas prefere os dados no gabinete. Plano: primeiro no servidor do gabinete; depois de provado o valor, cloud e venda a outros gabinetes. |
| Sigilo | Dados fiscais e bancários de clientes (Estatuto da OCC, art. 72.º; ADR-003). Os detalhes de proteção são do ADR-004. |
| Quem testa | O dono trabalha num Mac com processador M1, que não corre bem o Windows Server 2016. As máquinas Windows do GitHub Actions são 2022 e 2025. |

## Opções consideradas

### A. No servidor do gabinete, já ✅

- **A favor:** é o que o gabinete prefere. Os dados não saem do gabinete. Não há custo mensal. A rede, a VPN e a NAS já existem. Fica ao lado do Primavera, de onde vêm os SAF-T e para onde vão os ficheiros de importação.
- **Contra:** depende de um servidor que deixa de ter atualizações de segurança gratuitas a 12/01/2027. A manutenção física fica com o gabinete. Testar no sistema real é mais difícil. O servidor é partilhado com o Primavera.

### B. Na cloud na UE, já ❌ (fica para mais tarde)

Uma máquina virtual com o PostgreSQL lá dentro, num fornecedor europeu (preços na secção 8).

- **A favor:** sistema operativo atualizado, backups do fornecedor, acesso de qualquer sítio, caminho direto para a venda a outros gabinetes.
- **Contra:** o gabinete prefere os dados em casa. Acesso de fora significa exposição à internet: login forte, segundo fator, vigilância. Exige um contrato de subcontratação (RGPD, art. 28.º) antes de lá pôr dados reais. Custo mensal.
- **Rejeitada por agora:** o piloto é para um gabinete que prefere os dados em casa. Fica como passo seguinte, quando se provar o valor.

### C. Uma máquina nova no gabinete (Linux ou Windows atual) ❌

- **A favor:** sistema suportado, sem depender do fim do Windows Server 2016.
- **Contra:** obriga o gabinete a comprar e gerir mais uma máquina, e ainda sem o produto ter provado o valor. O custo depende da máquina e do técnico e não foi orçamentado ⚠️. Fica como saída se o servidor não for atualizado a tempo (secção 7).

## Decisão

**O Bate Certo corre no servidor do gabinete, só na rede local, com dois serviços do Windows, cópias de segurança diárias para a NAS e um pacote de instalação que se atualiza com um script. A cloud fica para depois, com os preços de referência já vistos.**

### 1. Serviços e pastas

| Peça | Como |
|---|---|
| **App (Node 24 LTS)** | Serviço do Windows com o **WinSW 2.12.0** (`WinSW.NET461.exe`), a última versão estável do ramo 2, que corre com o .NET Framework 4.6.2 que já vem no Windows Server 2016. Reinicia sozinho em caso de falha (`onfailure restart`) e roda os seus logs por tamanho e data. Licença MIT ([WinSW](https://github.com/winsw/winsw)). A versão fica fixa no pacote. As 2.13 e 2.14 (novembro de 2026, depois de três anos paradas) só se adotam depois de provadas, pela mesma razão por que se rejeita a Servy. O ADR-001 deixou esta escolha para a M1 ⚠️; antecipa-se aqui porque decide como se instala. |
| **PostgreSQL 15** | Serviço do Windows instalado com o instalador oficial (EDB). Só aceita ligações locais (`listen_addresses = 'localhost'`, o valor por omissão), porque só a app lhe fala ([PostgreSQL](https://www.postgresql.org/docs/15/runtime-config-connection.html)). |
| **Node** | O Node vai dentro do pacote da app (um `node.exe` da versão certa), para não depender do que estiver instalado no servidor. Traz o seu próprio OpenSSL, por isso o HTTPS não depende do Windows. |
| **Contas do Windows** | O serviço corre com uma conta local própria (`batecerto`), sem privilégios de administrador. A tarefa de backup corre com outra conta própria (`batecerto-backup`), a única com escrita na pasta da NAS. Com domínio do Windows ❓, passam a contas do domínio. |

Rejeitados para o serviço:
- **NSSM:** sem versões desde 2017 e com problemas conhecidos no Windows Server 2016 sem a versão de pré-lançamento.
- **node-windows:** parado desde 2024 e usa o WinSW por dentro.
- **Servy:** mantido e com interface gráfica, mas recente e com versões semanais, ou seja, menos provas dadas.
- **Tarefa agendada, como a app interna do gabinete:** não reinicia sozinha em caso de falha.

Pastas (a unidade exata escolhe-se na instalação, de preferência um disco de dados e não o do sistema ⚠️):

```
BateCerto\
  app\          versão instalada (substituída em cada atualização)
  app-anterior\ versão anterior, para voltar atrás
  dados\        ficheiros importados (PDF, SAF-T, CSV) e exportações
  config\       configuração e segredos (só o serviço e os administradores leem)
  logs\         logs da app (pino) e do WinSW
  backups\      cópias locais, antes de seguirem para a NAS
```

### 2. Rede e acesso

- **Só na rede do gabinete.** A app escuta numa porta do servidor e a firewall do Windows só a abre à rede local. Nunca fica exposta à internet: sem reencaminhamento de portas no router.
- **De fora, pela VPN que já existe.** Quem estiver ligado à VPN abre o Bate Certo no browser como se estivesse no gabinete. Não há nada novo para instalar nem para proteger. Se as outras pessoas vierem a trabalhar no Bate Certo a partir de casa, o gabinete dá-lhes acesso à VPN ❓. A app não muda.
- **HTTPS obrigatório, mesmo na rede local.** Sem ele, as passwords e os dados fiscais passam em claro pela rede. O certificado depende de o gabinete ter domínio do Windows (Active Directory) ❓, uma pergunta para o técnico:
  - **Com domínio:** a autoridade de certificados da Microsoft (AD CS) emite o certificado, e os PCs confiam nele automaticamente ([MS Learn](https://learn.microsoft.com/en-us/windows-server/identity/ad-cs/active-directory-certificate-services-overview)).
  - **Sem domínio:** uma autoridade de certificados própria do Bate Certo, criada na instalação, cuja raiz se instala uma vez em cada PC (3 a 5). O Chrome, o Edge e o Firefox confiam nas raízes instaladas no Windows ([Chrome](https://chromium.googlesource.com/chromium/src/+/main/net/data/ssl/chrome_root_store/faq.md), [Firefox](https://support.mozilla.org/kb/setting-certificate-authorities-firefox)).
  - **O Node lê o certificado de ficheiros** (PEM ou PFX) em `config\certificados\`, e não do arquivo de certificados do Windows. Com o AD CS, o certificado pede-se e exporta-se para essa pasta. Com a autoridade própria, a chave da raiz não fica no servidor: guarda-se fora dele, com o dono e o administrador do gabinete ⚠️, e no servidor só fica o certificado da app. Em ambos os casos, o `atualizar.ps1` avisa um mês antes de o certificado caducar.
  - **Porta:** a 443 se estiver livre. Se o Primavera ou o IIS já a usarem ❓, outra (por exemplo 8443). Confirma-se na instalação.
  - Rejeitados: **sem HTTPS** (dados em claro); **certificado autoassinado** (aviso do browser todos os dias, e as pessoas habituam-se a ignorar avisos); **mkcert** (o próprio autor diz que é para desenvolvimento, não para produção).
  - O Node serve o HTTPS diretamente, sem IIS nem outro servidor à frente (ADR-001, secção 3).

### 3. Configuração e segredos

- Num ficheiro em `config\`, com permissões do Windows que só deixam ler o utilizador do serviço e os administradores. **Nunca no repositório** (CLAUDE.md).
- Inclui a ligação à base de dados com o utilizador da aplicação (ADR-003, secção 5), a chave das sessões e o caminho das pastas.
- A password do utilizador de administração da base de dados (ADR-003) não fica nesta configuração: só nas tarefas de backup e de atualização (secções 4 e 5).

### 4. Instalação e atualizações

- **O pacote:** o CI gera, para cada versão, um `.zip` com o `node.exe`, a app compilada (API + web), as migrações e os scripts de PowerShell. Fica nos *releases* do GitHub. O repositório é público, mas o pacote não leva dados nem segredos.
- **Primeira instalação:** um script `instalar.ps1`, corrido como administrador no servidor:
  1. verifica a versão do Windows e do PostgreSQL;
  2. cria as pastas, os dois utilizadores da base de dados (ADR-003) e a configuração;
  3. cria o certificado (secção 2);
  4. regista o serviço e a regra da firewall;
  5. agenda o backup (secção 5).
- **Atualização:** um script `atualizar.ps1`:
  1. faz um backup completo antes de tudo;
  2. para o serviço;
  3. guarda a versão atual em `app-anterior\`;
  4. instala a nova;
  5. corre as migrações com o utilizador de administração;
  6. arranca o serviço e confirma que responde (um endereço de "estado" da app).

  Se alguma coisa falhar, volta à versão anterior e restaura o backup feito no passo 1.
- **Quem atualiza:** o dono do projeto, por VPN e ambiente de trabalho remoto, fora do horário de trabalho do gabinete. Antes, testa na instalação de teste (secção 6).
- **Atualizações automáticas:** rejeitadas. Num servidor com o Primavera, uma atualização sem ninguém a ver pode parar o trabalho do gabinete.

### 5. Cópias de segurança

- **Diariamente, de madrugada**, uma tarefa agendada do Windows:
  - `pg_dump -Fc` da base de dados (formato comprimido, que permite restaurar só uma tabela), com o utilizador de administração do ADR-003, que ignora a RLS ([PostgreSQL](https://www.postgresql.org/docs/15/app-pgdump.html));
  - `pg_dumpall --globals-only --no-role-passwords` para os utilizadores da base de dados. Sem as passwords, porque lê-las exige um superutilizador. Num restauro, o `instalar.ps1` volta a definir as passwords;
  - cópia da pasta `dados\` (os ficheiros importados);
  - envio de tudo para a **NAS**.
- **A password do `pg_dump`** não fica no script: fica num `pgpass.conf` em `config\backup\`, indicado pela variável `PGPASSFILE`, numa pasta que só a conta `batecerto-backup` e os administradores leem ([PostgreSQL](https://www.postgresql.org/docs/15/libpq-pgpass.html)). O Windows não verifica as permissões deste ficheiro, por isso são as permissões da pasta que o protegem. A credencial da NAS fica no Gestor de Credenciais do Windows dessa conta.
- **Cifra das cópias:** na NAS, as cópias ficam como saem do `pg_dump`. Se devem ser cifradas, e onde fica a chave, decide-se no ADR-004, com o BitLocker. Uma chave perdida torna os backups inúteis.
- **Quanto se guarda:** 7 cópias diárias, 4 semanais e 12 mensais. ⚠️ É uma boa prática, não uma regra; o prazo legal de conservação (10 anos) é da contabilidade, não destas cópias, e trata-se no ADR-004.
- **Teste de restauro uma vez por mês:** restaurar a cópia mais recente numa base de dados temporária e comparar o número de linhas. Sem este teste, não se sabe se os backups servem. Fica numa checklist e, mais tarde, num script.
- **Fora do gabinete ❓:** uma NAS no mesmo edifício não protege de incêndio, roubo ou de um vírus que cifre a rede. Recomenda-se:
  - que a NAS guarde versões antigas (snapshots), que um vírus no servidor não consiga apagar;
  - uma cópia cifrada fora do gabinete (por exemplo, a NAS a copiar para a cloud, ou um disco que roda e vai para casa).

  Decide-se com o gabinete e o técnico.
- O PITR (restaurar até um minuto concreto, com o diário de alterações do PostgreSQL) é rejeitado por agora: é mais complexo, e perder no máximo um dia de trabalho é aceitável, porque os ficheiros de origem (extratos, SAF-T) continuam a existir ⚠️.

### 6. Onde se testa antes do servidor real

- **Testes automáticos no CI**, nas máquinas Windows do GitHub (2022/2025) e em Linux (ADR-001, secção 6). Apanham quase tudo o que depende do Windows: caminhos, serviço, scripts de PowerShell.
- **Uma instalação de teste no próprio servidor**, à parte da real: outra pasta, outra porta, outro serviço e outra base de dados no mesmo PostgreSQL, com os seus próprios utilizadores, só com **dados fictícios ou da empresa de demonstração**. Para não pesar no servidor do Primavera, o serviço de teste só está ligado enquanto se testa. Cada versão nova passa primeiro por ela, e é aí que se faz a importação na empresa de demonstração do Primavera, como o ADR-005 pede.
- **Rejeitado:**
  - uma máquina virtual com o Windows Server 2016 no Mac do dono: o M1 não a corre bem;
  - uma máquina virtual na Azure só para testes: funciona, mas é mais uma coisa para manter e pagar, quando o servidor real já está disponível para uma instalação de teste. Fica como opção se o gabinete não quiser a instalação de teste no servidor.

### 7. O fim do suporte do Windows Server 2016

A 12/01/2027 o servidor deixa de ter atualizações de segurança gratuitas, antes de o gabinete o atualizar (depois de 2027). Isto pesa no Primavera tanto como no Bate Certo.

- **Ponte possível: as ESU.** A Microsoft vende atualizações de segurança para o Windows Server 2016 durante mais três anos, de janeiro de 2027 a janeiro de 2030 ([Microsoft](https://learn.microsoft.com/en-us/lifecycle/products/windows-server-2016)). O preço para o 2016 ainda não está publicado ⚠️. A decisão é do gabinete e do técnico ❓, e vale para o servidor inteiro, não só para o Bate Certo.

- **Reduz o risco:**
  - o Bate Certo só está na rede local (secção 2);
  - o PostgreSQL só aceita ligações locais;
  - o HTTPS cifra o que passa na rede;
  - o disco fica cifrado com o BitLocker (ADR-004).
- **Recomenda-se ao gabinete** antecipar a atualização do servidor, ou pelo menos planeá-la. Quando o servidor mudar de versão, o PostgreSQL sobe também (ADR-001).
- **Saída, se for preciso:** a opção C (outra máquina no gabinete) ou a B (cloud), com o mesmo pacote. A app não depende de nada específico do Windows Server 2016.

### 8. Cloud, mais tarde

Para quando o Bate Certo for vendido a outros gabinetes (M5). Preços consultados a 03/12/2026, sem IVA:

| Fornecedor | Máquina 2 vCPU / 4 GB | PostgreSQL gerido mais pequeno | Custo estimado de um gabinete (PostgreSQL na máquina + backups) |
|---|---|---|---|
| [OVHcloud](https://www.ovhcloud.com/en-ie/vps/) (França) | VPS-1: 3,81 €/mês com compromisso de 12 meses, 4,49 €/mês sem compromisso; um backup diário incluído | cerca de 54 €/mês ⚠️ | cerca de 4,60 €/mês: o VPS sem compromisso mais ~20 GB de armazenamento de objetos para a cópia fora da máquina |
| [Hetzner](https://www.hetzner.com/cloud/regular-performance) (Alemanha, Finlândia) | CPX22: 16,99–19,99 €/mês; o [CX23](https://www.hetzner.com/cloud/cost-optimized) custaria 5,99 €/mês, mas está indisponível | não tem | cerca de 24 €/mês com o CPX22 e backups |
| Scaleway (França) | DEV1-M: cerca de 14,74 €/mês | cerca de 11,39 €/mês, mais disco | cerca de 19 €/mês ⚠️ |
| Azure (Países Baixos), referência | B2s: cerca de 32 €/mês | cerca de 13 €/mês, mais disco | cerca de 44 €/mês |

Os preços da OVH e da Hetzner vêm das páginas de preços. As páginas da Scaleway não deixaram ser lidas, por isso os preços da Scaleway e da Azure vêm das APIs públicas de preços dos próprios fornecedores ([Scaleway](https://api.scaleway.com/product-catalog/v2alpha1/public-catalog/products), [Azure](https://prices.azure.com/api/retail/prices)), convertidos de preço à hora (× 730 h). Confirmam-se de novo no ADR da M5, porque os preços mudam.

- **Recomendação para essa altura:** uma máquina virtual na UE com o PostgreSQL lá dentro e backups cifrados para armazenamento de objetos noutro sítio. O PostgreSQL gerido só compensa com vários gabinetes.
- **Antes de lá pôr dados reais:** o contrato de subcontratação (RGPD, art. 28.º) com o fornecedor.
- **A decisão concreta** fica para um ADR novo na M5. Abrir a app à internet obriga também a um segundo fator no login.

## Consequências

- **Mais fácil:**
  - Os dados não saem do gabinete.
  - Não há custo mensal.
  - Usa a VPN e a NAS que o gabinete já tem.
  - Instalar e atualizar é um script, com volta atrás.
  - O mesmo pacote serve para outra máquina ou para a cloud.
- **Mais difícil:**
  - As atualizações são manuais e dependem do dono.
  - O HTTPS na rede local obriga a tratar de certificados.
  - Os testes no sistema real dependem da instalação de teste no servidor do gabinete.
- **Riscos:**
  - O fim do suporte do Windows Server 2016 (secção 7).
  - Uma NAS sem cópia fora do gabinete (secção 5).
  - O servidor ser partilhado com o Primavera: o Bate Certo tem de gastar pouca memória e processador (o OCR corre em segundo plano, com o pg-boss, um extrato de cada vez ⚠️, a medir na M2).
- **Por confirmar com o gabinete e o técnico (❓):**
  - se há domínio do Windows;
  - as ESU do Windows Server 2016, ou a data da atualização do servidor;
  - se a porta 443 está livre no servidor;
  - se as outras pessoas vão usar o Bate Certo de casa, e por isso precisam de VPN;
  - a cópia fora do gabinete e os snapshots da NAS;
  - se o servidor tem o chip TPM (ADR-004);
  - a disponibilidade para uma instalação de teste no servidor.
- **Para a M1:** os scripts `instalar.ps1` e `atualizar.ps1`, a configuração do WinSW, o pacote no CI e a checklist de restauro.
- **Para o ADR-004:** BitLocker, retenção legal, registo de ações e logs sem dados fiscais.
