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
| `packages/dominio/src/comum/data-civil.ts`: `DataCivil`, `criarDataCivil`, `compararDatas`, `diasEntre`, `somarDias`, `diaAnterior`, `diaSeguinte`, `fimDoMes` | `app/recengine.js` (`toT`, `fromT`), `app/ccengine.js` (`days`, `dkey`), `app/template.html` (`prevDay`, `nextDay`), repetidos noutros ficheiros | 1.10.30 | Um só sítio para as datas; tipo `readonly` e validado (uma data impossível dá erro, em vez de passar para o mês seguinte); contas com dias inteiros, sem `Date`, sem fuso e sem aritmética sobre `AAAAMMDD` (a app usa `dkey ± 100` como "um mês"); sem relógio escondido. | Não | #64 |
| `packages/dominio/src/comum/data-primavera.ts`: `lerDataPrimavera`, `DATAS_PRIMAVERA` | `app/ccengine.js` (`pDate`) | 1.10.30 | Devolve a data validada e o período original (também nas datas normais e na série do Excel, com o mês); uma data impossível num formato conhecido dá erro (a app deixava passar, por exemplo, 30/02, e cortava o dia a 31); só os meses 13 a 15 passam a 31 de dezembro (um mês acima de 15 dá erro); nos meses 00 e 13 a 15 o dia escrito não conta, como na app. | ⚠️ Sim: meses 00 e 13–15 e o intervalo da série do Excel (20000 a 80000, exclusive) | #64 |
| `packages/dominio/src/comum/texto.ts` (`normalizarTexto`) | `app/recengine.js` e `app/ccengine.js`, `norm` | 1.10.30 | Existe uma só vez (a app repete-a em 3 ficheiros) | Não | #66 |
| `packages/dominio/src/comum/descritivos.ts` (`palavrasDoDescritivo`, `numerosDoDescritivo`, `termosDoDescritivo`, `afinidade`, `PALAVRAS_DE_PARAGEM`, `PESOS_AFINIDADE`) | `app/recengine.js`, `tokens`, `STOP`, `affinity` | 1.10.30 | Funções tipadas e puras; as palavras e os números também se veem à parte; a regra fica igual | Sim ⚠️: lista de paragem, tamanhos mínimos (4 caracteres, 3 algarismos) e pesos (2 e 1) | #66 |
| `packages/dominio/src/comum/numeros-de-documento.ts` (`numerosDeDocumento`, `numerosReferidos`, `numeroCompletoDoDocumento`, `todosOsNumeros`, `numerosCoincidem`) | `app/ccengine.js`, `docNumbers`, `refNumbers`, `fullDocNo`, `allNumbers`, `numMatch` | 1.10.30 | Funções tipadas e puras; a regra fica igual | Sim ⚠️ | #66 |
