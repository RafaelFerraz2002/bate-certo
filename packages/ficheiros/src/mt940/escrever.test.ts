import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { criarGerador, type DataFicticia, type ExtratoFicticio } from '@bate-certo/dados-ficticios';
import { cents, somar } from '@bate-certo/dinheiro';
import {
  criarDataCivil,
  validarIban,
  type DataCivil,
  type ExtratoLido,
  type MovimentoLido,
} from '@bate-certo/dominio';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  codigoTransacao,
  escreverMt940,
  nomeFicheiroMt940,
  nomesFicheirosMt940,
} from './escrever.ts';
import { lerMt940 } from './ler.ts';
import { ErroMt940 } from './regras.ts';
import { validarMt940 } from './validar.ts';

// O escritor de MT940 (#85). Extratos, descritivos e valores inventados. O IBAN tem o dígito de
// controlo errado (confere-se abaixo), por isso pode ficar escrito aqui e nos ficheiros de referência.

const IBAN = 'PT50999900001111222233334';
const REFERENCIA = join(import.meta.dirname, 'referencia');

const dia = (ano: number, mes: number, d: number): DataCivil => criarDataCivil(ano, mes, d);

function movimento(
  data: DataCivil,
  lado: 'C' | 'D',
  valor: number,
  descritivo: string,
  dataValor = data,
): MovimentoLido {
  return {
    dataLancamento: data,
    dataValor,
    valor: cents(valor),
    lado,
    descritivo,
    confianca: 1,
    estado: 'ok',
    dataPreenchida: false,
  };
}

function extrato(
  inicio: DataCivil,
  fim: DataCivil,
  saldoInicial: number,
  movimentos: readonly MovimentoLido[],
  metadados: ExtratoLido['metadados'] = { iban: IBAN, banco: 'Banco Fictício' },
): ExtratoLido {
  const final = somar([
    cents(saldoInicial),
    ...movimentos.map((m) => (m.lado === 'C' ? m.valor : cents(0 - m.valor))),
  ]);
  return {
    metadados,
    periodo: { inicio, fim },
    saldoInicial: { valor: cents(saldoInicial), origem: 'lido' },
    saldoFinal: { valor: cents(final), origem: 'lido' },
    movimentos,
    avisos: [],
  };
}

/** Os três extratos dos ficheiros de referência. */
const NORMAL = extrato(dia(2031, 3, 1), dia(2031, 3, 31), 150_000, [
  movimento(dia(2031, 3, 2), 'C', 25_000, 'TRF DE CLIENTE FICTICIO', dia(2031, 3, 3)),
  movimento(dia(2031, 3, 15), 'D', 1_250, 'COMISSAO DE MANUTENCAO'),
  movimento(dia(2031, 3, 31), 'D', 30_000, 'DD SEGURO FICTICIO', dia(2031, 4, 1)),
]);
const NUMERO_NORMAL = { ...NORMAL, metadados: { ...NORMAL.metadados, numeroExtrato: '3/2031' } };

// Começa a 1 de janeiro (o :60F: fica a 31 de dezembro) e acaba a 29 de fevereiro.
const NEGATIVO = extrato(dia(2032, 1, 1), dia(2032, 2, 29), -20_000, [
  movimento(dia(2032, 1, 5), 'D', 5_000, 'LEVANTAMENTO ATM FICTICIO'),
  movimento(dia(2032, 2, 29), 'C', 10_000, 'JUROS CREDORES'),
]);

const LONGO = 'Transferência do ordenado de Março — açúcar, café & pão (€ 12) ';
const DESCRITIVO_LONGO = extrato(dia(2031, 12, 1), dia(2031, 12, 31), 0, [
  movimento(dia(2031, 12, 30), 'C', 123_456, LONGO.repeat(8)),
  movimento(dia(2031, 12, 31), 'D', 1, '   '),
]);

describe('escreverMt940: ficheiros de referência', () => {
  it('o IBAN dos testes é fictício (o dígito de controlo está errado)', () => {
    expect(validarIban(IBAN)).toBe(false);
  });

  it.each([
    ['normal', NUMERO_NORMAL],
    ['saldo-negativo', NEGATIVO],
    ['descritivo-longo', DESCRITIVO_LONGO],
  ])('%s.txt, byte a byte (CRLF, ASCII, «-» no fim)', (nome, lido) => {
    const { texto } = escreverMt940(lido);
    expect(texto).toBe(readFileSync(join(REFERENCIA, `${nome}.txt`), 'latin1'));
    expect(texto).toMatch(/^[\x20-\x7e\r\n]*\r\n-\r\n$/);
    expect(texto.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });
});

describe('escreverMt940: os campos', () => {
  const linhas = (lido: ExtratoLido): string[] => escreverMt940(lido).texto.split('\r\n');

  it(':60F: com o dia anterior ao início, também a 1 de janeiro', () => {
    expect(linhas(NORMAL)).toContain(':60F:C310228EUR1500,00');
    expect(linhas(NEGATIVO)).toContain(':60F:D311231EUR200,00');
  });

  it(':62F: e :64: com o saldo calculado, mesmo que o saldo final lido falte', () => {
    const semFinal: ExtratoLido = { ...NEGATIVO, saldoFinal: undefined };
    expect(linhas(semFinal).slice(-4)).toEqual([
      ':62F:D320229EUR150,00',
      ':64:D320229EUR150,00',
      '-',
      '',
    ]);
  });

  it(':28C: pelo n.º do extrato (a parte com até 4 caracteres e menor do que 1000), senão o mês', () => {
    const comNumero = (numeroExtrato: string): string | undefined =>
      linhas({ ...NORMAL, metadados: { ...NORMAL.metadados, numeroExtrato } })[2];
    expect(comNumero('2031/007')).toBe(':28C:7/1');
    expect(comNumero('12/2031')).toBe(':28C:12/1');
    expect(comNumero('2031/2032')).toBe(':28C:2031/1');
    expect(comNumero('0')).toBe(':28C:3/1');
    expect(comNumero('')).toBe(':28C:3/1');
    expect(linhas(NORMAL)[2]).toBe(':28C:3/1');
  });

  it(':25: com o n.º da conta quando não há IBAN', () => {
    expect(linhas({ ...NORMAL, metadados: { numeroConta: '12345678901' } })[1]).toBe(
      ':25:12345678901',
    );
  });

  it('sem período, as datas vêm do último movimento', () => {
    const semPeriodo: ExtratoLido = { ...NORMAL, periodo: undefined };
    expect(linhas(semPeriodo).slice(0, 4)).toEqual([
      ':20:STMT20310331',
      `:25:${IBAN}`,
      ':28C:3/1',
      ':60F:C310330EUR1500,00',
    ]);
  });

  it('o ano do :20: tem sempre 4 algarismos', () => {
    const antigo = extrato(dia(999, 1, 2), dia(999, 1, 31), 0, []);
    expect(linhas(antigo)[0]).toBe(':20:STMT09990131');
    expect(linhas(antigo)[3]).toBe(':60F:C990101EUR0,00');
  });

  it('montantes enormes, sem milhares', () => {
    const grande = Number.MAX_SAFE_INTEGER - 1;
    const lido = extrato(dia(2031, 1, 1), dia(2031, 1, 31), 1, [
      movimento(dia(2031, 1, 2), 'C', grande, 'X'),
    ]);
    expect(linhas(lido)).toContain(':61:3101020102C90071992547409,90NMSCNONREF//0001');
    expect(linhas(lido)).toContain(':62F:C310131EUR90071992547409,91');
  });

  it('o corte do :86: dá um aviso; sem corte, nenhum', () => {
    expect(escreverMt940(NORMAL).avisos).toEqual([]);
    expect(escreverMt940(DESCRITIVO_LONGO).avisos).toEqual([
      'O descritivo do movimento 1 tem mais de 65 caracteres: no MT940 vão só os primeiros 65.',
    ]);
  });
});

describe('escreverMt940: o saldo inicial negativo dá um aviso (o Primavera lê-o como positivo, #157)', () => {
  const AVISO_SALDO =
    'Este extrato começa com saldo negativo: no Primavera, o saldo inicial aparece como positivo e a coluna Saldo fica errada. Os movimentos e o saldo final estão certos.';
  const comSaldoInicial = (saldoInicial: number): ExtratoLido =>
    extrato(dia(2031, 1, 1), dia(2031, 1, 31), saldoInicial, [
      movimento(dia(2031, 1, 2), 'C', 1_000, 'TRF DE CLIENTE FICTICIO'),
    ]);

  it('negativo: o aviso, e o ficheiro continua igual ao de referência (:60F:D…, norma SWIFT)', () => {
    const { texto, avisos } = escreverMt940(NEGATIVO);
    expect(avisos).toEqual([AVISO_SALDO]);
    expect(texto).toBe(readFileSync(join(REFERENCIA, 'saldo-negativo.txt'), 'latin1'));
    expect(texto).toContain('\r\n:60F:D311231EUR200,00\r\n');
  });

  it('−0,01 € já dá o aviso', () => {
    const { texto, avisos } = escreverMt940(comSaldoInicial(-1));
    expect(avisos).toEqual([AVISO_SALDO]);
    expect(texto).toContain('\r\n:60F:D301231EUR0,01\r\n');
  });

  it.each([
    ['0,00 €', 0],
    ['−0', -0],
    ['0,01 €', 1],
    ['1500,00 €', 150_000],
  ])('%s: sem aviso', (_nome, saldoInicial) => {
    const { texto, avisos } = escreverMt940(comSaldoInicial(saldoInicial));
    expect(avisos).toEqual([]);
    expect(texto).toMatch(/\r\n:60F:C301231EUR/);
  });

  it('um saldo final negativo, com o inicial positivo, não dá o aviso', () => {
    const lido = extrato(dia(2031, 1, 1), dia(2031, 1, 31), 100, [
      movimento(dia(2031, 1, 2), 'D', 500, 'COMPRA EM LOJA FICTICIA'),
    ]);
    const { texto, avisos } = escreverMt940(lido);
    expect(avisos).toEqual([]);
    expect(texto).toContain('\r\n:62F:D310131EUR4,00\r\n');
  });

  it('com um descritivo cortado: primeiro o aviso do saldo, depois o do corte', () => {
    const lido = extrato(dia(2031, 1, 1), dia(2031, 1, 31), -5_000, [
      movimento(dia(2031, 1, 2), 'C', 1_000, 'X'.repeat(66)),
    ]);
    expect(escreverMt940(lido).avisos).toEqual([
      AVISO_SALDO,
      'O descritivo do movimento 1 tem mais de 65 caracteres: no MT940 vão só os primeiros 65.',
    ]);
  });
});

describe('escreverMt940: o que se recusa', () => {
  const recusa = (lido: ExtratoLido, opcoes?: Parameters<typeof escreverMt940>[1]): string => {
    try {
      escreverMt940(lido, opcoes);
    } catch (erro) {
      expect(erro).toBeInstanceOf(ErroMt940);
      return (erro as Error).message;
    }
    throw new Error('Devia ter recusado.');
  };

  it('uma linha a zero', () => {
    const lido = extrato(dia(2031, 1, 1), dia(2031, 1, 31), 100, [
      movimento(dia(2031, 1, 2), 'C', 0, 'X'),
    ]);
    expect(recusa(lido)).toBe(
      'O movimento 1 tem o montante a zero: o MT940 não aceita linhas a zero. Corrija-o ou retire-o.',
    );
  });

  it('um extrato que não se pode exportar (sem saldo inicial, saldo final diferente)', () => {
    expect(recusa({ ...NORMAL, saldoInicial: undefined, saldoFinal: undefined })).toMatch(
      /não tem saldo inicial/,
    );
    const diferente: ExtratoLido = { ...NORMAL, saldoFinal: { valor: cents(1), origem: 'lido' } };
    expect(recusa(diferente)).toMatch(/saldo final calculado/);
  });

  it('uma correção a zero, a um movimento que não existe, ou um valor negativo: sempre ErroMt940', () => {
    const aZero = [
      { movimento: 1, campo: 'valor', valorLido: cents(1_250), valorNovo: cents(0) },
    ] as const;
    expect(recusa(NORMAL, { correcoes: aZero })).toBe(
      'O movimento 2 tem o montante a zero: o MT940 não aceita linhas a zero. Corrija-o ou retire-o.',
    );
    const inexistente = [
      { movimento: 9, campo: 'valor', valorLido: cents(1), valorNovo: cents(2) },
    ] as const;
    expect(recusa(NORMAL, { correcoes: inexistente })).toMatch(/não existe no extrato/);
    const negativo = extrato(dia(2031, 1, 1), dia(2031, 1, 31), 100, [
      movimento(dia(2031, 1, 2), 'C', -5, 'X'),
    ]);
    expect(recusa(negativo)).toMatch(/tem de ser positivo/);
  });

  it('as correções da pessoa entram antes de verificar e de escrever', () => {
    const correcoes = [
      { movimento: 1, campo: 'valor', valorLido: cents(1_250), valorNovo: cents(1_000) },
    ] as const;
    expect(recusa(NORMAL, { correcoes })).toMatch(/saldo final calculado/);
    const corrigido: ExtratoLido = { ...NORMAL, saldoFinal: undefined };
    expect(escreverMt940(corrigido, { correcoes }).texto).toContain(
      ':61:3103150315D10,00NCHGNONREF//0002',
    );
  });

  it('sem IBAN nem conta', () => {
    expect(recusa({ ...NORMAL, metadados: {} })).toBe(
      'O extrato não tem IBAN nem n.º de conta: indique-o.',
    );
  });

  it('um MT940 que não passa a releitura (a conta fora do conjunto SWIFT)', () => {
    expect(recusa({ ...NORMAL, metadados: { numeroConta: 'CONTA_1' } })).toBe(
      'O MT940 gerado não passou a validação: linha 2: caracteres fora do conjunto SWIFT.',
    );
  });

  it('sem datas (sem período nem movimentos), ou a começar em 01/01/0001', () => {
    expect(
      recusa({ ...extrato(dia(2031, 1, 1), dia(2031, 1, 2), 0, []), periodo: undefined }),
    ).toBe('O extrato não tem período nem movimentos: sem datas não se escreve o MT940.');
    expect(recusa(extrato(dia(1, 1, 1), dia(1, 1, 31), 0, []))).toBe(
      'O extrato começa a 01/01/0001: não há dia anterior para o saldo inicial (:60F:).',
    );
  });
});

describe('escreverMt940: o :86: numa só linha, com os primeiros 65 caracteres (erro da app, decisão do dono no #156)', () => {
  /** O :86: do único movimento, linha a linha (sem o prefixo `:86:`), os avisos e o descritivo relido. */
  const descritivoEscrito = (
    descritivo: string,
  ): { linhas: string[]; avisos: readonly string[]; relido: string | undefined } => {
    const lido = extrato(dia(2031, 1, 1), dia(2031, 1, 31), 0, [
      movimento(dia(2031, 1, 2), 'C', 100, descritivo),
    ]);
    const { texto, avisos } = escreverMt940(lido);
    expect(validarMt940(texto)).toEqual({ ok: true, erros: [], movimentos: 1 });
    const todas = texto.split('\r\n');
    const inicio = todas.findIndex((l) => l.startsWith(':86:'));
    // O fim é «:62F:», «:64:», «-» e a linha vazia depois do último CRLF.
    const linhas = [todas[inicio]?.slice(4) ?? '', ...todas.slice(inicio + 1, -4)];
    return { linhas, avisos, relido: lerMt940(texto).movimentos[0]?.descritivo };
  };
  const AVISO =
    'O descritivo do movimento 1 tem mais de 65 caracteres: no MT940 vão só os primeiros 65.';

  it('com exatamente 65 caracteres sai igual, numa linha, e sem aviso', () => {
    const descritivo = `${'A'.repeat(64)}Z`;
    expect(descritivoEscrito(descritivo)).toEqual({
      linhas: [descritivo],
      avisos: [],
      relido: descritivo,
    });
  });

  it('com 66 caracteres sai só com os primeiros 65 e com o aviso; a releitura dá o cortado', () => {
    const descritivo = `${'A'.repeat(65)}Z`;
    expect(descritivoEscrito(descritivo)).toEqual({
      linhas: ['A'.repeat(65)],
      avisos: [AVISO],
      relido: 'A'.repeat(65),
    });
  });

  it('um descritivo muito longo também fica numa linha (a app escrevia até 6)', () => {
    const descritivo = 'TRF DE CLIENTE FICTICIO '.repeat(20);
    const { linhas, avisos, relido } = descritivoEscrito(descritivo);
    expect(linhas).toEqual([descritivo.slice(0, 65)]);
    expect(avisos).toEqual([AVISO]);
    expect(relido).toBe(descritivo.slice(0, 65).trim());
  });

  it.each(['-', ':20:', ':61:3101020102C1,00NMSC', ':62F:C310131EUR1,00'])(
    'o que vem depois dos 65 («%s»…) não chega ao ficheiro, que continua válido',
    (prefixo) => {
      const { linhas, avisos } = descritivoEscrito(`${'A'.repeat(65)}${prefixo}FIM`);
      expect(linhas).toEqual(['A'.repeat(65)]);
      expect(avisos).toEqual([AVISO]);
    },
  );

  it('os acentos e os símbolos convertem-se antes de contar', () => {
    // 65 letras com acento (o «a» e o acento separados): 130 posições, mas 65 caracteres no MT940.
    const acentos = 'á'.repeat(65);
    expect(acentos).toHaveLength(130);
    expect(descritivoEscrito(acentos)).toEqual({
      linhas: ['a'.repeat(65)],
      avisos: [],
      relido: 'a'.repeat(65),
    });
    // Os símbolos fora do conjunto SWIFT passam a espaço, juntam-se e saem das pontas.
    const simbolos = `${'Ç'.repeat(63)} € € ${'€'.repeat(5)}`;
    expect(descritivoEscrito(simbolos)).toEqual({
      linhas: ['C'.repeat(63)],
      avisos: [],
      relido: 'C'.repeat(63),
    });
  });

  it.each(['', '   ', '€€€'])(
    'o descritivo «%s» (vazio depois da limpeza) sai como MOVIMENTO, sem aviso',
    (descritivo) => {
      expect(descritivoEscrito(descritivo)).toEqual({
        linhas: ['MOVIMENTO'],
        avisos: [],
        relido: 'MOVIMENTO',
      });
    },
  );

  it('um aviso por movimento cortado, com o seu n.º', () => {
    const lido = extrato(dia(2031, 1, 1), dia(2031, 1, 31), 0, [
      movimento(dia(2031, 1, 2), 'C', 100, 'B'.repeat(66)),
      movimento(dia(2031, 1, 3), 'C', 100, 'CURTO'),
      movimento(dia(2031, 1, 4), 'D', 50, 'D'.repeat(200)),
    ]);
    expect(escreverMt940(lido).avisos).toEqual([
      AVISO,
      'O descritivo do movimento 3 tem mais de 65 caracteres: no MT940 vão só os primeiros 65.',
    ]);
  });
});

describe('escreverMt940: qualquer extrato fictício que confira (R4)', () => {
  const civil = ({ ano, mes, dia: d }: DataFicticia): DataCivil => criarDataCivil(ano, mes, d);
  const lidoDoGerador = (ficticio: ExtratoFicticio): ExtratoLido =>
    extrato(
      civil(ficticio.inicio),
      civil(ficticio.fim),
      ficticio.saldoInicial,
      ficticio.movimentos.map((m) =>
        movimento(
          civil(m.dataLancamento),
          m.valor > 0 ? 'C' : 'D',
          Math.abs(m.valor),
          m.descritivo,
          civil(m.dataValor),
        ),
      ),
      { iban: ficticio.conta.iban, banco: ficticio.conta.banco.nome },
    );

  it('a validação passa e o n.º de :61: é o n.º de movimentos', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer({ min: 0, max: 30 }), (semente, quantos) => {
        const gerador = criarGerador(semente);
        const conta = gerador.gabinetes()[0]?.empresas[0]?.contas[0];
        if (conta === undefined) throw new Error('O gerador não deu nenhuma conta.');
        const lido = lidoDoGerador(gerador.extrato(conta, { movimentos: quantos }));
        const validacao = validarMt940(escreverMt940(lido).texto);
        expect(validacao).toEqual({ ok: true, erros: [], movimentos: quantos });
      }),
      { numRuns: 40 },
    );
  });
});

describe('codigoTransacao: um caso por código, pela ordem da app', () => {
  it.each([
    ['Imposto do selo s/ comissão', 'NTAX'],
    ['COM. MANUTENÇÃO CONTA', 'NCHG'],
    ['Pagamento de ordenado', 'NSAL'],
    ['SEPA DD SEGURO FICTICIO', 'NDDT'],
    ['JUROS DEVEDORES', 'NINT'],
    ['LEVANTAMENTO ATM', 'NCHK'],
    ['CHEQUE 123', 'NCHK'],
    ['TRF P/ FORNECEDOR', 'NTRF'],
    ['COMPRA EM LOJA FICTICIA', 'NMSC'],
    ['', 'NMSC'],
  ])('«%s» → %s', (descritivo, codigo) => {
    expect(codigoTransacao(descritivo)).toBe(codigo);
  });
});

describe('nomeFicheiroMt940 e nomesFicheirosMt940', () => {
  it('banco sem acentos, os últimos 8 do IBAN e AAAAMM do fim', () => {
    expect(nomeFicheiroMt940(NORMAL)).toBe('MT940_Banco_Ficticio_22233334_203103.txt');
  });

  it('sem banco, «BANCO»; sem IBAN, a conta', () => {
    expect(nomeFicheiroMt940({ ...NEGATIVO, metadados: { numeroConta: '9876543210' } })).toBe(
      'MT940_BANCO_76543210_203202.txt',
    );
  });

  it('sem IBAN nem conta, ou sem datas, recusa', () => {
    expect(() => nomeFicheiroMt940({ ...NORMAL, metadados: {} })).toThrow(ErroMt940);
    const semDatas: ExtratoLido = { ...NORMAL, periodo: undefined, movimentos: [] };
    expect(() => nomeFicheiroMt940(semDatas)).toThrow(ErroMt940);
  });

  it('nomes repetidos levam _2, _3…; uma lista vazia dá uma lista vazia', () => {
    expect(nomesFicheirosMt940([NORMAL, NEGATIVO, NORMAL, NORMAL])).toEqual([
      'MT940_Banco_Ficticio_22233334_203103.txt',
      'MT940_Banco_Ficticio_22233334_203202.txt',
      'MT940_Banco_Ficticio_22233334_203103_2.txt',
      'MT940_Banco_Ficticio_22233334_203103_3.txt',
    ]);
    expect(nomesFicheirosMt940([])).toEqual([]);
  });
});
