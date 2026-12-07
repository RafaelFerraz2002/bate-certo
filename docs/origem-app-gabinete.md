# Origem: o que veio da app Gabinete

A **app Gabinete** é a aplicação interna do gabinete de contabilidade, feita pelo dono do gabinete, que autorizou reaproveitá-la. O Bate Certo não copia ficheiros: lê as regras da app e reescreve-as melhor feitas (dinheiro em cêntimos, lógica separada dos ecrãs, testes com dados fictícios).

**Regra (decidida pelo dono a 2026-12-05):** quando a app já tem uma regra, porta-se como está, como **provisória** (⚠️, num só sítio, para se mudar depois), com três exceções:
1. os erros encontrados na app não se portam;
2. onde a app contraria uma regra do `docs/modelo-dominio.md`, ganha o modelo;
3. nada que contrarie o ADR-004 (proteção de dados).

Cada regra portada fica registada aqui, com uma linha por regra ou função. O código portado leva também um cabeçalho com a origem (`CLAUDE.md`, Convenções).

| Bate Certo | Origem (app Gabinete) | Versão | O que mudou | Provisória? | Ticket |
|---|---|---|---|---|---|
| `abrirXmlDoZip` (`packages/ficheiros/src/zip/abrir-xml-do-zip.ts`) | `app/ccengine.js` (`unzipFirstXml`, `findCentral`); `app/server/lib/saftauto.js` (`xmlDoZip`) | 1.10.30 | Uma só implementação em vez de duas, pelo diretório central; devolve um *stream* do XML (descomprimido aos bocados com o `node:zlib`) em vez do XML inteiro em memória; erros em português, também para um diretório central que aponta para fora do ficheiro, para dados comprimidos danificados e para um `.xml` cifrado. | ⚠️ Lê só o primeiro `.xml`. | #69 |
