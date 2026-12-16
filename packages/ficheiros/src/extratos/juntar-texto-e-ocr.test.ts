import { cents } from '@bate-certo/dinheiro';
import { criarDataCivil, type MovimentoLido } from '@bate-certo/dominio';
import { describe, expect, it } from 'vitest';

import { juntarTextoEOcr } from './juntar-texto-e-ocr.ts';
import type { ExtratoLidoDoPdf } from './ler-extrato.ts';

// Dois `ExtratoLido` sintéticos: o do texto (montantes exatos, datas e IBAN com caracteres em falta)
// e o do OCR. A junção não valida os IBAN, só olha para `ibanValido`: por isso são só rótulos.

const IBAN_DO_TEXTO = 'IBAN-DO-TEXTO';
const IBAN_DO_OCR = 'IBAN-DO-OCR';

const dia = (d: number) => criarDataCivil(2026, 3, d);

function movimento(
  valor: number,
  saldo: number,
  d: number,
  extra: Partial<MovimentoLido> = {},
): MovimentoLido {
  return {
    dataLancamento: dia(d),
    dataValor: dia(d),
    valor: cents(valor),
    lado: 'D',
    descritivo: 'COMPRA FICTICIA',
    saldoLido: cents(saldo),
    confianca: 1,
    estado: 'ok',
    dataPreenchida: false,
    ...extra,
  };
}

function extrato(
  movimentos: readonly MovimentoLido[],
  extra: Partial<ExtratoLidoDoPdf> = {},
): ExtratoLidoDoPdf {
  return {
    metadados: {},
    movimentos,
    avisos: [],
    qualidade: 1,
    textoComPerdas: false,
    ...extra,
  };
}

const posicao = (pagina: number, topo: number) => ({ pagina, topo, fundo: topo + 30 });

describe('juntarTextoEOcr: o mesmo n.º de movimentos', () => {
  const texto = extrato(
    [
      movimento(1000, 9000, 1, { posicao: posicao(1, 100) }),
      movimento(2000, 7000, 1, { posicao: posicao(1, 140) }),
      movimento(3000, 4000, 1, { posicao: posicao(1, 180) }),
    ],
    { textoComPerdas: true, qualidade: 0.9, avisos: ['do texto'] },
  );
  const ocr = extrato([
    // O montante bate: as datas vêm do OCR.
    movimento(1000, 9999, 2, { dataValor: dia(3), posicao: posicao(1, 150) }),
    // Só o saldo bate: as datas vêm do OCR, marcadas como preenchidas.
    movimento(2999, 7000, 4, { dataPreenchida: true, posicao: posicao(1, 210) }),
    // Nem o montante nem o saldo batem: ficam as datas do texto.
    movimento(3001, 4001, 9, { posicao: posicao(2, 60) }),
  ]);

  const junto = juntarTextoEOcr(texto, ocr);

  it('fica a leitura do texto, completada pelo OCR', () => {
    expect(junto?.modo).toBe('texto-e-ocr');
    expect(junto?.extrato.qualidade).toBe(0.9);
    expect(junto?.extrato.textoComPerdas).toBe(true);
    expect(junto?.extrato.avisos).toEqual(['do texto']);
  });

  it('os montantes e os saldos são os do texto', () => {
    expect(junto?.extrato.movimentos.map((m) => [m.valor, m.saldoLido])).toEqual([
      [1000, 9000],
      [2000, 7000],
      [3000, 4000],
    ]);
  });

  it('as datas são as do OCR nas linhas em que o montante ou o saldo coincidem', () => {
    expect(
      junto?.extrato.movimentos.map((m) => [
        m.dataLancamento.dia,
        m.dataValor.dia,
        m.dataPreenchida,
      ]),
    ).toEqual([
      [2, 3, false],
      [4, 4, true],
      [1, 1, false],
    ]);
  });

  it('a posição é a do OCR (as páginas vistas são as do OCR), só nas linhas em que o montante ou o saldo coincidem', () => {
    // Na 3.ª, nada coincide: a linha do OCR pode ser outra, e a linha fica sem posição.
    const [p1, p2] = ocr.movimentos.map((m) => m.posicao);
    expect(junto?.extrato.movimentos.map((m) => m.posicao)).toEqual([p1, p2, undefined]);
    expect(junto?.extrato.movimentos[2]).not.toHaveProperty('posicao');
  });

  it('sem posição no OCR, a linha fica sem posição', () => {
    const semPosicao = extrato([movimento(1000, 9000, 1)]);
    const comPosicao = extrato([movimento(1000, 9000, 1, { posicao: posicao(1, 100) })]);
    expect(juntarTextoEOcr(comPosicao, semPosicao)?.extrato.movimentos[0]).not.toHaveProperty(
      'posicao',
    );
  });

  it('não altera as leituras recebidas', () => {
    expect(texto.movimentos[0]?.dataLancamento.dia).toBe(1);
    expect(texto.movimentos[0]?.posicao).toEqual(posicao(1, 100));
    expect(ocr.movimentos[0]?.valor).toBe(1000);
  });

  it('dois saldos em falta não coincidem: com montantes diferentes, ficam as datas do texto', () => {
    const semSaldo = (m: MovimentoLido): MovimentoLido => {
      const copia: { -readonly [K in keyof MovimentoLido]: MovimentoLido[K] } = { ...m };
      delete copia.saldoLido;
      return copia;
    };
    const junto = juntarTextoEOcr(
      extrato([semSaldo(movimento(1000, 0, 1))]),
      extrato([semSaldo(movimento(2000, 0, 2))]),
    );
    expect(junto?.extrato.movimentos[0]?.dataLancamento.dia).toBe(1);
  });

  it('um saldo zero nos dois coincide: as datas vêm do OCR', () => {
    const junto = juntarTextoEOcr(
      extrato([movimento(1000, 0, 1)]),
      extrato([movimento(2000, 0, 2)]),
    );
    expect(junto?.extrato.movimentos[0]?.dataLancamento.dia).toBe(2);
  });

  it('com um só movimento e sem nada a bater, fica o texto como estava (mais as posições)', () => {
    const t = extrato([movimento(1000, 9000, 1)]);
    const o = extrato([movimento(5, 6, 7)]);
    expect(juntarTextoEOcr(t, o)).toEqual({ extrato: t, modo: 'texto-e-ocr' });
  });
});

describe('juntarTextoEOcr: os metadados', () => {
  const um = [movimento(1000, 9000, 1)];

  it('os metadados em falta no texto vêm do OCR; os do texto ficam', () => {
    const periodo = { inicio: dia(1), fim: dia(31) };
    const texto = extrato(um, { metadados: { banco: 'Banco do Texto' } });
    const ocr = extrato(um, {
      metadados: {
        iban: IBAN_DO_OCR,
        ibanValido: true,
        banco: 'Banco do OCR',
        bic: 'FICTPTPL',
        numeroExtrato: '3/2026',
        numeroConta: '123456',
      },
      periodo,
    });
    // O n.º de conta não vem do OCR (como a app).
    expect(juntarTextoEOcr(texto, ocr)?.extrato).toMatchObject({
      metadados: {
        iban: IBAN_DO_OCR,
        ibanValido: true,
        banco: 'Banco do Texto',
        bic: 'FICTPTPL',
        numeroExtrato: '3/2026',
      },
      periodo,
    });
    expect(juntarTextoEOcr(texto, ocr)?.extrato.metadados).not.toHaveProperty('numeroConta');
  });

  it('só o IBAN do OCR é válido: fica o do OCR', () => {
    const texto = extrato(um, { metadados: { iban: IBAN_DO_TEXTO, ibanValido: false } });
    const ocr = extrato(um, { metadados: { iban: IBAN_DO_OCR, ibanValido: true } });
    expect(juntarTextoEOcr(texto, ocr)?.extrato.metadados).toEqual({
      iban: IBAN_DO_OCR,
      ibanValido: true,
    });
  });

  it('os dois IBAN inválidos: fica o do texto', () => {
    const texto = extrato(um, { metadados: { iban: IBAN_DO_TEXTO, ibanValido: false } });
    const ocr = extrato(um, { metadados: { iban: IBAN_DO_OCR, ibanValido: false } });
    expect(juntarTextoEOcr(texto, ocr)?.extrato.metadados).toEqual({
      iban: IBAN_DO_TEXTO,
      ibanValido: false,
    });
  });

  it('o IBAN do texto válido fica, mesmo com outro válido no OCR', () => {
    const texto = extrato(um, { metadados: { iban: IBAN_DO_TEXTO, ibanValido: true } });
    const ocr = extrato(um, { metadados: { iban: IBAN_DO_OCR, ibanValido: true } });
    expect(juntarTextoEOcr(texto, ocr)?.extrato.metadados.iban).toBe(IBAN_DO_TEXTO);
  });

  it('o IBAN inválido do texto fica, se o OCR não tiver IBAN', () => {
    const texto = extrato(um, { metadados: { iban: IBAN_DO_TEXTO, ibanValido: false } });
    expect(juntarTextoEOcr(texto, extrato(um))?.extrato.metadados).toEqual({
      iban: IBAN_DO_TEXTO,
      ibanValido: false,
    });
  });

  it('o período do texto fica', () => {
    const doTexto = { inicio: dia(1), fim: dia(15) };
    const texto = extrato(um, { periodo: doTexto });
    const ocr = extrato(um, { periodo: { inicio: dia(2), fim: dia(31) } });
    expect(juntarTextoEOcr(texto, ocr)?.extrato.periodo).toEqual(doTexto);
  });
});

describe('juntarTextoEOcr: n.º de movimentos diferente', () => {
  const comSaldoFinal = (valor: number) => ({
    saldoFinal: { valor: cents(valor), origem: 'lido' as const },
  });
  const doTexto = [
    movimento(1000, 9000, 1, { posicao: posicao(1, 100) }),
    movimento(2000, 7000, 2, { posicao: posicao(1, 140) }),
  ];
  const doOcr = [movimento(1000, 9000, 1)];

  it('só o saldo final do texto bate: fica o texto, sem as posições', () => {
    const texto = extrato(doTexto, comSaldoFinal(7000));
    const ocr = extrato(doOcr, comSaldoFinal(7000));
    const junto = juntarTextoEOcr(texto, ocr);
    expect(junto?.modo).toBe('texto');
    expect(junto?.extrato.movimentos).toHaveLength(2);
    expect(junto?.extrato.movimentos.every((m) => !('posicao' in m))).toBe(true);
    expect(junto?.extrato.saldoFinal).toEqual(texto.saldoFinal);
  });

  it('os dois saldos finais batem: fica o OCR', () => {
    const texto = extrato(doTexto, comSaldoFinal(7000));
    const ocr = extrato(doOcr, comSaldoFinal(9000));
    expect(juntarTextoEOcr(texto, ocr)).toEqual({ extrato: ocr, modo: 'ocr' });
  });

  it('nenhum bate: fica o OCR', () => {
    const texto = extrato(doTexto, comSaldoFinal(1));
    const ocr = extrato(doOcr, comSaldoFinal(2));
    expect(juntarTextoEOcr(texto, ocr)?.modo).toBe('ocr');
  });

  it('sem saldo final no texto: fica o OCR', () => {
    expect(juntarTextoEOcr(extrato(doTexto), extrato(doOcr))?.modo).toBe('ocr');
  });

  it('o OCR sem movimentos (null) e o saldo final do texto a bater: fica o texto', () => {
    const texto = extrato(doTexto, comSaldoFinal(7000));
    expect(juntarTextoEOcr(texto, null)?.modo).toBe('texto');
  });

  it('o OCR sem movimentos (null) e o texto sem bater: não há leitura (null)', () => {
    expect(juntarTextoEOcr(extrato(doTexto, comSaldoFinal(1)), null)).toBeNull();
  });
});
