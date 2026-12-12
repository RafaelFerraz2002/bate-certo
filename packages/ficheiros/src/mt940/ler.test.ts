import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { cents, type Cents } from '@bate-certo/dinheiro';
import {
  criarDataCivil,
  somarDias,
  type DataCivil,
  type ExtratoLido,
  type MovimentoLido,
} from '@bate-certo/dominio';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CAMPO_MT940, LEITURA_MT940, lerMt940 } from './ler.ts';
import { ErroMt940 } from './regras.ts';

// Leitor de MT940 (#86). Os ficheiros de referência têm a forma que o escritor da app Gabinete
// produz (CRLF, sem blocos SWIFT, NONREF//nnnn, :86: até 6 linhas, EUR) e as variantes comuns (LF,
// blocos {1:}…{4:}, RC/RD). Contas, descritivos e valores inventados. O IBAN dos ficheiros tem o
// dígito de controlo errado; os IBAN válidos montam-se aqui, só durante o teste.

const REFERENCIA = join(import.meta.dirname, 'referencia');
const referencia = (nome: string): string => readFileSync(join(REFERENCIA, nome), 'latin1');

const IBAN_FICTICIO = 'PT50999900001111222233334';

const d = (ano: number, mes: number, dia: number): DataCivil => criarDataCivil(ano, mes, dia);

/** Um movimento lido como o leitor de MT940 o devolve. */
function movimento(
  dataValor: DataCivil,
  dataLancamento: DataCivil,
  lado: 'C' | 'D',
  valor: number,
  descritivo: string,
): MovimentoLido {
  return {
    dataLancamento,
    dataValor,
    valor: cents(valor),
    lado,
    descritivo,
    confianca: 1,
    estado: 'ok',
    dataPreenchida: false,
  };
}

/** Um IBAN português com 15 algarismos inventados e o controlo do NIB escolhido para passar. */
function ibanPtValido(banco: string, conta: string): string {
  for (let controlo = 0; controlo < 100; controlo++) {
    const bban = `${banco}${conta}${controlo.toString().padStart(2, '0')}`;
    // PT50 vai para o fim e as letras passam a números: P = 25, T = 29.
    if (BigInt(`${bban}252950`) % 97n === 1n) return `PT50${bban}`;
  }
  throw new Error('Não há controlo possível (não acontece).');
}

/** Um MT940 mínimo, com LF, à volta das linhas dos movimentos dadas. */
function mt940(
  movimentos: readonly string[],
  {
    inicial = ':60F:C310131EUR100,00',
    final = ':62F:C310228EUR100,00',
    conta = `:25:${IBAN_FICTICIO}`,
  } = {},
): string {
  return [':20:STMT20310228', conta, ':28C:2/1', inicial, ...movimentos, final, '-', ''].join('\n');
}

/** A mensagem do erro que `lerMt940` dá com este texto. */
function erroDe(texto: string): string {
  try {
    lerMt940(texto);
  } catch (erro) {
    expect(erro).toBeInstanceOf(ErroMt940);
    return (erro as Error).message;
  }
  throw new Error('lerMt940 não deu erro.');
}

describe('lerMt940: a forma que a app escreve', () => {
  it('lê o ficheiro de referência da app (CRLF): conta, n.º, período, saldos e movimentos', () => {
    const extrato = lerMt940(referencia('leitura-app.txt'));
    expect(extrato).toEqual<ExtratoLido>({
      metadados: { iban: IBAN_FICTICIO, ibanValido: false, numeroExtrato: '12/1' },
      periodo: { inicio: d(2031, 12, 1), fim: d(2031, 12, 31) },
      saldoInicial: { valor: cents(150_000), origem: 'lido' },
      saldoFinal: { valor: cents(143_750), origem: 'lido' },
      movimentos: [
        movimento(d(2031, 12, 2), d(2031, 12, 2), 'C', 25_000, 'TRF DE CLIENTE FICTICIO'),
        movimento(d(2031, 12, 31), d(2031, 12, 31), 'D', 1_250, 'COMISSAO DE MANUTENCAO'),
        // A data-valor é de janeiro do ano seguinte e a de lançamento (sem ano) é de 31/12.
        movimento(d(2032, 1, 2), d(2031, 12, 31), 'D', 30_000, 'DD SEGURO FICTICIO'),
      ],
      avisos: [],
    });
  });

  it('lê a variante com LF, com saldos negativos (D) e o 29 de fevereiro', () => {
    const extrato = lerMt940(referencia('leitura-lf.txt'));
    expect(extrato.saldoInicial).toEqual({ valor: cents(-20_000), origem: 'lido' });
    expect(extrato.saldoFinal).toEqual({ valor: cents(-15_000), origem: 'lido' });
    expect(extrato.periodo).toEqual({ inicio: d(2032, 2, 1), fim: d(2032, 2, 29) });
    expect(extrato.movimentos).toEqual([
      movimento(d(2032, 3, 1), d(2032, 2, 29), 'C', 10_000, 'JUROS CREDORES'),
      movimento(d(2032, 2, 29), d(2032, 2, 29), 'D', 5_000, 'LEVANTAMENTO ATM FICTICIO'),
    ]);
  });

  it('dá o mesmo com CRLF e com LF', () => {
    const crlf = referencia('leitura-app.txt');
    expect(crlf).toContain('\r\n');
    expect(lerMt940(crlf.replaceAll('\r\n', '\n'))).toEqual(lerMt940(crlf));
    const lf = referencia('leitura-lf.txt');
    expect(lerMt940(lf.replaceAll('\n', '\r\n'))).toEqual(lerMt940(lf));
  });

  it('junta as 6 linhas do :86: no descritivo, sem separador (a app corta a cada 65 caracteres)', () => {
    const extrato = lerMt940(referencia('leitura-descritivo-6-linhas.txt'));
    const frase =
      'Pagamento ficticio de servicos de limpeza ao fornecedor inventado, ref. 12/2031 ';
    const descritivo = frase.repeat(5).slice(0, 390);
    expect(extrato.movimentos.map((m) => m.descritivo)).toEqual([descritivo, 'MOVIMENTO']);
    expect(extrato.movimentos.map((m) => m.valor)).toEqual([123_456, 1]);
  });

  it('lê os blocos SWIFT {1:}{2:}{3:}{4: … -}{5:}, a letra da moeda no :61: e o montante «100,»', () => {
    const extrato = lerMt940(referencia('leitura-blocos-swift.txt'));
    expect(extrato.metadados).toEqual({
      iban: IBAN_FICTICIO,
      ibanValido: false,
      numeroExtrato: '7/1',
    });
    expect(extrato.movimentos.map((m) => [m.lado, m.valor, m.descritivo])).toEqual([
      ['D', 2_000, 'ESTORNO DE CREDITO FICTICIO'],
      ['C', 550, 'ESTORNO DE COMISSAO FICTICIA'],
      ['C', 10_000, 'TRF FICTICIA'],
    ]);
    expect(extrato.saldoFinal?.valor).toBe(108_550);
  });
});

describe('lerMt940: RC e RD pela norma SWIFT (decisão do dono, 2026-12-12)', () => {
  it('RC (estorno de crédito) é um débito', () => {
    const texto = mt940([':61:3102010201RC10,00NTRFNONREF//0001'], {
      final: ':62F:C310228EUR90,00',
    });
    expect(lerMt940(texto).movimentos[0]?.lado).toBe('D');
  });

  it('RD (estorno de débito) é um crédito', () => {
    const texto = mt940([':61:3102010201RD10,00NTRFNONREF//0001'], {
      final: ':62F:C310228EUR110,00',
    });
    expect(lerMt940(texto).movimentos[0]?.lado).toBe('C');
  });

  it('com o sentido da app (RC a somar), os saldos não batem e dá erro', () => {
    const texto = mt940([':61:3102010201RC10,00NTRFNONREF//0001'], {
      final: ':62F:C310228EUR110,00',
    });
    expect(erroDe(texto)).toMatch(/não dá o saldo final/);
  });
});

describe('lerMt940: a conta e o n.º do extrato', () => {
  it('um IBAN com o controlo certo fica válido, sem espaços e em maiúsculas', () => {
    const iban = ibanPtValido('0033', '000011112222333');
    const impresso = iban.toLowerCase().replace(/(.{4})/g, '$1 ');
    const extrato = lerMt940(mt940([], { conta: `:25:${impresso}` }));
    expect(extrato.metadados).toEqual({ iban, ibanValido: true, numeroExtrato: '2/1' });
  });

  it('lê o IBAN com o BIC antes («BIC/IBAN») ou com a moeda depois', () => {
    const iban = ibanPtValido('0033', '000011112222333');
    for (const conta of [`FICTPTPL/${iban}`, `${iban}EUR`, `${iban} EUR`, `FICTPTPL/${iban} EUR`]) {
      expect(lerMt940(mt940([], { conta: `:25:${conta}` })).metadados, conta).toEqual({
        iban,
        ibanValido: true,
        numeroExtrato: '2/1',
      });
    }
    // Sem o controlo certo, não se adivinha onde acaba o IBAN: fica como veio, sem o BIC.
    expect(lerMt940(mt940([], { conta: `:25:${IBAN_FICTICIO}EUR` })).metadados).toMatchObject({
      iban: `${IBAN_FICTICIO}EUR`,
      ibanValido: false,
    });
  });

  it('uma conta que não é um IBAN fica como n.º de conta', () => {
    const extrato = lerMt940(mt940([], { conta: ':25:0012345678901' }));
    expect(extrato.metadados).toEqual({ numeroConta: '0012345678901', numeroExtrato: '2/1' });
  });

  it('sem :28C: não há n.º do extrato', () => {
    const texto = mt940([]).replace(':28C:2/1\n', '');
    expect(lerMt940(texto).metadados).not.toHaveProperty('numeroExtrato');
  });

  it('um :28C: presente mas vazio dá erro com a linha (não é o mesmo que faltar)', () => {
    expect(erroDe(mt940([]).replace(':28C:2/1', ':28C:   '))).toBe(
      'Linha 3: o n.º do extrato (:28C:) está vazio.',
    );
  });
});

describe('lerMt940: datas', () => {
  it('os anos com 2 algarismos são de 2000 a 2099', () => {
    expect(LEITURA_MT940.seculoDoAnoCurto).toBe(2000);
    const texto = mt940([':61:0001010101C1,00NMSCNONREF//0001'], {
      inicial: ':60F:C991231EUR0,00',
      final: ':62F:C000101EUR1,00',
    });
    // O saldo inicial é de 2099 e o final de 2000: dá erro, porque o inicial vem depois.
    expect(erroDe(texto)).toMatch(/:60F:.*depois.*:62F:/);
    const ano99 = mt940([':61:9912311231C1,00NMSCNONREF//0001'], {
      inicial: ':60F:C991230EUR0,00',
      final: ':62F:C991231EUR1,00',
    });
    expect(lerMt940(ano99).movimentos[0]?.dataValor).toEqual(d(2099, 12, 31));
  });

  it('a data de lançamento fica no ano que a deixa mais perto da data-valor', () => {
    const texto = mt940(
      [
        ':61:3112311231D1,00NMSCNONREF//0001',
        ':61:3201021231D1,00NMSCNONREF//0002',
        ':61:3112310102C1,00NMSCNONREF//0003',
        ':61:3207010101C1,00NMSCNONREF//0004',
      ],
      { inicial: ':60F:C311130EUR0,00', final: ':62F:C320131EUR0,00' },
    );
    expect(lerMt940(texto).movimentos.map((m) => [m.dataValor, m.dataLancamento])).toEqual([
      [d(2031, 12, 31), d(2031, 12, 31)],
      [d(2032, 1, 2), d(2031, 12, 31)],
      [d(2031, 12, 31), d(2032, 1, 2)],
      // A 1 de julho, 1 de janeiro do mesmo ano fica a 182 dias e o do ano seguinte a 184.
      [d(2032, 7, 1), d(2032, 1, 1)],
    ]);
  });

  it('o 29 de fevereiro só existe nos anos bissextos', () => {
    expect(erroDe(mt940([':61:3102290229C1,00NMSCNONREF//0001']))).toBe(
      'Linha 5: a data-valor do :61: não existe no calendário.',
    );
    // Sem ano bissexto a menos de meio ano da data-valor, a data de lançamento não existe.
    expect(erroDe(mt940([':61:3103010229C1,00NMSCNONREF//0001']))).toBe(
      'Linha 5: a data de lançamento do :61: não existe ou fica a mais de meio ano da data-valor.',
    );
  });

  it('a data de lançamento pode ficar até 183 dias da data-valor; a 184 dá erro', () => {
    // Só o 29 de fevereiro pode ficar tão longe: as outras datas têm sempre um ano a meio ano.
    expect(LEITURA_MT940.diasEntreDataValorELancamento).toBe(183);
    const a183 = mt940([':61:3208300229C1,00NMSCNONREF//0001'], {
      final: ':62F:C310228EUR101,00',
    });
    expect(lerMt940(a183).movimentos[0]?.dataLancamento).toEqual(d(2032, 2, 29));
    expect(erroDe(mt940([':61:3208310229C1,00NMSCNONREF//0001']))).toMatch(
      /^Linha 5: a data de lançamento/,
    );
  });

  it('sem data de lançamento, usa a data-valor e marca-a como preenchida pelo leitor', () => {
    const texto = mt940([':61:310215C1,00NMSCNONREF//0001'], { final: ':62F:C310228EUR101,00' });
    expect(lerMt940(texto).movimentos[0]).toMatchObject({
      dataValor: d(2031, 2, 15),
      dataLancamento: d(2031, 2, 15),
      dataPreenchida: true,
    });
  });

  it('o período vai do dia a seguir ao :60F: até ao dia do :62F:, também na passagem de ano', () => {
    const texto = mt940([], { inicial: ':60F:C311231EUR100,00', final: ':62F:C320131EUR100,00' });
    expect(lerMt940(texto).periodo).toEqual({ inicio: d(2032, 1, 1), fim: d(2032, 1, 31) });
  });

  it('com o :60F: e o :62F: no mesmo dia, o período é esse dia', () => {
    const texto = mt940([], { inicial: ':60F:C310215EUR100,00', final: ':62F:C310215EUR100,00' });
    expect(lerMt940(texto).periodo).toEqual({ inicio: d(2031, 2, 15), fim: d(2031, 2, 15) });
  });

  it('uma data de saldo que não existe dá erro com a linha', () => {
    expect(erroDe(mt940([], { inicial: ':60F:C310230EUR100,00' }))).toBe(
      'Linha 4: a data do :60F: não existe no calendário.',
    );
  });
});

describe('lerMt940: montantes em cêntimos (R5)', () => {
  it('lê o montante com 0, 1 ou 2 casas e com zeros à esquerda', () => {
    const texto = mt940(
      [
        ':61:3102010201C0001,NMSCNONREF//0001',
        ':61:3102010201C2,5NMSCNONREF//0002',
        ':61:3102010201C0,07NMSCNONREF//0003',
      ],
      { final: ':62F:C310228EUR103,57' },
    );
    expect(lerMt940(texto).movimentos.map((m) => m.valor)).toEqual([100, 250, 7]);
  });

  it('um saldo a zero lê-se; um movimento a zero dá erro (o lado diria o sentido de nada)', () => {
    const zero = mt940([], { inicial: ':60F:C310131EUR0,', final: ':62F:D310228EUR0,00' });
    expect(lerMt940(zero).saldoInicial?.valor).toBe(0);
    expect(lerMt940(zero).saldoFinal?.valor).toBe(0);
    expect(erroDe(mt940([':61:3102010201C0,00NMSCNONREF//0001']))).toBe(
      'Linha 5: o montante do :61: tem de ser maior do que zero.',
    );
  });

  it('o maior montante exato lê-se; acima dele dá erro, em vez de perder cêntimos', () => {
    // 90 071 992 547 409,91 € é Number.MAX_SAFE_INTEGER em cêntimos.
    const maximo = mt940([], {
      inicial: ':60F:C310131EUR90071992547409,91',
      final: ':62F:C310228EUR90071992547409,91',
    });
    expect(lerMt940(maximo).saldoInicial?.valor).toBe(Number.MAX_SAFE_INTEGER);
    expect(
      erroDe(
        mt940([':61:3102010201C90071992547409,92NMSCNONREF//0001'], {
          final: ':62F:C310228EUR1,00',
        }),
      ),
    ).toBe('Linha 5: o montante do :61: é demasiado grande para se ler sem perder cêntimos.');
    // Com milhões de algarismos, dá o mesmo erro sem os converter (zeros à esquerda não contam).
    expect(erroDe(mt940([], { inicial: `:60F:C310131EUR${'9'.repeat(2_000_000)},00` }))).toMatch(
      /^Linha 4: o montante do :60F: é demasiado grande/,
    );
    const comZeros = mt940([], {
      inicial: `:60F:C310131EUR${'0'.repeat(100)}100,00`,
    });
    expect(lerMt940(comZeros).saldoInicial?.valor).toBe(10_000);
  });

  it('uma soma fora do limite exato dá erro, com a linha do movimento', () => {
    const texto = mt940(
      ['C', 'C'].map((l) => `:61:3102010201${l}90071992547409,91NMSCNONREF//0001`),
    );
    expect(erroDe(texto)).toBe(
      'Linha 5: o saldo depois deste movimento sai do limite exato dos inteiros.',
    );
  });

  it('um saldo intermédio fora do limite dá erro, mesmo que o total caiba', () => {
    // O verificarExtrato soma os saldos linha a linha: um saldo intermédio fora do limite fá-lo falhar.
    const extremos = {
      inicial: ':60F:C310131EUR90071992547409,91',
      final: ':62F:C310228EUR90071992547409,91',
    };
    const creditoPrimeiro = mt940(
      [':61:3102010201C0,01NMSCNONREF//0001', ':61:3102010201D0,01NMSCNONREF//0002'],
      extremos,
    );
    expect(erroDe(creditoPrimeiro)).toBe(
      'Linha 5: o saldo depois deste movimento sai do limite exato dos inteiros.',
    );
    // Pela ordem inversa, nenhum saldo intermédio sai do limite.
    const debitoPrimeiro = mt940(
      [':61:3102010201D0,01NMSCNONREF//0001', ':61:3102010201C0,01NMSCNONREF//0002'],
      extremos,
    );
    expect(lerMt940(debitoPrimeiro).movimentos).toHaveLength(2);
  });

  it('saldos nos extremos que não batem dão o erro do R4, e não o do limite', () => {
    const texto = mt940([], {
      inicial: ':60F:D310131EUR0,01',
      final: ':62F:C310228EUR90071992547409,91',
    });
    expect(erroDe(texto)).toMatch(
      /^Linha 5: o saldo inicial mais os movimentos \(-0,01.*não dá o saldo final/,
    );
  });
});

describe('lerMt940: R4, o saldo inicial mais os movimentos dá o saldo final', () => {
  it('se não der, dá erro com os dois saldos e a linha do :62F:', () => {
    const texto = mt940([':61:3102010201D0,01NMSCNONREF//0001']);
    expect(erroDe(texto)).toBe(
      'Linha 6: o saldo inicial mais os movimentos (99,99\u00a0€) não dá o saldo final (100,00\u00a0€).',
    );
  });

  it('sem movimentos, o saldo final tem de ser o inicial', () => {
    expect(lerMt940(mt940([])).movimentos).toEqual([]);
    expect(erroDe(mt940([], { final: ':62F:D310228EUR100,00' }))).toMatch(
      /não dá o saldo final \(-100,00/,
    );
  });
});

describe('lerMt940: movimento lançado depois do saldo final (decisão do dono, 2026-12-12)', () => {
  it('lê o ficheiro e avisa, com a linha e as duas datas', () => {
    // Saldo final a 28/02; o :61: tem a data-valor de 01/03 e o lançamento de 01/03.
    const extrato = lerMt940(
      mt940([':61:3103010301C1,00NTRFNONREF//0001'], { final: ':62F:C310228EUR101,00' }),
    );
    expect(extrato.periodo).toEqual({ inicio: d(2031, 2, 1), fim: d(2031, 2, 28) });
    expect(extrato.movimentos).toHaveLength(1);
    expect(extrato.avisos).toEqual([
      'O movimento da linha 5 tem a data de lançamento 01/03/2031, depois do saldo final (:62F:, 28/02/2031): conta para o saldo final, mas fica fora do período do extrato.',
    ]);
  });

  it('não avisa com o lançamento no próprio dia do saldo final, mesmo com a data-valor depois', () => {
    const extrato = lerMt940(
      mt940([':61:3103010228C1,00NTRFNONREF//0001'], { final: ':62F:C310228EUR101,00' }),
    );
    expect(extrato.avisos).toEqual([]);
  });

  it('dá um aviso por movimento lançado depois, pela ordem do ficheiro', () => {
    const extrato = lerMt940(
      mt940(
        [
          ':61:3103010301C1,00NTRFNONREF//0001',
          ':61:3102270227C1,00NTRFNONREF//0002',
          ':61:3103020302C1,00NTRFNONREF//0003',
        ],
        { final: ':62F:C310228EUR103,00' },
      ),
    );
    expect(extrato.avisos).toHaveLength(2);
    expect(extrato.avisos[0]).toContain('linha 5 ');
    expect(extrato.avisos[1]).toContain('linha 7 ');
  });
});

describe('lerMt940: o :86: e as linhas que não são campos', () => {
  it('um :86: vazio, ou em falta, dá o descritivo vazio', () => {
    const texto = mt940(
      [':61:3102010201C1,00NMSCNONREF//0001', ':86:', ':61:3102020202D1,00NMSCNONREF//0002'],
      { final: ':62F:C310228EUR100,00' },
    );
    expect(lerMt940(texto).movimentos.map((m) => m.descritivo)).toEqual(['', '']);
  });

  it('as linhas em branco no meio do :86: não contam', () => {
    const texto = mt940([':61:3102010201C1,00NMSCNONREF//0001', ':86:TRF ', '', '  ', 'FICTICIA'], {
      final: ':62F:C310228EUR101,00',
    });
    expect(lerMt940(texto).movimentos[0]?.descritivo).toBe('TRF FICTICIA');
  });

  it('a linha de pormenores do :61: e um :86: que não é de um movimento não entram no descritivo', () => {
    const texto = [
      ':20:STMT20310228',
      `:25:${IBAN_FICTICIO}`,
      ':86:INFORMACAO DO EXTRATO',
      ':60F:C310131EUR100,00',
      ':61:3102010201C1,00NTRFREF123//BANCO456',
      'PORMENORES DO BANCO',
      ':86:TRF FICTICIA',
      ':62F:C310228EUR101,00',
      ':64:C310228EUR101,00',
      ':65:C310301EUR101,00',
      ':86:FIM DO EXTRATO',
      '-',
    ].join('\r\n');
    const extrato = lerMt940(texto);
    expect(extrato.movimentos.map((m) => m.descritivo)).toEqual(['TRF FICTICIA']);
  });

  it('no :86:, uma linha só com «-» seguida de mais texto do descritivo também é do descritivo', () => {
    const texto = mt940([':61:3102010201C1,00NMSCNONREF//0001', ':86:NOTA', '-', 'FIM DA NOTA'], {
      final: ':62F:C310228EUR101,00',
    });
    expect(lerMt940(texto).movimentos[0]?.descritivo).toBe('NOTA-FIM DA NOTA');
  });

  it('a app corta o :86: a cada 65 caracteres: uma linha só com «-» ou a começar por «:30:» é do descritivo', () => {
    const inicio = 'PAGAMENTO FICTICIO COM UMA REFERENCIA QUE ACABA NUM TRACO NO FIM'.padEnd(
      65,
      'X',
    );
    const descritivos = [`${inicio}-`, `${inicio}:30:45 HORAS`, `${inicio}-`];
    const texto = mt940(
      [
        ':61:3102010201C1,00NMSCNONREF//0001',
        `:86:${inicio}`,
        '-',
        ':61:3102020202C1,00NMSCNONREF//0002',
        `:86:${inicio}`,
        ':30:45 HORAS',
        ':61:3102030203C1,00NMSCNONREF//0003',
        `:86:${inicio}`,
        '-',
      ],
      { final: ':62F:C310228EUR103,00' },
    );
    expect(lerMt940(texto).movimentos.map((m) => m.descritivo)).toEqual(descritivos);
  });

  it('um «-» depois de um :86: que não é de um movimento acaba o extrato', () => {
    const texto = `${mt940([], { final: ':62F:C310228EUR100,00\n:86:FIM DO EXTRATO' })}LIXO\n`;
    expect(erroDe(texto)).toBe(
      'Linha 8: há texto depois do fim do extrato («-»); um ficheiro só pode ter um extrato.',
    );
  });

  it('o fim («-») pode faltar', () => {
    const texto = mt940([]).replace(/-\n$/, '');
    expect(lerMt940(texto).saldoFinal?.valor).toBe(10_000);
  });

  it('o BOM no início do ficheiro não conta', () => {
    expect(lerMt940(`\uFEFF${mt940([])}`).saldoInicial?.valor).toBe(10_000);
  });
});

describe('lerMt940: erros em português, com o n.º da linha', () => {
  it('um ficheiro vazio ou só com espaços', () => {
    expect(erroDe('')).toBe('O ficheiro está vazio: não tem nenhum campo do MT940.');
    expect(erroDe(' \r\n\n')).toBe('O ficheiro está vazio: não tem nenhum campo do MT940.');
  });

  it('um ficheiro só com o cabeçalho', () => {
    expect(erroDe(`:20:STMT20310228\n:25:${IBAN_FICTICIO}\n`)).toBe(
      'Falta o saldo inicial (:60F:).',
    );
  });

  it('a falta da conta, do saldo inicial ou do saldo final', () => {
    expect(erroDe(mt940([]).replace(/:25:.*\n/, ''))).toBe('Falta a conta (:25:).');
    expect(erroDe(mt940([]).replace(/:60F:.*\n/, ''))).toBe('Falta o saldo inicial (:60F:).');
    expect(erroDe(mt940([]).replace(/:62F:.*\n/, ''))).toBe('Falta o saldo final (:62F:).');
  });

  it('uma conta vazia', () => {
    expect(erroDe(mt940([], { conta: ':25: ' }))).toBe('Linha 2: a conta (:25:) está vazia.');
  });

  it('um saldo mal formado ou noutra moeda', () => {
    expect(erroDe(mt940([], { inicial: ':60F:C310131EUR100.00' }))).toBe(
      'Linha 4: o :60F: está mal formado (C ou D, a data AAMMDD, a moeda e o montante, como C310131EUR1500,00).',
    );
    expect(erroDe(mt940([], { final: ':62F:X310228EUR100,00' }))).toMatch(
      /^Linha 5: o :62F: está mal formado/,
    );
    expect(erroDe(mt940([], { inicial: ':60F:C310131USD100,00' }))).toBe(
      'Linha 4: o :60F: está em USD; só se leem extratos em EUR.',
    );
  });

  it('uma linha a mais num campo de uma só linha (:25:, :28C:, :60F:, :62F:)', () => {
    // Duas linhas :61: com um espaço à frente: se fossem do :60F:, perdiam-se e o R4 passava.
    const escondidos = ' :61:3102010201C1,00NMSCNONREF//0001\n :61:3102010201D1,00NMSCNONREF//0002';
    expect(erroDe(mt940([], { inicial: `:60F:C310131EUR100,00\n${escondidos}` }))).toBe(
      'Linha 5: não se reconhece; o :60F: só tem uma linha.',
    );
    expect(erroDe(mt940([], { final: `:62F:C310228EUR100,00\n${escondidos}` }))).toBe(
      'Linha 6: não se reconhece; o :62F: só tem uma linha.',
    );
    expect(erroDe(mt940([], { conta: `:25:${IBAN_FICTICIO}\n${escondidos}` }))).toBe(
      'Linha 3: não se reconhece; o :25: só tem uma linha.',
    );
    expect(erroDe(mt940([]).replace(':28C:2/1', `:28C:2/1\n\n${escondidos}`))).toBe(
      'Linha 5: não se reconhece; o :28C: só tem uma linha.',
    );
  });

  it('um :61: mal formado', () => {
    const esperado =
      'Linha 5: o :61: está mal formado (a data-valor AAMMDD, a de lançamento MMDD, C, D, RC ou RD, o montante e o código da transação, como 3101150115C250,00NTRF).';
    for (const linha of [
      ':61:3102010201X1,00NMSCNONREF//0001',
      ':61:3102010201C1.00NMSCNONREF//0001',
      ':61:3102010201C1,00',
      ':61:31020102C1,00NMSC',
      ':61:',
    ]) {
      expect(erroDe(mt940([linha])), linha).toBe(esperado);
    }
  });

  it('um movimento fora do sítio: antes do saldo inicial ou depois do final', () => {
    const antes = [
      ':20:STMT20310228',
      `:25:${IBAN_FICTICIO}`,
      ':61:3102010201C1,00NMSCNONREF//0001',
      ':60F:C310131EUR100,00',
      ':62F:C310228EUR101,00',
      '-',
    ].join('\n');
    expect(erroDe(antes)).toBe('Linha 3: o movimento (:61:) vem antes do saldo inicial (:60F:).');
    const depois = mt940([], { final: ':62F:C310228EUR100,00\n:61:3102010201C1,00NMSC' });
    expect(erroDe(depois)).toBe('Linha 6: o movimento (:61:) vem depois do saldo final (:62F:).');
  });

  it('um campo repetido, como num ficheiro com dois extratos sem «-» entre eles', () => {
    expect(erroDe(`${mt940([]).replace(/-\n$/, '')}${mt940([])}`)).toBe(
      'Linha 6: o campo :20: repete-se; um ficheiro só pode ter um extrato.',
    );
    const doisSaldos = mt940([], { inicial: ':60F:C310131EUR100,00\n:60F:C310131EUR100,00' });
    expect(erroDe(doisSaldos)).toBe(
      'Linha 5: o campo :60F: repete-se; um ficheiro só pode ter um extrato.',
    );
  });

  it('um ficheiro com vários extratos, ou texto depois do fim', () => {
    expect(erroDe(`${mt940([])}${mt940([])}`)).toBe(
      'Linha 7: há texto depois do fim do extrato («-»); um ficheiro só pode ter um extrato.',
    );
    const blocos = referencia('leitura-blocos-swift.txt');
    expect(erroDe(`${blocos}${blocos}`)).toBe(
      'Linha 14: há texto depois do fim do extrato («-»); um ficheiro só pode ter um extrato.',
    );
    expect(erroDe(`${mt940([])}LIXO\n`)).toMatch(/^Linha 7: há texto depois do fim/);
  });

  it('o fecho SWIFT só aceita o bloco {5:}, na mesma linha do «-}» ou na seguinte', () => {
    const blocos = referencia('leitura-blocos-swift.txt');
    const fechoNaLinhaSeguinte = blocos.replace('-}{5:', '-}\r\n{5:');
    expect(lerMt940(fechoNaLinhaSeguinte).movimentos).toHaveLength(3);
    expect(erroDe(blocos.replace('}}\r\n', '}}LIXO\r\n'))).toBe(
      'Linha 13: há texto depois do fim do extrato («-»); um ficheiro só pode ter um extrato.',
    );
    expect(erroDe(fechoNaLinhaSeguinte.replace('}}\r\n', '}}LIXO\r\n'))).toBe(
      'Linha 14: há texto depois do fim do extrato («-»); um ficheiro só pode ter um extrato.',
    );
  });

  it('texto antes do primeiro campo', () => {
    expect(erroDe(`CABECALHO\n${mt940([])}`)).toBe(
      'Linha 1: não se reconhece; um MT940 começa por um campo, como :20:.',
    );
  });

  it('as mensagens dizem a linha e não citam o conteúdo (ADR-004)', () => {
    const mensagem = erroDe(mt940([':61:3102010201C1.00NMSCNONREF//0001']));
    expect(mensagem).not.toContain('NONREF');
    expect(mensagem).not.toContain('1.00');
  });
});

describe('lerMt940: casos do 2.º review do CodeRabbit (PR #154)', () => {
  it('a letra da moeda no :61:, se vem, tem de ser a 3.ª do EUR (R)', () => {
    const saldos = { final: ':62F:C310228EUR101,00' };
    expect(lerMt940(mt940([':61:3102010201CR1,00NTRF'], saldos)).movimentos).toHaveLength(1);
    expect(lerMt940(mt940([':61:3102010201RDR1,00NTRF'], saldos)).movimentos).toHaveLength(1);
    expect(erroDe(mt940([':61:3102010201CD1,00NTRF'], saldos))).toBe(
      'Linha 5: a letra da moeda do :61: (D) não é a do EUR (R).',
    );
  });

  it('um segundo bloco de fecho {5:} dá erro na sua linha', () => {
    const blocos = referencia('leitura-blocos-swift.txt');
    const repetido = blocos.replace('}}\r\n', '}}\r\n{5:{CHK:000000000000}}\r\n');
    expect(erroDe(repetido)).toBe(
      'Linha 14: há texto depois do fim do extrato («-»); um ficheiro só pode ter um extrato.',
    );
    const naLinhaSeguinte = blocos.replace('-}{5:', '-}\r\n{5:');
    expect(erroDe(naLinhaSeguinte.replace('}}\r\n', '}}\r\n{5:{CHK:000000000000}}\r\n'))).toBe(
      'Linha 15: há texto depois do fim do extrato («-»); um ficheiro só pode ter um extrato.',
    );
  });

  it('um IBAN completo que acaba em EUR não perde o EUR', () => {
    // IBAN de Malta inventado (31 caracteres), com o controlo certo com e sem as 3 letras finais.
    const iban = 'MT84ZZZZ99999000000000000079EUR';
    const extrato = lerMt940(mt940([], { conta: `:25:${iban}` }));
    expect(extrato.metadados).toEqual({ iban, ibanValido: true, numeroExtrato: '2/1' });
    // Com a moeda separada por um espaço, sai (o IBAN português dos testes, válido).
    const pt = ibanPtValido('9999', '000100987654321');
    expect(lerMt940(mt940([], { conta: `:25:${pt} EUR` })).metadados.iban).toBe(pt);
  });

  it('um prefixo antes da «/» que não é um BIC fica: o :25: sai como veio, como n.º de conta', () => {
    const conta = `001/${IBAN_FICTICIO}`;
    expect(lerMt940(mt940([], { conta: `:25:${conta}` })).metadados).toEqual({
      numeroConta: conta,
      numeroExtrato: '2/1',
    });
    // Com um BIC de 11 caracteres, sai como com o de 8.
    const iban = ibanPtValido('0033', '000011112222333');
    expect(lerMt940(mt940([], { conta: `:25:FICTPTPLXXX/${iban}` })).metadados.iban).toBe(iban);
  });

  it('o bloco {5:} só se aceita depois de «-}», não depois de um «-» simples', () => {
    expect(erroDe(`${mt940([])}{5:{CHK:000000000000}}\n`)).toBe(
      'Linha 7: há texto depois do fim do extrato («-»); um ficheiro só pode ter um extrato.',
    );
  });

  it('o :28C: é um número, com ou sem a sequência a seguir a «/»', () => {
    for (const numero of ['2', '2/1', '00001/001']) {
      const texto = mt940([]).replace(':28C:2/1', `:28C:${numero}`);
      expect(lerMt940(texto).metadados.numeroExtrato).toBe(numero);
    }
    for (const numero of ['ABC', '2/', '/1', '2/1/3', '123456']) {
      expect(erroDe(mt940([]).replace(':28C:2/1', `:28C:${numero}`))).toBe(
        'Linha 3: o n.º do extrato (:28C:) está mal formado (algarismos, com a sequência depois de «/» se vier, como 12/1).',
      );
    }
  });

  it('o saldo final (:62F:) antes do saldo inicial (:60F:) dá erro', () => {
    const texto = [
      ':20:STMT',
      `:25:${IBAN_FICTICIO}`,
      ':62F:C310228EUR100,00',
      ':60F:C310131EUR100,00',
      '-',
      '',
    ].join('\n');
    expect(erroDe(texto)).toBe(
      'Linha 3: o saldo final (:62F:) vem antes do saldo inicial (:60F:).',
    );
  });
});

describe('lerMt940: fast-check', () => {
  /** Um movimento qualquer: a data-valor, os dias até ao lançamento, a marca, o valor e o texto. */
  const movimentoQualquer = fc.record({
    diasDesdeOInicio: fc.integer({ min: 0, max: 400 }),
    diasAteAoLancamento: fc.integer({ min: -170, max: 170 }),
    marca: fc.constantFrom('C', 'D', 'RC', 'RD'),
    valor: fc.integer({ min: 1, max: 10_000_000_000 }),
    // Como o escritor da app: o conjunto SWIFT, sem espaços seguidos nem nas pontas, com «:» e «-»
    // (uma linha do :86: pode ser só «-» ou começar por «:30:»). Fica de fora só o caso que não se
    // distingue de um campo do MT940 (uma linha a começar por «:20:», «:61:», «:62F:»…), que o
    // escritor do #85 já evita.
    descritivo: fc
      .stringMatching(/^[A-Z0-9/?:().,'+ -]{0,390}$/)
      .map((texto) => texto.replace(/ +/g, ' ').trim())
      .filter((texto) => !(texto.match(/.{1,65}/g) ?? []).some((linha) => CAMPO_MT940.test(linha))),
  });

  const aammdd = ({ ano, mes, dia }: DataCivil): string =>
    [ano % 100, mes, dia].map((n) => String(n).padStart(2, '0')).join('');
  const montante = (valor: number): string =>
    `${Math.trunc(valor / 100)},${String(valor % 100).padStart(2, '0')}`;
  const saldo = (valor: number): string => (valor < 0 ? 'D' : 'C');

  it('o que se escreve na forma da app lê-se igual (datas, valores, lados e descritivo)', () => {
    const inicio = d(2031, 11, 30);
    fc.assert(
      fc.property(
        fc.array(movimentoQualquer, { maxLength: 8 }),
        fc.integer({ min: -1_000_000_000, max: 1_000_000_000 }),
        fc.constantFrom('\n', '\r\n'),
        (movimentos, inicial, fimDeLinha) => {
          let final = inicial;
          const linhas: string[] = [];
          const esperados = movimentos.map((m, i) => {
            const dataValor = somarDias(inicio, m.diasDesdeOInicio);
            const dataLancamento = somarDias(dataValor, m.diasAteAoLancamento);
            const lado = m.marca === 'C' || m.marca === 'RD' ? 'C' : 'D';
            final += lado === 'C' ? m.valor : -m.valor;
            linhas.push(
              `:61:${aammdd(dataValor)}${aammdd(dataLancamento).slice(2)}${m.marca}${montante(m.valor)}NMSCNONREF//${String(i + 1).padStart(4, '0')}`,
              `:86:${(m.descritivo.match(/.{1,65}/g) ?? ['']).join(fimDeLinha)}`,
            );
            return {
              dataValor,
              dataLancamento,
              lado,
              valor: m.valor,
              descritivo: m.descritivo,
            };
          });
          const texto = [
            ':20:STMT20321231',
            `:25:${IBAN_FICTICIO}`,
            `:60F:${saldo(inicial)}${aammdd(inicio)}EUR${montante(Math.abs(inicial))}`,
            ...linhas,
            `:62F:${saldo(final)}${aammdd(d(2033, 1, 31))}EUR${montante(Math.abs(final))}`,
            '-',
            '',
          ].join(fimDeLinha);
          const extrato = lerMt940(texto);
          expect(extrato.saldoInicial?.valor).toBe(inicial as Cents);
          expect(extrato.saldoFinal?.valor).toBe(final as Cents);
          expect(
            extrato.movimentos.map(({ dataValor, dataLancamento, lado, valor, descritivo }) => ({
              dataValor,
              dataLancamento,
              lado,
              valor,
              descritivo,
            })),
          ).toEqual(esperados);
        },
      ),
    );
  });
});
