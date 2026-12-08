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
| `packages/ficheiros/src/saft/ler-saft-contabilidade.ts` (`lerSaftContabilidade`) | `app/ccengine.js`, `fromSaft` (cabeçalho, `Account`, `Customer`/`Supplier`); `app/contas.js`, `lerSaft` | 1.10.30 | Um só leitor por streaming (`saxes`, ADR-001 §5) em vez de expressões regulares sobre o XML inteiro, em vários sítios; prefixos de namespace e todas as entidades do XML (a app lia vazio um SAF-T com prefixos); erros em português (XML mal formado, saldo inválido, SAF-T de faturação) | As regras de `regras-provisorias.ts` | #70 |
| `packages/ficheiros/src/saft/regras-provisorias.ts` | `app/ccengine.js`, `fromSaft` (contas GM ou sem categoria; primeiro NIF e primeira morada de cada conta; moradas vazias); `app/contas.js`, `lerSaft` (folha) | 1.10.30 | Iguais; a folha sem contas GM compara as contas ordenadas, em vez de cada uma com todas (o resultado é o mesmo) | ⚠️ Sim | #70 |
| `packages/ficheiros/src/xml/decodificar.ts` (`decodificarXml`) | `app/ccengine.js`, `decodeXml` | 1.10.30 | Decodifica aos bocados; o `encoding` só conta dentro da declaração `<?xml … ?>` (a app procurava-o em qualquer sítio dos primeiros 200 bytes), com aspas simples ou espaços à volta do `=` | Não | #70 |
| `packages/ficheiros/src/saft/montante.ts` (`lerMontante`) | `app/ccengine.js`, `cents` (valores do SAF-T) | 1.10.30 | Texto → `Cents` com o `lerValor` do pacote `dinheiro` (a app multiplicava por 100 um número com casas decimais); um valor com mais de 2 casas que não sejam zeros, ou que não seja um decimal do XML, dá erro em vez de ser arredondado ou dar `NaN` | ⚠️ Sim: um saldo vazio ou em falta conta como zero | #70 |
