import { criarDataCivil, validarIban } from '@bate-certo/dominio';
import { describe, expect, it } from 'vitest';

import {
  BANCOS_POR_CODIGO,
  BANCOS_POR_PALAVRAS,
  lerMetadadosExtrato,
  METADADOS_EXTRATO,
} from './metadados.ts';

// Metadados do cabeçalho do extrato (#77). Textos, contas e números inventados. Os IBAN só existem
// durante o teste: montam-se aqui com o dígito de controlo certo ou errado (pelo oráculo com BigInt),
// e nunca ficam escritos no código (o repositório é público e o `pnpm verificar:dados-reais`
// apanhava-os).

/**
 * Um IBAN português do banco dado, com 15 algarismos inventados e os 2 últimos (o controlo do NIB)
 * escolhidos para o IBAN passar, ou não, no controlo mod 97.
 */
function ibanPt(banco: string, conta: string, valido = true): string {
  for (let controlo = 0; controlo < 100; controlo++) {
    const bban = `${banco}${conta}${controlo.toString().padStart(2, '0')}`;
    // PT50 vai para o fim e as letras passam a números: P = 25, T = 29.
    if ((BigInt(`${bban}252950`) % 97n === 1n) === valido) return `PT50${bban}`;
  }
  throw new Error('Não há controlo possível (não acontece).');
}

/** A forma impressa: grupos de 4, separados por espaços. */
const impresso = (iban: string): string => iban.match(/.{1,4}/g)?.join(' ') ?? '';

/** Linhas sem números nem rótulos, para empurrar um IBAN para fora do primeiro terço do texto. */
const enchimento = (linhas: number): string => 'TEXTO SEM NADA PARA LER\n'.repeat(linhas);

const valido1 = ibanPt('0033', '000011112222333');
const valido2 = ibanPt('0035', '000044445555666');
const invalido1 = ibanPt('0010', '000077778888999', false);
const invalido2 = ibanPt('0018', '000012121212121', false);

describe('lerMetadadosExtrato: o IBAN', () => {
  it('os IBAN do teste têm o controlo como se pediu', () => {
    expect([valido1, valido2].map(validarIban)).toEqual([true, true]);
    expect([invalido1, invalido2].map(validarIban)).toEqual([false, false]);
  });

  it('lê o IBAN e diz se o dígito de controlo está certo', () => {
    expect(lerMetadadosExtrato(`IBAN: ${impresso(valido1)}`).metadados).toMatchObject({
      iban: valido1,
      ibanValido: true,
    });
    expect(lerMetadadosExtrato(`IBAN: ${impresso(invalido1)}`).metadados).toMatchObject({
      iban: invalido1,
      ibanValido: false,
    });
  });

  it('sem IBAN no texto, não há IBAN nem validação', () => {
    const { metadados } = lerMetadadosExtrato('EXTRATO DE CONTA À ORDEM');
    expect(metadados.iban).toBeUndefined();
    expect(metadados.ibanValido).toBeUndefined();
  });

  it.each(['P7S0', 'PI5O', 'PT5O', 'PTS0', 'P750', 'PIS0'])(
    '⚠️ aceita o erro do OCR em «PT50»: %s',
    (prefixo) => {
      const texto = `IBAN ${prefixo} ${impresso(valido1).slice(5)}`;
      expect(lerMetadadosExtrato(texto).metadados).toMatchObject({
        iban: valido1,
        ibanValido: true,
      });
    },
  );

  it('aceita espaços e pontos entre os algarismos, e o texto em minúsculas', () => {
    const algarismos = valido1.slice(4);
    const comPontos = algarismos.match(/.{1,3}/g)?.join('.') ?? '';
    const comEspacos = [...algarismos].join(' ');
    expect(lerMetadadosExtrato(`iban pt50${comPontos}`).metadados.iban).toBe(valido1);
    expect(lerMetadadosExtrato(`IBAN PT50 ${comEspacos}`).metadados.iban).toBe(valido1);
    expect(lerMetadadosExtrato(`IBAN PT50\n${comPontos}.\n`).metadados.iban).toBe(valido1);
    // Entre o «PT50» e o primeiro algarismo só pode haver espaços.
    expect(lerMetadadosExtrato(`IBAN PT50.${comPontos}`).metadados.iban).toBeUndefined();
  });

  it('lê só os 21 algarismos a seguir a «PT50» e precisa de todos', () => {
    expect(lerMetadadosExtrato(`IBAN ${valido1}9`).metadados.iban).toBe(valido1);
    expect(lerMetadadosExtrato(`IBAN ${valido1.slice(0, -1)}`).metadados.iban).toBeUndefined();
  });

  it('o «PT50» tem de começar uma palavra', () => {
    expect(lerMetadadosExtrato(`IBAN X${valido1}`).metadados.iban).toBeUndefined();
  });

  it('1.º: o que vem a seguir a «IBAN» e é válido, mesmo depois de outros válidos', () => {
    const texto = `${valido2}\nIBAN ${invalido1}\nIBAN: ${impresso(valido1)}`;
    expect(lerMetadadosExtrato(texto).metadados).toMatchObject({
      iban: valido1,
      ibanValido: true,
    });
  });

  it('o rótulo pode estar até 30 caracteres antes do IBAN, sem letras nem algarismos pelo meio', () => {
    const longe = `${valido2}\nIBAN${' '.repeat(28)}: ${valido1}`;
    expect(lerMetadadosExtrato(longe).metadados.iban).toBe(valido1);
    const demasiadoLonge = `${valido2}\nIBAN${' '.repeat(29)}: ${valido1}`;
    expect(lerMetadadosExtrato(demasiadoLonge).metadados.iban).toBe(valido2);
    const comPalavra = `${valido2}\nIBAN DA CONTA ${valido1}`;
    expect(lerMetadadosExtrato(comPalavra).metadados.iban).toBe(valido2);
  });

  it('2.º: sem rotulado válido, um válido no primeiro terço do texto, antes do rotulado inválido', () => {
    const texto = `${valido1}\nIBAN ${invalido1}\n${enchimento(10)}`;
    expect(lerMetadadosExtrato(texto).metadados).toMatchObject({
      iban: valido1,
      ibanValido: true,
    });
  });

  it('2.º: dos válidos no primeiro terço, fica o primeiro', () => {
    const texto = `${valido1} ${valido2}\n${enchimento(10)}`;
    expect(lerMetadadosExtrato(texto).metadados.iban).toBe(valido1);
  });

  it('3.º: um válido fora do primeiro terço perde para o rotulado inválido', () => {
    const texto = `IBAN ${invalido1}\n${enchimento(10)}${valido1}`;
    expect(lerMetadadosExtrato(texto).metadados).toMatchObject({
      iban: invalido1,
      ibanValido: false,
    });
  });

  it('4.º: sem rótulo nem válido no primeiro terço, fica o primeiro (mesmo inválido)', () => {
    const texto = `${invalido2}\n${invalido1}\n${enchimento(10)}${valido1}`;
    expect(lerMetadadosExtrato(texto).metadados).toMatchObject({
      iban: invalido2,
      ibanValido: false,
    });
  });

  it('o primeiro terço conta pela posição onde começa o IBAN (com o rótulo)', () => {
    // O texto tem 100 caracteres e o válido começa no 30 (fora) ou no 29 (dentro).
    const montar = (antes: number): string => {
      const inicio = `${invalido1}\n${'X'.repeat(antes - invalido1.length - 2)} `;
      return `${inicio}${valido1}`.padEnd(100, '.');
    };
    expect(lerMetadadosExtrato(montar(30)).metadados.iban).toBe(invalido1);
    expect(lerMetadadosExtrato(montar(29)).metadados.iban).toBe(valido1);
  });
});

describe('lerMetadadosExtrato: o banco', () => {
  /** ⚠️ A tabela da app Gabinete 1.10.30, código a código (dados públicos dos bancos). */
  const tabela = [
    ['0033', 'Millennium BCP'],
    ['0035', 'Caixa Geral de Depósitos'],
    ['0010', 'Banco BPI'],
    ['0018', 'Santander'],
    ['0036', 'Banco Montepio'],
    ['0045', 'Crédito Agrícola'],
    ['0170', 'ABANCA'],
    ['0007', 'Novo Banco'],
    ['0269', 'Bankinter'],
    ['0079', 'EuroBic'],
    ['0023', 'ActivoBank'],
    ['0193', 'Banco CTT'],
    ['0019', 'BBVA'],
    ['0061', 'Banco BiG'],
    ['0065', 'Best'],
    ['0038', 'Banif'],
    ['0043', 'Deutsche Bank'],
    ['0032', 'Barclays'],
    ['5180', 'Caixa Leiria'],
  ] as const;

  it('a tabela dos códigos é a da app, completa', () => {
    expect(BANCOS_POR_CODIGO).toEqual(Object.fromEntries(tabela));
  });

  it.each(tabela)('o código %s no IBAN → %s', (codigo, banco) => {
    for (const valido of [true, false]) {
      const iban = ibanPt(codigo, '000011112222333', valido);
      expect(lerMetadadosExtrato(`IBAN ${iban}`).metadados.banco).toBe(banco);
    }
  });

  it('o código ganha às palavras do texto', () => {
    const texto = `BANCO SANTANDER\nIBAN ${ibanPt('0033', '000011112222333')}`;
    expect(lerMetadadosExtrato(texto).metadados.banco).toBe('Millennium BCP');
  });

  /** ⚠️ As palavras da app Gabinete 1.10.30, uma a uma (o texto lê-se sem acentos e em maiúsculas). */
  it.each([
    ['Millennium bcp', 'Millennium BCP'],
    ['Caixa Geral de Depósitos', 'Caixa Geral de Depósitos'],
    ['CaixaDirecta Empresas', 'Caixa Geral de Depósitos'],
    ['CGD', 'Caixa Geral de Depósitos'],
    ['(CGD)', 'Caixa Geral de Depósitos'],
    ['BPI', 'Banco BPI'],
    ['Santander Totta', 'Santander'],
    ['Montepio', 'Banco Montepio'],
    ['Crédito Agrícola', 'Crédito Agrícola'],
    ['CCAM de algures', 'Crédito Agrícola'],
    ['Abanca', 'ABANCA'],
    ['Novo Banco', 'Novo Banco'],
    ['novobanco', 'Novo Banco'],
    ['Bankinter', 'Bankinter'],
    ['EuroBic', 'EuroBic'],
    ['ActivoBank', 'ActivoBank'],
    ['Banco CTT', 'Banco CTT'],
  ])('sem IBAN conhecido, «%s» no texto → %s', (palavras, banco) => {
    expect(lerMetadadosExtrato(`EXTRATO\n${palavras}\nFIM`).metadados.banco).toBe(banco);
  });

  it('as palavras procuram-se pela ordem da tabela, e não pela ordem do texto', () => {
    expect(lerMetadadosExtrato('SANTANDER E MILLENNIUM').metadados.banco).toBe('Millennium BCP');
  });

  it('um código que não está na tabela passa às palavras', () => {
    const texto = `BANKINTER\nIBAN ${ibanPt('9999', '000011112222333')}`;
    expect(lerMetadadosExtrato(texto).metadados.banco).toBe('Bankinter');
  });

  it('BPI e CGD só contam como palavras inteiras', () => {
    expect(lerMetadadosExtrato('ABPIX CGDX').metadados.banco).toBeUndefined();
  });

  it('sem código nem palavras, não há banco', () => {
    expect(lerMetadadosExtrato('BANCO QUALQUER').metadados.banco).toBeUndefined();
  });

  it('a tabela das palavras tem uma linha por banco, pela ordem da app', () => {
    expect(BANCOS_POR_PALAVRAS.map((b) => b.banco)).toEqual([
      'Millennium BCP',
      'Caixa Geral de Depósitos',
      'Banco BPI',
      'Santander',
      'Banco Montepio',
      'Crédito Agrícola',
      'ABANCA',
      'Novo Banco',
      'Bankinter',
      'EuroBic',
      'ActivoBank',
      'Banco CTT',
    ]);
  });
});

describe('lerMetadadosExtrato: o BIC', () => {
  it.each([
    ['BIC: ABCDPTPL', 'ABCDPTPL'],
    ['BIC/SWIFT ABCDPTPLXYZ', 'ABCDPTPLXYZ'],
    ['SWIFT/BIC | ABCDPT12', 'ABCDPT12'],
    ['Swift: abcdptpl', 'ABCDPTPL'],
    ['CÓDIGO SWIFT ABCDPTPL', 'ABCDPTPL'],
  ])('«%s» → %s', (texto, bic) => {
    expect(lerMetadadosExtrato(texto).metadados.bic).toBe(bic);
  });

  it('procura o código nos 60 caracteres a partir do rótulo', () => {
    const perto = `BIC${' '.repeat(48)}ABCDPTPL`;
    expect(lerMetadadosExtrato(perto).metadados.bic).toBe('ABCDPTPL');
    const longe = `BIC${' '.repeat(50)}ABCDPTPL`;
    expect(lerMetadadosExtrato(longe).metadados.bic).toBeUndefined();
  });

  it('só olha para o primeiro rótulo', () => {
    const texto = `BIC\n${'-'.repeat(60)}\nSWIFT: ABCDPTPL`;
    expect(lerMetadadosExtrato(texto).metadados.bic).toBeUndefined();
  });

  it('⚠️ só lê BIC portugueses (PT nas posições 5 e 6)', () => {
    expect(lerMetadadosExtrato('BIC: ABCDDEFF').metadados.bic).toBeUndefined();
  });

  it('«BIC» no fim de uma palavra não é o rótulo', () => {
    expect(lerMetadadosExtrato('EUROBIC ABCDPTPL').metadados.bic).toBeUndefined();
  });

  it('sem rótulo, não há BIC', () => {
    expect(lerMetadadosExtrato('ABCDPTPL').metadados.bic).toBeUndefined();
  });
});

describe('lerMetadadosExtrato: o n.º de conta', () => {
  it.each([
    ['CONTA: 12.345.678', '12345678'],
    ['Conta N.º 0012-3456-789', '00123456789'],
    ['CONTA Nº: 001234', '001234'],
    ['CONTA NO 1234567', '1234567'],
    ['Conta Extracto: 4.321.876', '4321876'],
    ['Conta Negócio N.º 7654321', '7654321'],
  ])('«%s» → %s', (texto, numero) => {
    expect(lerMetadadosExtrato(texto).metadados.numeroConta).toBe(numero);
  });

  it('precisa de pelo menos 6 algarismos, pontos ou traços, a começar por um algarismo', () => {
    expect(lerMetadadosExtrato('CONTA: 12345').metadados.numeroConta).toBeUndefined();
    expect(lerMetadadosExtrato('CONTA: .123456').metadados.numeroConta).toBeUndefined();
    expect(lerMetadadosExtrato('CONTA: 1-----').metadados.numeroConta).toBe('1');
  });

  it('sem rótulo, não há n.º de conta', () => {
    expect(lerMetadadosExtrato('N.º 12345678').metadados.numeroConta).toBeUndefined();
  });

  it('«CONTA» só conta como palavra inteira, e não dentro de outra (erro da app, #141)', () => {
    expect(lerMetadadosExtrato('DESCONTA 1234567').metadados.numeroConta).toBeUndefined();
    expect(lerMetadadosExtrato('CONTAS 123456').metadados.numeroConta).toBeUndefined();
    expect(lerMetadadosExtrato('SUBCONTA: 123456').metadados.numeroConta).toBeUndefined();
    const depois = 'DESCONTA 1234567\nCONTAS 123456\nCONTA: 7654321';
    expect(lerMetadadosExtrato(depois).metadados.numeroConta).toBe('7654321');
    expect(lerMetadadosExtrato('N.º DA CONTA: 7654321').metadados.numeroConta).toBe('7654321');
  });

  it.each([
    ['CONTA:123456', '123456'],
    ['CONTA 123456', '123456'],
    ['CONTA   :   123456', '123456'],
    ['CONTA\t123456', '123456'],
    ['CONTA N.º\n123456', '123456'],
    ['CONTA : : 123456', undefined],
    ['CONTA123456', undefined],
  ])('o separador: espaços com um «:» no máximo, ou só o «:» («%s» → %s)', (texto, numero) => {
    expect(lerMetadadosExtrato(texto).metadados.numeroConta).toBe(numero);
  });

  it('lê o mesmo que a expressão da app em todas as combinações de rótulos, separadores e números', () => {
    // A expressão do `meta` da app, com `\s*[:\s]\s*` (lenta com muitos espaços seguidos), serve de
    // oráculo: a de agora tem de dar a mesma correspondência e o mesmo número. O oráculo já tem o
    // «CONTA» como palavra inteira (a correção do erro da app, #141), para comparar só o separador.
    const daApp =
      /\bCONTA\b(?:\s+(?:N[.ºO°]*|EXTRACTO|NEGOCIO\s+N[.ºO°]*))?\s*[:\s]\s*(\d[\d.-]{5,})/;
    const pecas = ['CONTA', ' ', ':', ' : ', '\n', 'N.º', 'EXTRACTO', 'NEGOCIO NO', '123456', 'X'];
    const textos = pecas.flatMap((a) =>
      pecas.flatMap((b) => pecas.flatMap((c) => pecas.map((d) => `${a}${b}${c}${d}`))),
    );
    const resumo = (m: RegExpExecArray | null): string | undefined =>
      m ? `${m.index}|${m[0]}|${m[1]}` : undefined;
    for (const texto of textos) {
      expect(resumo(METADADOS_EXTRATO.numeroConta.exec(texto)), texto).toBe(
        resumo(daApp.exec(texto)),
      );
    }
  });

  it('muitos espaços seguidos sem número não prendem a leitura (sem retrocesso quadrático)', () => {
    // Com a expressão de antes, 50 000 espaços levavam segundos; agora, menos de 1 ms. O limite é
    // folgado para não falhar numa máquina lenta do CI.
    const texto = `CONTA${' '.repeat(50_000)}X`;
    const inicio = performance.now();
    expect(lerMetadadosExtrato(texto).metadados.numeroConta).toBeUndefined();
    expect(performance.now() - inicio).toBeLessThan(1000);
  });
});

describe('lerMetadadosExtrato: o período', () => {
  const dia = criarDataCivil;

  it.each([
    ['PERÍODO: 2026-03-01 A 2026-03-31', dia(2026, 3, 1), dia(2026, 3, 31)],
    ['Extrato de 01/03/2026 a 31/03/2026', dia(2026, 3, 1), dia(2026, 3, 31)],
    ['EXTRACTO DE 1.3.2026 ATÉ 31.3.2026', dia(2026, 3, 1), dia(2026, 3, 31)],
    ['Movimentos de 2026/12/01 até 2027/01/05', dia(2026, 12, 1), dia(2027, 1, 5)],
    ['PERIODO 01-03-2026 - 2026-03-31', dia(2026, 3, 1), dia(2026, 3, 31)],
  ])('«%s»', (texto, inicio, fim) => {
    expect(lerMetadadosExtrato(texto).periodo).toEqual({ inicio, fim });
  });

  it('o rótulo curto «DE» só conta no início de uma palavra (erro da app, #141)', () => {
    const texto = 'UNIDADE 01-03-2026 E 31-03-2026\nPERIODO 01-04-2026 A 30-04-2026';
    expect(lerMetadadosExtrato(texto).periodo).toEqual({
      inicio: dia(2026, 4, 1),
      fim: dia(2026, 4, 30),
    });
    expect(lerMetadadosExtrato('UNIDADE 01-03-2026 E 31-03-2026').periodo).toEqual({});
    // No início de uma palavra continua a contar, mesmo que a palavra não seja só «DE».
    expect(lerMetadadosExtrato('DESDE 01-03-2026 ATE 31-03-2026').periodo).toEqual({
      inicio: dia(2026, 3, 1),
      fim: dia(2026, 3, 31),
    });
  });

  it('as duas datas têm de estar na mesma linha', () => {
    expect(lerMetadadosExtrato('PERIODO 01/03/2026\n31/03/2026').periodo).toEqual({});
  });

  it('uma data que não existe no calendário fica de fora (sem passar à outra forma)', () => {
    const texto =
      'PERIODO 31/02/2026 A 31/03/2026\nDATA DO EXTRATO ANTERIOR 28/02/2026\nDATA DO EXTRATO ATUAL 01/04/2026';
    expect(lerMetadadosExtrato(texto).periodo).toEqual({ fim: dia(2026, 3, 31) });
  });

  it('⚠️ «data do extrato anterior/atual»: início = anterior, fim = atual − 1 dia', () => {
    const texto = 'DATA DO EXTRATO ANTERIOR: 28/02/2026\nDATA DO EXTRATO ATUAL: 31/03/2026';
    expect(lerMetadadosExtrato(texto).periodo).toEqual({
      inicio: dia(2026, 2, 28),
      fim: dia(2026, 3, 30),
    });
  });

  it('«anterior/atual» atravessa o mês e o ano, sem «do» e com outra ordem', () => {
    const texto = 'Data extrato atual 01.01.2027 | Data extrato anterior 30.11.2026';
    expect(lerMetadadosExtrato(texto).periodo).toEqual({
      inicio: dia(2026, 11, 30),
      fim: dia(2026, 12, 31),
    });
  });

  it('«anterior/atual» precisa das duas datas', () => {
    expect(lerMetadadosExtrato('DATA DO EXTRATO ANTERIOR 28/02/2026').periodo).toEqual({});
    expect(lerMetadadosExtrato('DATA DO EXTRATO ATUAL 31/03/2026').periodo).toEqual({});
  });

  it('«anterior/atual» com uma data impossível deixa essa ponta de fora', () => {
    const texto = 'DATA DO EXTRATO ANTERIOR 28/02/2026 / DATA DO EXTRATO ATUAL 32/03/2026';
    expect(lerMetadadosExtrato(texto).periodo).toEqual({ inicio: dia(2026, 2, 28) });
  });

  it('«anterior/atual» com o atual em 01/01/0001 deixa o fim de fora (não há dia antes)', () => {
    const texto =
      'DATA DO EXTRATO ANTERIOR 01-01-0001\nDATA DO EXTRATO ATUAL 01-01-0001\nCONTA 123456';
    expect(lerMetadadosExtrato(texto)).toEqual({
      metadados: { numeroConta: '123456' },
      periodo: { inicio: dia(1, 1, 1) },
      avisos: [],
    });
  });

  it('«anterior/atual» com o atual em 02/01/0001 tem o fim em 01/01/0001', () => {
    const texto = 'DATA DO EXTRATO ANTERIOR 01-01-0001\nDATA DO EXTRATO ATUAL 02-01-0001';
    expect(lerMetadadosExtrato(texto).periodo).toEqual({ inicio: dia(1, 1, 1), fim: dia(1, 1, 1) });
  });

  it('sem período no texto, fica vazio', () => {
    expect(lerMetadadosExtrato('EXTRATO').periodo).toEqual({});
  });

  it('um período ao contrário não se aceita e dá um aviso (erro da app, #141)', () => {
    expect(lerMetadadosExtrato('PERIODO 31/03/2026 A 01/03/2026')).toEqual({
      metadados: {},
      periodo: {},
      avisos: [
        'Período do cabeçalho ao contrário (de 31/03/2026 a 01/03/2026): o início é depois do fim, por isso não se usou.',
      ],
    });
  });

  it('«anterior» e «atual» na mesma data dão um período ao contrário (erro da app, #141)', () => {
    const texto = 'DATA DO EXTRATO ANTERIOR 31/03/2026\nDATA DO EXTRATO ATUAL 31/03/2026';
    expect(lerMetadadosExtrato(texto)).toEqual({
      metadados: {},
      periodo: {},
      avisos: [
        'Período do cabeçalho ao contrário (de 31/03/2026 a 30/03/2026): o início é depois do fim, por isso não se usou.',
      ],
    });
  });

  it('um período de um só dia aceita-se, sem aviso', () => {
    const umDia = lerMetadadosExtrato('PERIODO 29/02/2028 A 29/02/2028');
    expect(umDia.periodo).toEqual({ inicio: dia(2028, 2, 29), fim: dia(2028, 2, 29) });
    expect(umDia.avisos).toEqual([]);
    const texto = 'DATA DO EXTRATO ANTERIOR 31/12/2026\nDATA DO EXTRATO ATUAL 01/01/2027';
    expect(lerMetadadosExtrato(texto)).toEqual({
      metadados: {},
      periodo: { inicio: dia(2026, 12, 31), fim: dia(2026, 12, 31) },
      avisos: [],
    });
  });

  it('o período ao contrário confere-se pelo dia, pelo mês e pelo ano', () => {
    const aoContrario = [
      '01/04/2026 A 31/03/2026',
      '02/03/2027 A 01/03/2027',
      '01/01/2027 A 31/12/2026',
    ];
    for (const datas of aoContrario) {
      expect(lerMetadadosExtrato(`PERIODO ${datas}`).periodo, datas).toEqual({});
    }
  });

  it('com uma das pontas de fora não há o que conferir, e fica a outra, sem aviso', () => {
    expect(lerMetadadosExtrato('PERIODO 31/03/2026 A 31/02/2026')).toEqual({
      metadados: {},
      periodo: { inicio: dia(2026, 3, 31) },
      avisos: [],
    });
  });
});

describe('lerMetadadosExtrato: o n.º do extrato', () => {
  it.each([
    ['EXTRATO 3/2026', '3/2026'],
    ['Extracto n.º 12 / 2026', '12/2026'],
    ['NR. EXT. 2026/045', '2026/045'],
    ['NR EXT: 2026 / 7', '2026/7'],
    ['EXTRATO N.º 15', '15'],
    ['Extrato Nº: 00123', '00123'],
    ['EXTRACTO NO 7', '7'],
  ])('«%s» → %s', (texto, numero) => {
    expect(lerMetadadosExtrato(texto).metadados.numeroExtrato).toBe(numero);
  });

  it('um número de 6 algarismos não é o n.º do extrato', () => {
    expect(lerMetadadosExtrato('EXTRATO N.º 123456').metadados.numeroExtrato).toBeUndefined();
  });

  it('as datas do período não passam por n.º do extrato', () => {
    const texto = 'EXTRATO DE 01/03/2026 A 31/03/2026';
    expect(lerMetadadosExtrato(texto).metadados.numeroExtrato).toBeUndefined();
  });
  it.each([
    'Extrato de 2026/03/01 a 2026/03/31',
    'EXTRATO DE 2026/3/1 A 2026/3/31',
    'NR EXT 2026/03-01',
    'EXTRATO N.º 2026/03/01',
    'EXTRATO NO 2026.03.01 A 2026.03.31',
  ])('um período AAAA/MM/DD não passa por n.º do extrato (erro da app, #141): «%s»', (texto) => {
    expect(lerMetadadosExtrato(texto).metadados.numeroExtrato).toBeUndefined();
  });

  it('depois de uma data do período, procura o n.º do extrato mais à frente', () => {
    const texto = 'Extrato de 2026/03/01 a 2026/03/31\nExtrato 3/2026';
    expect(lerMetadadosExtrato(texto)).toMatchObject({
      metadados: { numeroExtrato: '3/2026' },
      periodo: { inicio: criarDataCivil(2026, 3, 1), fim: criarDataCivil(2026, 3, 31) },
    });
  });

  it('o n.º do extrato lê-se como na app quando não começa uma data', () => {
    expect(lerMetadadosExtrato('NR EXT 2026/04512').metadados.numeroExtrato).toBe('2026/0451');
    expect(lerMetadadosExtrato('EXTRATO 3/20261').metadados.numeroExtrato).toBe('3/2026');
    expect(lerMetadadosExtrato('EXTRATO 3/2026-X').metadados.numeroExtrato).toBe('3/2026');
    expect(lerMetadadosExtrato('EXTRATO 3/2026.').metadados.numeroExtrato).toBe('3/2026');
    expect(lerMetadadosExtrato('EXTRATO N.º 15.').metadados.numeroExtrato).toBe('15');
    expect(lerMetadadosExtrato('EXTRATO N.º 15/X').metadados.numeroExtrato).toBe('15');
    expect(lerMetadadosExtrato('EXTRATO 3/2026-1').metadados.numeroExtrato).toBe('3/2026');
    expect(lerMetadadosExtrato('EXTRATO N.º 15/26').metadados.numeroExtrato).toBe('15');
    expect(lerMetadadosExtrato('EXTRATO N.º 3-1').metadados.numeroExtrato).toBe('3');
    expect(lerMetadadosExtrato('EXTRATO N.º 12345/2026').metadados.numeroExtrato).toBe('12345');
  });
});

describe('lerMetadadosExtrato: um cabeçalho inteiro', () => {
  it('lê tudo de uma vez', () => {
    const iban = ibanPt('0036', '000098765432100');
    const texto = [
      'Banco Montepio',
      'Extrato n.º 3/2026',
      'Período de 01/03/2026 a 31/03/2026',
      `Conta N.º 123-45.67890-1   IBAN: ${impresso(iban)}   BIC/SWIFT: ABCDPTPL`,
      'Data Mov. Data Valor Descritivo Débito Crédito Saldo',
    ].join('\n');
    expect(lerMetadadosExtrato(texto)).toEqual({
      metadados: {
        iban,
        ibanValido: true,
        banco: 'Banco Montepio',
        bic: 'ABCDPTPL',
        numeroConta: '12345678901',
        numeroExtrato: '3/2026',
      },
      periodo: { inicio: criarDataCivil(2026, 3, 1), fim: criarDataCivil(2026, 3, 31) },
      avisos: [],
    });
  });

  it('um texto vazio não tem metadados', () => {
    expect(lerMetadadosExtrato('')).toEqual({ metadados: {}, periodo: {}, avisos: [] });
    expect(lerMetadadosExtrato(' \n\t ')).toEqual({ metadados: {}, periodo: {}, avisos: [] });
  });
});

describe('as constantes', () => {
  it('estão congeladas', () => {
    expect(Object.isFrozen(BANCOS_POR_CODIGO)).toBe(true);
    expect(Object.isFrozen(BANCOS_POR_PALAVRAS)).toBe(true);
    expect(BANCOS_POR_PALAVRAS.every((b) => Object.isFrozen(b))).toBe(true);
    expect(Object.isFrozen(METADADOS_EXTRATO)).toBe(true);
  });

  it('o primeiro terço do texto é 0,3 e o IBAN escreve-se sempre com PT50', () => {
    expect(METADADOS_EXTRATO.fracaoDoInicio).toBe(0.3);
    expect(METADADOS_EXTRATO.prefixoIban).toBe('PT50');
    expect(METADADOS_EXTRATO.janelaDoBic).toBe(60);
  });
});
