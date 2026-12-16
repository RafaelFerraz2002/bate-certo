// Os ficheiros fictícios dos testes da demonstração ao gabinete (#189), escritos aqui (ADR-005,
// secção 7): um SAF-T de contabilidade e extratos em MT940 de uma empresa inventada, com os casos da
// demonstração (um par exato, uma comissão por lançar, um pagamento agrupado, dígitos trocados, sinal
// trocado, um lançamento duplicado, um cheque por descontar, um lançamento depois da data e um cheque
// do período anterior que explica a diferença de abertura). O NIF e os IBAN têm o dígito de controlo
// inválido.

import { crc32 } from 'node:zlib';

const NAMESPACE = 'urn:OECD:StandardAuditFile-Tax:PT_1.04_01';

/** O IBAN do extrato: tem os algarismos 5678 do nome da conta 12101. */
export const IBAN_FICTICIO = 'PT50000000001234567812345';
export const OUTRO_IBAN_FICTICIO = 'PT50000000009999888877776';

interface LinhaFicticia {
  readonly conta: string;
  readonly lado: 'D' | 'C';
  readonly valor: string;
  readonly descricao?: string;
}

interface LancamentoFicticio {
  readonly id: string;
  readonly data: string;
  readonly descricao: string;
  readonly linhas: readonly LinhaFicticia[];
}

/** Um movimento na conta 12101, com a contrapartida na 21 ou na 22. */
const naConta = (
  id: string,
  data: string,
  lado: 'D' | 'C',
  valor: string,
  descricao: string,
): LancamentoFicticio => ({
  id,
  data,
  descricao,
  linhas: [
    { conta: '12101', lado, valor, descricao },
    { conta: lado === 'D' ? '211' : '221', lado: lado === 'D' ? 'C' : 'D', valor },
  ],
});

/** Os lançamentos da conta 12101 do exemplo dos testes. */
export const LANCAMENTOS_FICTICIOS: readonly LancamentoFicticio[] = [
  naConta('BAN 1', '2026-10-28', 'C', '60.00', 'Cheque 99 a fornecedor E'),
  naConta('BAN 2', '2026-11-03', 'D', '500.00', 'Recebimento cliente A'),
  naConta('BAN 3', '2026-11-04', 'D', '500.00', 'Recebimento cliente A'),
  naConta('BAN 4', '2026-11-09', 'C', '100.00', 'Pagamento fornecedor F'),
  naConta('BAN 5', '2026-11-09', 'C', '200.00', 'Pagamento fornecedor G'),
  naConta('BAN 6', '2026-11-15', 'C', '43.50', 'Pagamento fornecedor B'),
  naConta('BAN 7', '2026-11-20', 'C', '80.00', 'Recebimento cliente C'),
  naConta('BAN 8', '2026-11-25', 'C', '250.00', 'Cheque 123 a fornecedor H'),
  naConta('BAN 9', '2026-12-02', 'D', '120.00', 'Recebimento cliente D'),
];

const conta = (id: string, descricao: string, categoria: string, abertura = '0.00'): string =>
  `<Account><AccountID>${id}</AccountID><AccountDescription>${descricao}</AccountDescription>` +
  `<OpeningDebitBalance>${abertura}</OpeningDebitBalance><OpeningCreditBalance>0.00</OpeningCreditBalance>` +
  `<ClosingDebitBalance>0.00</ClosingDebitBalance><ClosingCreditBalance>0.00</ClosingCreditBalance>` +
  `<GroupingCategory>${categoria}</GroupingCategory></Account>`;

const linhaXml = ({ conta: id, lado, valor, descricao }: LinhaFicticia, i: number): string => {
  const elemento = lado === 'D' ? 'DebitLine' : 'CreditLine';
  const montante = lado === 'D' ? 'DebitAmount' : 'CreditAmount';
  const texto = descricao === undefined ? '' : `<Description>${descricao}</Description>`;
  return `<${elemento}><RecordID>${i + 1}</RecordID><AccountID>${id}</AccountID>${texto}<${montante}>${valor}</${montante}></${elemento}>`;
};

const transacaoXml = ({ id, data, descricao, linhas }: LancamentoFicticio): string =>
  `<Transaction><TransactionID>${data} ${id}</TransactionID><Period>${Number.parseInt(data.slice(5, 7), 10)}</Period>` +
  `<TransactionDate>${data}</TransactionDate><Description>${descricao}</Description>` +
  `<DocArchivalNumber>${id}</DocArchivalNumber><Lines>${linhas.map(linhaXml).join('')}</Lines></Transaction>`;

/** O SAF-T de contabilidade fictício de 2026, com a abertura de 1 000,00 € na conta 12101. */
export function saftFicticio(
  lancamentos: readonly LancamentoFicticio[] = LANCAMENTOS_FICTICIOS,
): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<AuditFile xmlns="${NAMESPACE}">
<Header><AuditFileVersion>1.04_01</AuditFileVersion><TaxRegistrationNumber>500000001</TaxRegistrationNumber>
<TaxAccountingBasis>C</TaxAccountingBasis><CompanyName>Empresa Inventada de Exemplo, Lda</CompanyName>
<FiscalYear>2026</FiscalYear><StartDate>2026-01-01</StartDate><EndDate>2026-12-31</EndDate></Header>
<MasterFiles><GeneralLedgerAccounts>
${conta('12', 'Depósitos à ordem', 'GR')}
${conta('12101', 'Depósitos à ordem - Banco Exemplo 5678', 'GM', '1000.00')}
${conta('12102', 'Depósitos à ordem - Outro Banco', 'GM')}
${conta('211', 'Clientes', 'GM')}
${conta('221', 'Fornecedores', 'GM')}
</GeneralLedgerAccounts></MasterFiles>
<GeneralLedgerEntries><NumberOfEntries>${lancamentos.length}</NumberOfEntries>
<Journal><JournalID>BAN</JournalID><Description>Bancos</Description>
${lancamentos.map(transacaoXml).join('\n')}
</Journal></GeneralLedgerEntries>
</AuditFile>`;
}

/** Um movimento do MT940: a data (AAMMDD), C ou D, o montante (1234,56) e o descritivo. */
export type MovimentoMt940 = readonly [
  data: string,
  lado: 'C' | 'D',
  montante: string,
  texto: string,
];

export const MOVIMENTOS_FICTICIOS: readonly MovimentoMt940[] = [
  ['261103', 'C', '500,00', 'TRF RECEBIDA CLIENTE A'],
  ['261105', 'D', '1,50', 'COMISSAO MANUTENCAO CONTA'],
  ['261110', 'D', '300,00', 'TRF PAGAMENTO AGRUPADO'],
  ['261115', 'D', '45,30', 'TRF PAGAMENTO FORNECEDOR B'],
  ['261120', 'C', '80,00', 'TRF RECEBIDA CLIENTE C'],
  ['261128', 'C', '120,00', 'TRF RECEBIDA CLIENTE D'],
];

/** Um MT940 de um só extrato. */
export function mt940Ficticio({
  iban = IBAN_FICTICIO,
  inicial = 'C261031EUR1000,00',
  final = 'C261130EUR1353,20',
  movimentos = MOVIMENTOS_FICTICIOS,
}: {
  iban?: string;
  inicial?: string;
  final?: string;
  movimentos?: readonly MovimentoMt940[];
} = {}): string {
  const linhas = movimentos.flatMap(([data, lado, montante, texto], i) => [
    `:61:${data}${data.slice(2)}${lado}${montante}NTRFNONREF//${String(i + 1).padStart(4, '0')}`,
    `:86:${texto}`,
  ]);
  return [
    ':20:STMT20261130',
    `:25:${iban}`,
    ':28C:11/1',
    `:60F:${inicial}`,
    ...linhas,
    `:62F:${final}`,
    '-',
    '',
  ].join('\r\n');
}

/** Um ZIP sem compressão com um só ficheiro (o SAF-T dentro de um ZIP). */
export function zipComUmFicheiro(nome: string, conteudo: Uint8Array): Uint8Array {
  const nomeBytes = Buffer.from(nome, 'utf8');
  const crc = crc32(conteudo);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(conteudo.length, 18);
  local.writeUInt32LE(conteudo.length, 22);
  local.writeUInt16LE(nomeBytes.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(conteudo.length, 20);
  central.writeUInt32LE(conteudo.length, 24);
  central.writeUInt16LE(nomeBytes.length, 28);
  const inicioCentral = local.length + nomeBytes.length + conteudo.length;
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(1, 8);
  fim.writeUInt16LE(1, 10);
  fim.writeUInt32LE(central.length + nomeBytes.length, 12);
  fim.writeUInt32LE(inicioCentral, 16);
  return Buffer.concat([local, nomeBytes, conteudo, central, nomeBytes, fim]);
}

/** Um PDF de uma página sem texto (como uma digitalização sem imagem). */
export function pdfSemTexto(): Uint8Array {
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>',
    '<< /Length 0 >>\nstream\n\nendstream',
  ];
  let pdf = '%PDF-1.4\n';
  const posicoes: number[] = [];
  objetos.forEach((objeto, i) => {
    posicoes.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (const posicao of posicoes) pdf += `${String(posicao).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

export const bytes = (texto: string): Uint8Array => Buffer.from(texto, 'utf8');
