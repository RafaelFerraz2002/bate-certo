import { createReadStream } from 'node:fs';
import { join } from 'node:path';

import { verificarSaft } from '@bate-certo/dominio';
import { describe, expect, it } from 'vitest';

import { lerLancamentos, lerSaftContabilidade } from '../index.ts';

// As verificações de integridade (#72, no domínio) correm sobre o que os dois leitores do SAF-T dão,
// sem conversões: o SAF-T fictício de referência (#70) passa pelos leitores e pelas verificações.

const REFERENCIA = join(import.meta.dirname, 'referencia', 'saft-contabilidade-ficticio.xml');

describe('verificarSaft sobre os leitores do SAF-T', () => {
  it('R4: o SAF-T de referência passa pelos leitores e pelas verificações', async () => {
    const saft = await lerSaftContabilidade(createReadStream(REFERENCIA));
    const verificacoes = await verificarSaft({
      ...saft,
      lancamentos: lerLancamentos(createReadStream(REFERENCIA)),
    });
    // O ficheiro foi escrito à mão para o leitor: os saldos dos clientes e fornecedores não batem
    // com o único lançamento, e os NIFs têm o dígito de controlo errado.
    expect(Object.fromEntries(verificacoes.map((v) => [v.codigo, v.resultado]))).toStrictEqual({
      'lancamentos-equilibrados': 'passou',
      'totais-do-cabecalho': 'passou',
      'balancete-equilibrado': 'falhou',
      'abertura-movimentos-fecho': 'falhou',
      'contas-agregadoras': 'passou',
      'datas-e-periodos': 'passou',
      'lancamentos-repetidos': 'passou',
      'nifs-validos': 'falhou',
      'nif-em-varias-contas': 'a_confirmar',
    });
    const porCodigo = new Map(verificacoes.map((v) => [v.codigo, v]));
    expect(porCodigo.get('totais-do-cabecalho')?.valores).toMatchObject({
      lancamentosNoCabecalho: 1,
      lancamentosCalculados: 1,
      debitoCalculado: 125035,
    });
    expect(porCodigo.get('contas-agregadoras')?.valores).toStrictEqual({
      contasAgregadoras: 2,
      agregadorasComDiferenca: 0,
    });
    expect(porCodigo.get('nifs-validos')?.valores).toStrictEqual({
      nifsVerificados: 4,
      nifsInvalidos: 4,
    });
    // O nome da ficha vai com a conta; a segunda ficha só tem espaços no nome (#139).
    expect(porCodigo.get('nifs-validos')?.itens).toStrictEqual([
      '2111001 Cliente Exemplo Um: NIF 500000003 com dígito de controlo inválido',
      '2111001: NIF 500000004 com dígito de controlo inválido',
      '2111002 Cliente sem morada: NIF 500000005 com dígito de controlo inválido',
      '2211001 Fornecedor Exemplo Dois: NIF 500000006 com dígito de controlo inválido',
    ]);
  });

  it('R4: as datas conferem-se com a data escrita, como a app: o apuramento de um exercício de julho a junho está dentro', async () => {
    // O leitor passa a data do período 13 a 31/12 (#71); a verificação usa a TransactionDate.
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<AuditFile xmlns="urn:OECD:StandardAuditFile-Tax:PT_1.04_01">
  <Header><TaxAccountingBasis>C</TaxAccountingBasis>
    <StartDate>2025-07-01</StartDate><EndDate>2026-06-30</EndDate></Header>
  <MasterFiles><GeneralLedgerAccounts>
    <Account><AccountID>6241</AccountID><GroupingCategory>GM</GroupingCategory>
      <ClosingDebitBalance>5.00</ClosingDebitBalance></Account>
    <Account><AccountID>111</AccountID><GroupingCategory>GM</GroupingCategory>
      <ClosingCreditBalance>5.00</ClosingCreditBalance></Account>
  </GeneralLedgerAccounts></MasterFiles>
  <GeneralLedgerEntries><Journal><JournalID>APU</JournalID><Transaction>
    <TransactionID>A1</TransactionID><Period>13</Period><TransactionDate>2026-06-30</TransactionDate>
    <Description>Regularização fictícia</Description>
    <Lines>
      <DebitLine><RecordID>1</RecordID><AccountID>6241</AccountID><DebitAmount>5.00</DebitAmount></DebitLine>
      <CreditLine><RecordID>2</RecordID><AccountID>111</AccountID><CreditAmount>5.00</CreditAmount></CreditLine>
    </Lines>
  </Transaction></Journal></GeneralLedgerEntries>
</AuditFile>`;
    async function* bytes(): AsyncGenerator<Uint8Array> {
      await Promise.resolve();
      yield new TextEncoder().encode(xml);
    }
    const saft = await lerSaftContabilidade(bytes());
    const verificacoes = await verificarSaft({ ...saft, lancamentos: lerLancamentos(bytes()) });
    expect(verificacoes.find((v) => v.codigo === 'datas-e-periodos')).toMatchObject({
      resultado: 'passou',
      itens: [],
    });
  });
});
