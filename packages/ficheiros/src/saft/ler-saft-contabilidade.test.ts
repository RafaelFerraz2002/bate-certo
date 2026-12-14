import { Buffer } from 'node:buffer';
import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { describe, expect, it } from 'vitest';

// Pelo index.ts do pacote: confirma também que o leitor está exportado.
import { ErroSaft, lerSaftContabilidade } from '../index.ts';

// SAF-T de contabilidade fictícios, escritos ou gerados aqui (ADR-005, secção 7). Os NIF têm o
// dígito de controlo inválido.

const REFERENCIA = join(import.meta.dirname, 'referencia', 'saft-contabilidade-ficticio');
const NAMESPACE = 'urn:OECD:StandardAuditFile-Tax:PT_1.04_01';

async function* aosBocados(bytes: Uint8Array, tamanho = 16): AsyncGenerator<Uint8Array> {
  for (let i = 0; i < bytes.length; i += tamanho) {
    yield bytes.subarray(i, i + tamanho);
    await Promise.resolve();
  }
}

function ler(xml: string | Uint8Array, tamanho?: number) {
  const bytes = typeof xml === 'string' ? new TextEncoder().encode(xml) : xml;
  return lerSaftContabilidade(aosBocados(bytes, tamanho));
}

/** Um SAF-T de contabilidade mínimo, com as partes que cada teste quer. */
function saft({
  cabecalho = '<TaxRegistrationNumber>500000001</TaxRegistrationNumber>',
  contas = '',
  terceiros = '',
  lancamentos = '<GeneralLedgerEntries><NumberOfEntries>0</NumberOfEntries></GeneralLedgerEntries>',
  declaracao = '<?xml version="1.0" encoding="UTF-8"?>',
} = {}): string {
  return `${declaracao}
<AuditFile xmlns="${NAMESPACE}">
  <Header>${cabecalho}</Header>
  <MasterFiles>
    <GeneralLedgerAccounts>${contas}</GeneralLedgerAccounts>
    ${terceiros}
  </MasterFiles>
  ${lancamentos}
</AuditFile>`;
}

function conta(id: string, categoria: string | null, extra = ''): string {
  const cat = categoria === null ? '' : `<GroupingCategory>${categoria}</GroupingCategory>`;
  return `<Account><AccountID>${id}</AccountID><AccountDescription>Conta ${id}</AccountDescription>${extra}${cat}</Account>`;
}

describe('lerSaftContabilidade: ficheiro de referência', () => {
  it('o SAF-T fictício dá exatamente o JSON esperado', async () => {
    const esperado: unknown = JSON.parse(await readFile(`${REFERENCIA}.json`, 'utf8'));
    expect(await lerSaftContabilidade(createReadStream(`${REFERENCIA}.xml`))).toStrictEqual(
      esperado,
    );
  });

  it('o resultado não depende do tamanho dos bocados', async () => {
    const esperado: unknown = JSON.parse(await readFile(`${REFERENCIA}.json`, 'utf8'));
    const bytes = await readFile(`${REFERENCIA}.xml`);
    for (const tamanho of [1, 3, 200, 4096]) {
      expect(await ler(bytes, tamanho)).toStrictEqual(esperado);
    }
  });
});

describe('lerSaftContabilidade: cabeçalho', () => {
  it('lê a versão, a empresa, o NIF, o exercício, as datas e a morada', async () => {
    const { cabecalho } = await ler(
      saft({
        cabecalho: `<AuditFileVersion>1.04_01</AuditFileVersion>
          <TaxRegistrationNumber>500000001</TaxRegistrationNumber>
          <CompanyName>Empresa Inventada, SA</CompanyName>
          <CompanyAddress><AddressDetail>Rua Um</AddressDetail><City>Lugar</City>
            <PostalCode>9999-001</PostalCode></CompanyAddress>
          <FiscalYear>2024</FiscalYear><StartDate>2024-01-01</StartDate><EndDate>2024-12-31</EndDate>`,
      }),
    );
    expect(cabecalho).toStrictEqual({
      versao: '1.04_01',
      empresa: 'Empresa Inventada, SA',
      nif: '500000001',
      exercicio: 2024,
      inicio: '2024-01-01',
      fim: '2024-12-31',
      morada: 'Rua Um, 9999-001 Lugar',
    });
  });

  it('o que falta fica vazio, e o exercício sem número fica null', async () => {
    const { cabecalho } = await ler(
      saft({
        cabecalho: `<FiscalYear>dois mil</FiscalYear>
          <CompanyAddress><City>Só a cidade</City></CompanyAddress>`,
      }),
    );
    expect(cabecalho).toStrictEqual({
      versao: '',
      empresa: '',
      nif: '',
      exercicio: null,
      inicio: '',
      fim: '',
      morada: 'Só a cidade',
    });
  });

  it('não confunde a morada da empresa com as dos terceiros', async () => {
    const { cabecalho } = await ler(
      saft({
        terceiros: `<Customer><AccountID>211</AccountID>
          <BillingAddress><AddressDetail>Rua do Cliente</AddressDetail></BillingAddress></Customer>`,
      }),
    );
    expect(cabecalho.morada).toBe('');
  });
});

describe('lerSaftContabilidade: plano de contas', () => {
  it('converte os saldos do texto para cêntimos, sem números com casas decimais', async () => {
    const extra = `<OpeningDebitBalance>0.10</OpeningDebitBalance>
      <OpeningCreditBalance>0.20</OpeningCreditBalance>
      <ClosingDebitBalance>7654321.09</ClosingDebitBalance>
      <ClosingCreditBalance>0.3</ClosingCreditBalance>`;
    const { contas } = await ler(saft({ contas: conta('1211', 'GM', extra) }));
    expect(contas[0]).toMatchObject({
      aberturaDebito: 10,
      aberturaCredito: 20,
      fechoDebito: 765432109,
      fechoCredito: 30,
      saldoAbertura: -10,
      saldoFecho: 765432079,
    });
  });

  it('⚠️ entram só as contas de movimento (GM) e as sem categoria', async () => {
    const { contas } = await ler(
      saft({
        contas: [
          conta('1', 'GR'),
          conta('12', 'GA'),
          conta('121', 'GM'),
          conta('2', 'AR'),
          conta('28', null),
        ].join(''),
      }),
    );
    expect(contas.map((c) => [c.id, c.categoria, c.folha])).toEqual([
      ['121', 'GM', true],
      ['28', null, false],
    ]);
  });

  it('⚠️ sem nenhuma conta GM, as folhas são as contas sem subcontas', async () => {
    const { contas } = await ler(
      saft({ contas: ['21', '211', '2111', '22'].map((id) => conta(id, null)).join('') }),
    );
    expect(contas.map((c) => [c.id, c.folha])).toEqual([
      ['21', false],
      ['211', false],
      ['2111', true],
      ['22', true],
    ]);
  });

  it('uma conta sem descrição nem saldos fica com a descrição vazia e os saldos a zero', async () => {
    const { contas } = await ler(
      saft({
        contas:
          '<Account><AccountID>11</AccountID><GroupingCategory>GM</GroupingCategory></Account>',
      }),
    );
    expect(contas).toStrictEqual([
      {
        id: '11',
        descricao: '',
        aberturaDebito: 0,
        aberturaCredito: 0,
        fechoDebito: 0,
        fechoCredito: 0,
        saldoAbertura: 0,
        saldoFecho: 0,
        categoria: 'GM',
        codigoAgrupamento: null,
        folha: true,
      },
    ]);
  });

  it('guarda o GroupingCode, e uma categoria vazia conta como sem categoria', async () => {
    const { contas } = await ler(
      saft({
        contas: conta('2111', '', '<GroupingCode>211</GroupingCode>'),
      }),
    );
    expect(contas[0]).toMatchObject({ categoria: null, codigoAgrupamento: '211', folha: true });
  });

  it('um saldo que não é um valor dá erro, com o campo e a linha mas sem o valor', async () => {
    const xml = saft({
      contas: conta('1211', 'GM', '<OpeningDebitBalance>12,34</OpeningDebitBalance>'),
    });
    const erro = await ler(xml).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroSaft);
    expect((erro as Error).message).toBe(
      'O SAF-T tem um valor inválido em OpeningDebitBalance (conta 1211, linha 5).',
    );
    expect((erro as Error).message).not.toContain('12,34');
  });
});

describe('lerSaftContabilidade: terceiros', () => {
  it('⚠️ cada conta fica com o primeiro NIF e a primeira morada, sem as moradas vazias', async () => {
    const { terceiros } = await ler(
      saft({
        terceiros: `
          <Supplier><SupplierID>F1</SupplierID><AccountID>2211</AccountID>
            <SupplierTaxID>500000002</SupplierTaxID>
            <BillingAddress><AddressDetail>n/a</AddressDetail><City>---</City>
              <PostalCode>0</PostalCode><Country>PT</Country></BillingAddress></Supplier>
          <Supplier><SupplierID>F2</SupplierID><AccountID>2211</AccountID>
            <SupplierTaxID>500000003</SupplierTaxID>
            <BillingAddress><AddressDetail>Rua Dois</AddressDetail><Country>PT</Country>
            </BillingAddress></Supplier>`,
      }),
    );
    expect(terceiros).toStrictEqual([
      {
        conta: '2211',
        nif: '500000002',
        morada: { morada: 'Rua Dois', localidade: '', pais: 'PT' },
      },
    ]);
  });

  it('a conta é o AccountID da ficha, não o CustomerID', async () => {
    const { terceiros } = await ler(
      saft({
        terceiros: `<Customer><CustomerID>C9</CustomerID><AccountID>2111009</AccountID>
          <CustomerTaxID>500000004</CustomerTaxID></Customer>`,
      }),
    );
    expect(terceiros).toStrictEqual([{ conta: '2111009', nif: '500000004', morada: null }]);
  });

  it('só conta a primeira morada de faturação da ficha', async () => {
    const { terceiros } = await ler(
      saft({
        terceiros: `<Customer><AccountID>2111</AccountID>
          <BillingAddress><AddressDetail>desconhecido</AddressDetail></BillingAddress>
          <BillingAddress><AddressDetail>Rua Segunda</AddressDetail></BillingAddress>
          </Customer>`,
      }),
    );
    expect(terceiros).toStrictEqual([]);
  });
});

describe('lerSaftContabilidade: o que as verificações de integridade usam (#72)', () => {
  it('lê os totais de controlo dos lançamentos (NumberOfEntries, TotalDebit, TotalCredit)', async () => {
    const { totais } = await ler(
      saft({
        lancamentos: `<GeneralLedgerEntries><NumberOfEntries>12</NumberOfEntries>
          <TotalDebit>1234.5</TotalDebit><TotalCredit>.07</TotalCredit></GeneralLedgerEntries>`,
      }),
    );
    expect(totais).toStrictEqual({ lancamentos: 12, debito: 123450, credito: 7 });
  });

  it('o maior número de lançamentos exato (Number.MAX_SAFE_INTEGER) lê-se tal como está', async () => {
    const { totais } = await ler(
      saft({
        lancamentos: `<GeneralLedgerEntries><NumberOfEntries>${Number.MAX_SAFE_INTEGER}</NumberOfEntries></GeneralLedgerEntries>`,
      }),
    );
    expect(totais.lancamentos).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('⚠️ um total em falta ou vazio conta como zero, como na app', async () => {
    const { totais } = await ler(
      saft({
        lancamentos:
          '<GeneralLedgerEntries><NumberOfEntries> </NumberOfEntries></GeneralLedgerEntries>',
      }),
    );
    expect(totais).toStrictEqual({ lancamentos: 0, debito: 0, credito: 0 });
  });

  it('sem GeneralLedgerEntries (empresa parada), os totais ficam a zero', async () => {
    const { totais } = await ler(
      saft({ cabecalho: '<TaxAccountingBasis>C</TaxAccountingBasis>', lancamentos: '' }),
    );
    expect(totais).toStrictEqual({ lancamentos: 0, debito: 0, credito: 0 });
  });

  it.each([
    ['NumberOfEntries', '1.5'],
    ['NumberOfEntries', '-3'],
    ['NumberOfEntries', '9007199254740992'],
    ['NumberOfEntries', '9'.repeat(400)],
    ['TotalDebit', '12,34'],
    ['TotalCredit', 'abc'],
  ])('um %s que não se lê (%s) dá erro, sem o valor', async (campo, valor) => {
    const xml = saft({
      lancamentos: `<GeneralLedgerEntries><${campo}>${valor}</${campo}></GeneralLedgerEntries>`,
    });
    const erro = await ler(xml).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroSaft);
    expect((erro as Error).message).toBe(
      `O SAF-T tem um valor inválido em ${campo} (GeneralLedgerEntries).`,
    );
  });

  it('o plano de contas tem todas as categorias, pela ordem do ficheiro', async () => {
    const { planoDeContas, contas } = await ler(
      saft({
        contas: [
          conta('1', 'GR'),
          conta('12', 'GA', '<GroupingCode>1</GroupingCode>'),
          conta('121', 'GM', '<GroupingCode>12</GroupingCode>'),
          conta('2', 'AR'),
          conta('28', null),
        ].join(''),
      }),
    );
    expect(planoDeContas.map((c) => [c.id, c.categoria, c.codigoAgrupamento, c.folha])).toEqual([
      ['1', 'GR', null, false],
      ['12', 'GA', '1', false],
      ['121', 'GM', '12', true],
      ['2', 'AR', null, false],
      ['28', null, null, false],
    ]);
    // As contas que entram são as mesmas do plano, não cópias.
    expect(contas.every((c) => planoDeContas.includes(c))).toBe(true);
  });

  it('uma conta repetida no plano fica uma vez, com os dados da última, no lugar da primeira', async () => {
    const { planoDeContas } = await ler(
      saft({
        contas: [
          conta('11', 'GM', '<OpeningDebitBalance>1.00</OpeningDebitBalance>'),
          conta('12', 'GM'),
          conta('11', 'GM', '<OpeningDebitBalance>2.00</OpeningDebitBalance>'),
        ].join(''),
      }),
    );
    expect(planoDeContas.map((c) => [c.id, c.saldoAbertura])).toEqual([
      ['11', 200],
      ['12', 0],
    ]);
  });

  it('as fichas são todas, pela ordem do ficheiro, mesmo as da mesma conta e as sem NIF', async () => {
    const { fichas, terceiros } = await ler(
      saft({
        terceiros: `
          <Customer><AccountID>2111</AccountID><CustomerTaxID>500000002</CustomerTaxID></Customer>
          <Supplier><AccountID>2211</AccountID><SupplierTaxID> </SupplierTaxID></Supplier>
          <Customer><AccountID>2111</AccountID><CustomerTaxID>500000003</CustomerTaxID></Customer>
          <Customer><CustomerTaxID>500000004</CustomerTaxID></Customer>`,
      }),
    );
    expect(fichas).toStrictEqual([
      { conta: '2111', nif: '500000002', nome: '' },
      { conta: '2211', nif: '', nome: '' },
      { conta: '2111', nif: '500000003', nome: '' },
      { conta: '', nif: '500000004', nome: '' },
    ]);
    expect(terceiros).toHaveLength(1);
  });

  it('cada ficha leva o nome (CompanyName), vazio se faltar ou se só tiver espaços (#139)', async () => {
    const { fichas } = await ler(
      saft({
        terceiros: `
          <Customer><AccountID>2111</AccountID><CustomerTaxID>500000002</CustomerTaxID>
            <CompanyName>  Cliente &amp; Filhos, Lda  </CompanyName>
            <Contact>Pessoa que não conta</Contact></Customer>
          <Supplier><AccountID>2211</AccountID><SupplierTaxID>500000003</SupplierTaxID></Supplier>
          <Customer><AccountID>2112</AccountID><CompanyName>
            &#9; </CompanyName></Customer>
          <Supplier><AccountID>2212</AccountID><CompanyName></CompanyName>
            <BillingAddress><CompanyName>Nome na morada não conta</CompanyName></BillingAddress>
          </Supplier>
          <Supplier><AccountID>2213</AccountID><CompanyName>Fornecedor Inventado</CompanyName>
            <CompanyName>Segundo nome não conta</CompanyName></Supplier>`,
      }),
    );
    expect(fichas.map((f) => [f.conta, f.nome])).toStrictEqual([
      ['2111', 'Cliente & Filhos, Lda'],
      ['2211', ''],
      ['2112', ''],
      ['2212', ''],
      ['2213', 'Fornecedor Inventado'],
    ]);
  });
});

describe('lerSaftContabilidade: XML', () => {
  it('aceita prefixos de namespace, com o mesmo resultado', async () => {
    const semPrefixo = saft({
      cabecalho: '<CompanyName>Empresa Inventada</CompanyName>',
      contas: conta('121', 'GM'),
      terceiros:
        '<Customer><AccountID>211</AccountID><CustomerTaxID>500000005</CustomerTaxID></Customer>',
    });
    const comPrefixo = semPrefixo
      .replace(`<AuditFile xmlns="${NAMESPACE}">`, `<saf:AuditFile xmlns:saf="${NAMESPACE}">`)
      .replace(/<(\/?)(?!\?|saf:)(\w+)/g, '<$1saf:$2');
    expect(comPrefixo).toContain('<saf:Account>');
    const resultado = await ler(comPrefixo);
    expect(resultado).toStrictEqual(await ler(semPrefixo));
    expect(resultado.contas).toHaveLength(1);
    expect(resultado.terceiros).toHaveLength(1);
  });

  it('aceita as entidades com nome e numéricas, e o CDATA', async () => {
    const { cabecalho, contas } = await ler(
      saft({
        cabecalho:
          '<CompanyName>Caf&#233; &amp; Ch&#xE1; &lt;Lda&gt; &quot;A&apos;B&quot;</CompanyName>',
        contas:
          '<Account><AccountID>121</AccountID><AccountDescription><![CDATA[Banco & Cia]]></AccountDescription><GroupingCategory>GM</GroupingCategory></Account>',
      }),
    );
    expect(cabecalho.empresa).toBe('Café & Chá <Lda> "A\'B"');
    expect(contas[0]?.descricao).toBe('Banco & Cia');
  });

  it('lê windows-1252 quando a declaração o diz', async () => {
    const xml = saft({
      declaracao: '<?xml version="1.0" encoding="Windows-1252"?>',
      cabecalho: '<CompanyName>Ação \u0080 Lda</CompanyName>',
    });
    const { cabecalho } = await ler(Buffer.from(xml, 'latin1'));
    expect(cabecalho.empresa).toBe('Ação € Lda');
  });

  it('recusa um ficheiro UTF-8 com bytes que não são UTF-8, em português', async () => {
    const [antes, depois] = saft({ cabecalho: '<CompanyName>Caf#</CompanyName>' }).split('#');
    const bytes = Buffer.concat([
      Buffer.from(antes ?? ''),
      Buffer.from([0xe9]),
      Buffer.from(depois ?? ''),
    ]);
    await expect(ler(bytes)).rejects.toThrow(
      new ErroSaft(
        'O ficheiro tem bytes que não são UTF-8, e o XML diz (ou assume, sem declaração) que é UTF-8.',
      ),
    );
  });

  it('sem TaxAccountingBasis, recusa o SAF-T de faturação (sem GeneralLedgerEntries)', async () => {
    const faturacao = saft({ lancamentos: '<SourceDocuments></SourceDocuments>' });
    await expect(ler(faturacao)).rejects.toThrow(
      new ErroSaft('É preciso o SAF-T de contabilidade, não o de faturação.'),
    );
  });

  it.each(['C', 'I'])(
    '⚠️ TaxAccountingBasis %s é de contabilidade, mesmo sem GeneralLedgerEntries (empresa parada)',
    async (base) => {
      const parada = saft({
        cabecalho: `<TaxAccountingBasis>${base}</TaxAccountingBasis>`,
        contas: conta('11', 'GM'),
        lancamentos: '',
      });
      const { contas } = await ler(parada);
      expect(contas.map((c) => c.id)).toStrictEqual(['11']);
    },
  );

  it.each(['F', 'P', 'E', 'S', 'R', 'T'])(
    '⚠️ TaxAccountingBasis %s é de faturação, mesmo com GeneralLedgerEntries',
    async (base) => {
      const faturacao = saft({ cabecalho: `<TaxAccountingBasis>${base}</TaxAccountingBasis>` });
      await expect(ler(faturacao)).rejects.toThrow(
        new ErroSaft('É preciso o SAF-T de contabilidade, não o de faturação.'),
      );
    },
  );

  it('um TaxAccountingBasis vazio conta como em falta: decidem os GeneralLedgerEntries', async () => {
    const vazio = saft({
      cabecalho: '<TaxAccountingBasis> </TaxAccountingBasis>',
      lancamentos: '',
    });
    await expect(ler(vazio)).rejects.toBeInstanceOf(ErroSaft);
  });

  it('um erro ao ler os bytes passa como está', async () => {
    const erro = new Error('disco');
    async function* falha(): AsyncGenerator<Uint8Array> {
      yield new TextEncoder().encode('<?xml version="1.0"?>');
      await Promise.resolve();
      throw erro;
    }
    await expect(lerSaftContabilidade(falha())).rejects.toBe(erro);
  });

  it('um XML mal formado dá erro em português, com a linha', async () => {
    await expect(ler(saft().replace('</Header>', ''))).rejects.toThrow(
      /^O ficheiro não é um XML válido \(linha \d+\)\.$/,
    );
  });

  it('recusa as entidades declaradas num DTD: só aceita as predefinidas do XML e as numéricas', async () => {
    await expect(
      ler(
        saft({
          declaracao:
            '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE AuditFile [<!ENTITY empresa "Exemplo">]>',
          cabecalho: '<CompanyName>&empresa;</CompanyName>',
        }),
      ),
    ).rejects.toBeInstanceOf(ErroSaft);
  });

  it('uma entidade que o XML não define é um XML mal formado', async () => {
    await expect(
      ler(saft({ cabecalho: '<CompanyName>Caf&eacute;</CompanyName>' })),
    ).rejects.toBeInstanceOf(ErroSaft);
  });
});

describe('lerSaftContabilidade: ficheiros grandes', () => {
  // Corre num processo à parte com pouca memória (32 MB para os objetos do JavaScript): o SAF-T
  // gerado tem mais de 50 MB, por isso só se lê se for aos bocados. É gerado enquanto se lê, sem
  // ficar inteiro na memória nem no disco.
  const GERAR_E_LER = `
    const { lerSaftContabilidade } = await import(process.argv[1]);
    const CONTAS = 10000;
    const LINHAS_DE_LANCAMENTOS = 100000;
    const enchimento = 'x'.repeat(400);
    let linhas = 0;
    async function* gerar() {
      const codificador = new TextEncoder();
      const bocado = (texto) => { linhas += texto.split('\\n').length - 1; return codificador.encode(texto); };
      yield bocado('<?xml version="1.0" encoding="UTF-8"?>\\n<AuditFile xmlns="${NAMESPACE}">\\n<Header>\\n<TaxRegistrationNumber>500000001</TaxRegistrationNumber>\\n</Header>\\n<MasterFiles>\\n<GeneralLedgerAccounts>\\n');
      for (let i = 0; i < CONTAS; i += 100) {
        let texto = '';
        for (let j = i; j < i + 100; j++) {
          texto += '<Account>\\n<AccountID>' + (100000 + j) + '</AccountID>\\n<AccountDescription>Conta ' + j + ' ' + enchimento.slice(0, 100) + '</AccountDescription>\\n<OpeningDebitBalance>' + j + '.01</OpeningDebitBalance>\\n<OpeningCreditBalance>0.00</OpeningCreditBalance>\\n<ClosingDebitBalance>0.00</ClosingDebitBalance>\\n<ClosingCreditBalance>0.00</ClosingCreditBalance>\\n<GroupingCategory>GM</GroupingCategory>\\n<GroupingCode>1</GroupingCode>\\n</Account>\\n';
        }
        yield bocado(texto);
      }
      yield bocado('</GeneralLedgerAccounts>\\n</MasterFiles>\\n<GeneralLedgerEntries>\\n<Journal>\\n<Transaction>\\n<Lines>\\n');
      for (let i = 0; i < LINHAS_DE_LANCAMENTOS; i += 1000) {
        let texto = '';
        for (let j = 0; j < 1000; j++) texto += '<Description>' + enchimento + '</Description>\\n';
        yield bocado(texto);
      }
      yield bocado('</Lines>\\n</Transaction>\\n</Journal>\\n</GeneralLedgerEntries>\\n</AuditFile>\\n');
    }
    const saft = await lerSaftContabilidade(gerar());
    const soma = saft.contas.reduce((total, c) => total + c.saldoAbertura, 0);
    console.log(JSON.stringify({ linhas, contas: saft.contas.length, folhas: saft.contas.filter((c) => c.folha).length, soma, nif: saft.cabecalho.nif }));
  `;

  it('lê um SAF-T gerado com 200 000 linhas sem o carregar inteiro na memória', async () => {
    const modulo = pathToFileURL(join(import.meta.dirname, 'ler-saft-contabilidade.ts')).href;
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--max-old-space-size=32', '--input-type=module', '--eval', GERAR_E_LER, modulo],
      { cwd: import.meta.dirname },
    );
    // Soma dos saldos de abertura: j + 0,01 € para j de 0 a 9 999, em cêntimos.
    const soma = ((9999 * 10000) / 2) * 100 + 10000;
    expect(JSON.parse(stdout)).toStrictEqual({
      linhas: 200018,
      contas: 10000,
      folhas: 10000,
      soma,
      nif: '500000001',
    });
  }, 60_000);
});
