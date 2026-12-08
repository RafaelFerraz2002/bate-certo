# Origem: o que veio da app Gabinete

A **app Gabinete** é a aplicação interna do gabinete de contabilidade, feita pelo dono do gabinete, que autorizou reaproveitá-la. O Bate Certo não copia ficheiros: lê as regras da app e reescreve-as melhor feitas (dinheiro em cêntimos, lógica separada dos ecrãs, testes com dados fictícios).

**Regra (decidida pelo dono a 2026-12-05):** quando a app já tem uma regra, porta-se como está, como **provisória** (⚠️, num só sítio, para se mudar depois), com três exceções:
1. os erros encontrados na app não se portam;
2. onde a app contraria uma regra do `docs/modelo-dominio.md`, ganha o modelo;
3. nada que contrarie o ADR-004 (proteção de dados).

Cada regra portada fica registada aqui, com uma linha por regra ou função. O código portado leva também um cabeçalho com a origem (`CLAUDE.md`, Convenções).

| Bate Certo | Origem (app Gabinete) | Versão | O que mudou | Provisória? | Ticket |
|---|---|---|---|---|---|
| `packages/dinheiro/src/ler-valor.ts` (`lerValor`) | `app/parser.js`, `parseNum` | 1.10.30 | Separadores do GL-10 (`1.234` = 1 234,00 €; a app lia 12,34 €); `1,234` e `1.2345` dão erro; sem D/C nem lixo do OCR (ficam no #75); erro em português em vez de `null` | Não (o GL-10 é do gabinete) | #48 |
| `packages/dinheiro/src/formatar.ts` (`formatar`) | `app/parser.js`, `fmt` | 1.10.30 | Separador de milhares e `€` com espaço inseparável (GL-10); sinal mantido | Não | #48 |
| `abrirXmlDoZip` (`packages/ficheiros/src/zip/abrir-xml-do-zip.ts`) | `app/ccengine.js` (`unzipFirstXml`, `findCentral`); `app/server/lib/saftauto.js` (`xmlDoZip`) | 1.10.30 | Uma só implementação em vez de duas, pelo diretório central; devolve um *stream* do XML (descomprimido aos bocados com o `node:zlib`) em vez do XML inteiro em memória; erros em português, também para um diretório central que aponta para fora do ficheiro, para dados comprimidos danificados e para um `.xml` cifrado; ignora o lixo do macOS (entradas dentro de `__MACOSX/` e nomes a começar por `._`) e as pastas, que a app podia escolher como SAF-T (erro da app, decisão do dono no PR #103); não confunde a assinatura do fim do diretório escrita dentro do comentário do ZIP (entre os candidatos cujo comentário acaba no fim do ficheiro, fica o primeiro, de trás para a frente, com um diretório central coerente, que acaba antes do candidato e começa pela sua assinatura; se nenhum for coerente, o primeiro que acaba no fim; com bytes a mais depois do fim, fica o último candidato, como na app); confere o CRC-32 do XML descomprimido, aos bocados, com o do diretório central, e dá o erro de ficheiro danificado se não bater, com deflate e sem compressão (a app não o confere: desvio autorizado pelo dono, 2026-12-08, no PR #103). | ⚠️ Lê só o primeiro `.xml`. | #69 |
