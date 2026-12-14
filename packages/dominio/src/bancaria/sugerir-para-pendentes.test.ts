import { cents, ESPACO_INSEPARAVEL as NBSP } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { criarDataCivil, somarDias, type DataCivil } from '../comum/index.ts';
import type { DaEmpresaEConta } from './emparelhar-um-para-um.ts';
import type { NotaDoPendente, Pendentes } from './pendentes.ts';
import {
  digitosTrocados,
  LIMITES_DAS_SUGESTOES,
  sugerirParaPendentes,
  type LinhaParaSugerir,
  type MovimentoParaSugerir,
} from './sugerir-para-pendentes.ts';

// Movimentos e linhas inventados aqui, com valores pequenos e descrições fictícias.

const dia = (mes: number, d: number, ano = 2031): DataCivil => criarDataCivil(ano, mes, d);
/** R15: uma empresa e uma conta fictícias. */
const ORIGEM: DaEmpresaEConta = { empresa: 'empresa-ficticia-1', conta: 'conta-ficticia-1' };
const mov = (data: DataCivil, valor: number): MovimentoParaSugerir => ({
  data,
  valor: cents(valor),
  ...ORIGEM,
});
const lin = (data: DataCivil, valor: number, descricao = 'Linha ficticia'): LinhaParaSugerir => ({
  data,
  valor: cents(valor),
  descricao,
  ...ORIGEM,
});

/** Os pendentes sem nota da empresa e conta de `ORIGEM`: os que ficaram sem par. */
const pendentes = (
  movimentos: readonly MovimentoParaSugerir[],
  linhas: readonly LinhaParaSugerir[],
): Pendentes<MovimentoParaSugerir, LinhaParaSugerir> & DaEmpresaEConta => ({
  ...ORIGEM,
  banco: movimentos.map((movimento) => ({ movimento })),
  contabilidade: linhas.map((linha) => ({ linha })),
  anteriores: [],
});

const NOTA: NotaDoPendente = {
  tipo: 'movimentado-no-banco',
  data: dia(3, 5),
  texto: 'movimentado no banco em 05/03/2031',
};

describe('sugerirParaPendentes: sinal trocado (R6 ⚠️)', () => {
  it('R6: um movimento e uma linha com valores simétricos no mesmo dia dão a sugestão de sinal', () => {
    const movimento = mov(dia(2, 10), 4530);
    const linha = lin(dia(2, 10), -4530);
    expect(sugerirParaPendentes(pendentes([movimento], [linha]), [])).toStrictEqual([
      {
        tipo: 'sinal',
        movimento,
        linha,
        texto: `Mesmo valor (45,30${NBSP}€) mas em sentido contrário — o lançamento pode estar a débito/crédito trocado.`,
      },
    ]);
  });

  it('R6: a 10 dias ainda se sugere; a 11 já não (para os dois lados)', () => {
    const movimento = mov(dia(2, 15), -2000);
    const a = (dias: number) => lin(somarDias(movimento.data, dias), 2000);
    for (const dias of [10, -10]) {
      expect(sugerirParaPendentes(pendentes([movimento], [a(dias)]), [])).toHaveLength(1);
    }
    for (const dias of [11, -11]) {
      expect(sugerirParaPendentes(pendentes([movimento], [a(dias)]), [])).toStrictEqual([]);
    }
  });
});

describe('sugerirParaPendentes: valores quase iguais (R6 ⚠️)', () => {
  it('R6: dígitos trocados, no mesmo sentido, dão a sugestão de valor, com a diferença', () => {
    const movimento = mov(dia(2, 10), -4530);
    const linha = lin(dia(2, 12), -4350);
    expect(sugerirParaPendentes(pendentes([movimento], [linha]), [])).toStrictEqual([
      {
        tipo: 'valor',
        movimento,
        linha,
        diferenca: 180,
        digitosTrocados: true,
        texto: `Valores próximos: banco 45,30${NBSP}€ × contabilidade 43,50${NBSP}€ (diferença 1,80${NBSP}€) — parecem dígitos trocados.`,
      },
    ]);
  });

  it('R6: uma diferença de 1,00 € sugere-se; de 1,01 € já não (abaixo de 201,00 €, onde 0,5 % não chega a 1 €)', () => {
    const movimento = mov(dia(2, 10), 10_000);
    const com = (valor: number) =>
      sugerirParaPendentes(pendentes([movimento], [lin(dia(2, 10), valor)]), []);
    expect(com(10_100)).toStrictEqual([
      {
        tipo: 'valor',
        movimento,
        linha: lin(dia(2, 10), 10_100),
        diferenca: 100,
        digitosTrocados: false,
        texto: `Valores próximos: banco 100,00${NBSP}€ × contabilidade 101,00${NBSP}€ (diferença 1,00${NBSP}€).`,
      },
    ]);
    expect(com(9_900)).toHaveLength(1);
    expect(com(10_101)).toStrictEqual([]);
    expect(com(9_899)).toStrictEqual([]);
  });

  it('R6: 0,5 % exato do valor do banco ainda se sugere; um cêntimo acima já não', () => {
    // 0,5 % de 1000,00 € = 5,00 €.
    const movimento = mov(dia(2, 10), -100_000);
    const com = (valor: number) =>
      sugerirParaPendentes(pendentes([movimento], [lin(dia(2, 10), valor)]), []);
    expect(com(-100_500)).toHaveLength(1);
    expect(com(-99_500)).toHaveLength(1);
    expect(com(-100_501)).toStrictEqual([]);
  });

  it('R6: 0,5 % arredonda o meio cêntimo para cima (como a app), com decimal.js', () => {
    // 0,5 % de 201,01 € = 1,00505 € → 1,01 €.
    const movimento = mov(dia(2, 10), 20_101);
    const com = (valor: number) =>
      sugerirParaPendentes(pendentes([movimento], [lin(dia(2, 10), valor)]), []);
    expect(com(20_202)).toHaveLength(1);
    expect(com(20_203)).toStrictEqual([]);
  });

  it('R6: a 10 dias ainda se sugere; a 11 já não', () => {
    const movimento = mov(dia(2, 15), 5000);
    const a = (dias: number) => lin(somarDias(movimento.data, dias), 5050);
    expect(sugerirParaPendentes(pendentes([movimento], [a(10)]), [])).toHaveLength(1);
    expect(sugerirParaPendentes(pendentes([movimento], [a(-11)]), [])).toStrictEqual([]);
  });

  it('R6: no sentido contrário, ou com o mesmo valor, não há sugestão de valor', () => {
    const movimento = mov(dia(2, 10), 5000);
    expect(
      sugerirParaPendentes(pendentes([movimento], [lin(dia(2, 10), -5050)]), []),
    ).toStrictEqual([]);
    // O mesmo valor e sentido a ±10 dias era um par: aqui não se sugere nada (diferença 0).
    expect(sugerirParaPendentes(pendentes([movimento], [lin(dia(2, 10), 5000)]), [])).toStrictEqual(
      [],
    );
  });

  it('R6: dígitos trocados longe da tolerância sugerem-se na mesma', () => {
    const movimento = mov(dia(2, 10), 1_234_567);
    const linha = lin(dia(2, 10), 1_234_657);
    const [sugestao] = sugerirParaPendentes(pendentes([movimento], [linha]), []);
    expect(sugestao).toMatchObject({ tipo: 'valor', diferenca: 90, digitosTrocados: true });
    expect(
      sugerirParaPendentes(pendentes([movimento], [lin(dia(2, 10), 2_134_567)]), []),
    ).toMatchObject([{ tipo: 'valor', digitosTrocados: true }]);
  });
});

describe('sugerirParaPendentes: uma sugestão por elemento (R6 ⚠️, como a app)', () => {
  it('R6: cada linha só entra numa sugestão de sinal ou de valor', () => {
    const a = mov(dia(2, 10), 3000);
    const b = mov(dia(2, 11), 3000);
    const linha = lin(dia(2, 10), -3000);
    expect(sugerirParaPendentes(pendentes([a, b], [linha]), [])).toStrictEqual([
      expect.objectContaining({ tipo: 'sinal', movimento: a, linha }),
    ]);
  });

  it('R6: cada movimento fica com a primeira linha que encontra, pela ordem dos pendentes', () => {
    const movimento = mov(dia(2, 10), 3000);
    const perto = lin(dia(2, 10), 3050);
    const sinal = lin(dia(2, 10), -3000);
    const outro = mov(dia(2, 12), 3000);
    expect(
      sugerirParaPendentes(pendentes([movimento, outro], [perto, sinal]), []).map((s) => [
        s.tipo,
        'movimento' in s ? s.movimento : undefined,
        s.linha,
      ]),
    ).toStrictEqual([
      ['valor', movimento, perto],
      ['sinal', outro, sinal],
    ]);
  });

  it('R6: os pendentes com nota (já emparelhados depois da data de referência) não entram', () => {
    const movimento = mov(dia(2, 10), 3000);
    const linha = lin(dia(2, 10), -3000);
    expect(
      sugerirParaPendentes(
        { ...ORIGEM, banco: [{ movimento, nota: NOTA }], contabilidade: [{ linha }] },
        [],
      ),
    ).toStrictEqual([]);
    expect(
      sugerirParaPendentes(
        { ...ORIGEM, banco: [{ movimento }], contabilidade: [{ linha, nota: NOTA }] },
        [],
      ),
    ).toStrictEqual([]);
  });

  it('R6: o mesmo movimento repetido nos pendentes só recebe uma sugestão de sinal ou de valor', () => {
    const movimento = mov(dia(2, 10), 3000);
    const a = lin(dia(2, 10), -3000);
    const b = lin(dia(2, 10), -3000);
    expect(sugerirParaPendentes(pendentes([movimento, movimento], [a, b]), [])).toStrictEqual([
      expect.objectContaining({ tipo: 'sinal', movimento, linha: a }),
    ]);
  });

  it('R6: a mesma linha repetida nos pendentes só é um provável duplicado uma vez', () => {
    const gemea = lin(dia(2, 8), -7500, 'Seguro frota');
    const linha = lin(dia(2, 10), -7500, 'Seguro frota');
    expect(sugerirParaPendentes(pendentes([], [linha, linha]), [gemea])).toStrictEqual([
      expect.objectContaining({ tipo: 'duplicado', linha, gemea }),
    ]);
  });

  it('R6: dois movimentos diferentes com a mesma data e o mesmo valor recebem uma sugestão cada um', () => {
    const a = mov(dia(2, 10), 3000);
    const b = mov(dia(2, 10), 3000);
    const x = lin(dia(2, 10), -3000);
    const y = lin(dia(2, 10), -3000);
    expect(
      sugerirParaPendentes(pendentes([a, b], [x, y]), []).map((s) => [
        'movimento' in s ? s.movimento : undefined,
        s.linha,
      ]),
    ).toStrictEqual([
      [a, x],
      [b, y],
    ]);
  });
});

describe('sugerirParaPendentes: duplicados (R6 ⚠️)', () => {
  const gemea = lin(dia(2, 8), -7500, 'Seguro frota 2031');

  it('R6: uma linha sem par com uma gémea já emparelhada (o mesmo valor, perto, com afinidade) é um provável duplicado', () => {
    const linha = lin(dia(2, 10), -7500, 'Seguro frota fevereiro');
    expect(sugerirParaPendentes(pendentes([], [linha]), [gemea])).toStrictEqual([
      {
        tipo: 'duplicado',
        linha,
        gemea,
        texto: `Pode estar lançado em duplicado: existe outro lançamento de 75,00${NBSP}€ em 08/02/2031 já conferido com o banco.`,
      },
    ]);
  });

  it('R6: a 5 dias ainda é gémea; a 6 já não', () => {
    const a = (dias: number) => lin(somarDias(gemea.data, dias), -7500, 'Seguro frota');
    expect(sugerirParaPendentes(pendentes([], [a(5)]), [gemea])).toHaveLength(1);
    expect(sugerirParaPendentes(pendentes([], [a(-5)]), [gemea])).toHaveLength(1);
    expect(sugerirParaPendentes(pendentes([], [a(6)]), [gemea])).toStrictEqual([]);
    expect(sugerirParaPendentes(pendentes([], [a(-6)]), [gemea])).toStrictEqual([]);
  });

  it('R6: sem nenhum termo em comum, ou com outro valor, não é gémea', () => {
    expect(
      sugerirParaPendentes(pendentes([], [lin(dia(2, 10), -7500, 'Renda escritorio')]), [gemea]),
    ).toStrictEqual([]);
    expect(
      sugerirParaPendentes(pendentes([], [lin(dia(2, 10), 7500, 'Seguro frota')]), [gemea]),
    ).toStrictEqual([]);
    // Descrições vazias ou só com espaços não têm termos: a afinidade é 0.
    for (const vazia of ['', '   ']) {
      const sem = lin(dia(2, 10), -7500, vazia);
      expect(
        sugerirParaPendentes(pendentes([], [sem]), [{ ...gemea, descricao: vazia }]),
      ).toStrictEqual([]);
    }
  });

  it('R6: a gémea é a primeira pela ordem de `emparelhados`, e nunca a própria linha', () => {
    const linha = lin(dia(2, 10), -7500, 'Seguro frota');
    const outra = lin(dia(2, 9), -7500, 'Seguro frota');
    expect(sugerirParaPendentes(pendentes([], [linha]), [linha])).toStrictEqual([]);
    expect(sugerirParaPendentes(pendentes([], [linha]), [linha, outra, gemea])).toStrictEqual([
      expect.objectContaining({ tipo: 'duplicado', linha, gemea: outra }),
    ]);
  });

  it('R6: uma linha numa sugestão de sinal ou valor também pode ser um provável duplicado (como a app)', () => {
    const linha = lin(dia(2, 10), -7500, 'Seguro frota');
    const movimento = mov(dia(2, 10), 7500);
    expect(
      sugerirParaPendentes(pendentes([movimento], [linha]), [gemea]).map((s) => s.tipo),
    ).toStrictEqual(['sinal', 'duplicado']);
  });
});

describe('sugerirParaPendentes: casos-limite', () => {
  it('sem pendentes, não há sugestões', () => {
    expect(sugerirParaPendentes(pendentes([], []), [])).toStrictEqual([]);
  });

  it('um valor que não é um inteiro seguro de cêntimos dá erro', () => {
    for (const valor of [Number.NaN, Number.POSITIVE_INFINITY, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
      const estranho = { ...mov(dia(2, 10), 0), valor: valor as MovimentoParaSugerir['valor'] };
      expect(() => sugerirParaPendentes(pendentes([estranho], []), [])).toThrow(RangeError);
      expect(() =>
        sugerirParaPendentes(pendentes([], [{ ...estranho, descricao: 'x' }]), []),
      ).toThrow(RangeError);
      expect(() =>
        sugerirParaPendentes(pendentes([], []), [{ ...estranho, descricao: 'x' }]),
      ).toThrow(RangeError);
    }
  });

  it('R6: as janelas atravessam o fim do mês, do ano e o 29 de fevereiro', () => {
    const fimDoAno = mov(dia(12, 31, 2031), 1000);
    expect(
      sugerirParaPendentes(pendentes([fimDoAno], [lin(dia(1, 10, 2032), -1000)]), []),
    ).toHaveLength(1);
    expect(
      sugerirParaPendentes(pendentes([fimDoAno], [lin(dia(1, 11, 2032), -1000)]), []),
    ).toStrictEqual([]);
    const bissexto = lin(dia(2, 29, 2032), -1000, 'Seguro frota');
    const linha = lin(dia(3, 5, 2032), -1000, 'Seguro frota');
    expect(sugerirParaPendentes(pendentes([], [linha]), [bissexto])).toHaveLength(1);
  });

  it('os limites são constantes com nome (⚠️ provisórios, os da app)', () => {
    expect(LIMITES_DAS_SUGESTOES).toStrictEqual({
      diasSinalOuValor: 10,
      diasDuplicado: 5,
      diferencaMinima: 100,
      percentagemDoBanco: '0,5',
      afinidadeMinima: 1,
    });
    expect(Object.isFrozen(LIMITES_DAS_SUGESTOES)).toBe(true);
  });
});

describe('sugerirParaPendentes: a mesma empresa e a mesma conta (R15)', () => {
  const movimento = mov(dia(2, 10), 3000);
  const linha = lin(dia(2, 10), -3000, 'Seguro frota');

  it('R15: um movimento, uma linha ou uma gémea de outra empresa ou conta são recusados', () => {
    for (const fora of [{ empresa: 'empresa-ficticia-2' }, { conta: 'conta-ficticia-2' }]) {
      expect(() =>
        sugerirParaPendentes(pendentes([{ ...movimento, ...fora }], [linha]), []),
      ).toThrow(/^R15: o movimento 1 é de outra (empresa|conta)/);
      expect(() =>
        sugerirParaPendentes(pendentes([movimento], [{ ...linha, ...fora }]), []),
      ).toThrow(/^R15: a linha 1 é de outra (empresa|conta)/);
      // Uma linha já emparelhada de outra conta não pode ser a gémea de um duplicado.
      expect(() =>
        sugerirParaPendentes(pendentes([], [linha]), [linha, { ...linha, ...fora }]),
      ).toThrow(/^R15: a linha emparelhada 2 é de outra (empresa|conta)/);
    }
  });

  it('R15: um pendente com nota de outra conta também é recusado', () => {
    const deFora = { movimento: { ...movimento, conta: 'conta-ficticia-2' }, nota: NOTA };
    expect(() =>
      sugerirParaPendentes({ ...ORIGEM, banco: [{ movimento }, deFora], contabilidade: [] }, []),
    ).toThrow(/^R15: o movimento 2 é de outra conta/);
  });

  it.each(['', '   '])('R15: recusa uma empresa ou uma conta vazia («%s»)', (vazia) => {
    expect(() => sugerirParaPendentes({ ...pendentes([], []), empresa: vazia }, [])).toThrow(
      'R15: a empresa das listas a emparelhar não pode vir vazia.',
    );
  });
});

describe('digitosTrocados', () => {
  it('dois algarismos seguidos trocados (45,30 ↔ 43,50)', () => {
    expect(digitosTrocados(cents(4530), cents(4350))).toBe(true);
    expect(digitosTrocados(cents(4530), cents(4530))).toBe(false);
    // Trocados, mas não seguidos.
    expect(digitosTrocados(cents(4530), cents(3540))).toBe(false);
    // Comprimentos diferentes.
    expect(digitosTrocados(cents(4530), cents(453))).toBe(false);
    // Duas posições seguidas diferentes, mas não trocadas.
    expect(digitosTrocados(cents(4530), cents(4620))).toBe(false);
  });

  const algarismos = (valor: number): string[] => [...valor.toString()];

  it('propriedade: trocar duas posições seguidas diferentes de um valor dá sempre verdadeiro', () => {
    fc.assert(
      fc.property(fc.integer({ min: 10, max: Number.MAX_SAFE_INTEGER }), fc.nat(), (valor, p) => {
        const texto = algarismos(valor);
        const i = p % (texto.length - 1);
        fc.pre(texto[i] !== texto[i + 1]);
        [texto[i], texto[i + 1]] = [texto[i + 1] as string, texto[i] as string];
        // Um zero à esquerda encurtava o valor: já não é o mesmo comprimento.
        fc.pre(texto[0] !== '0');
        const trocado = Number(texto.join(''));
        fc.pre(Number.isSafeInteger(trocado));
        expect(digitosTrocados(cents(valor), cents(trocado))).toBe(true);
        expect(digitosTrocados(cents(trocado), cents(valor))).toBe(true);
      }),
    );
  });

  it('propriedade: mudar um só algarismo dá falso', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }),
        fc.nat(),
        fc.integer({ min: 1, max: 9 }),
        (valor, p, soma) => {
          const texto = algarismos(valor);
          const i = p % texto.length;
          texto[i] = String((Number(texto[i]) + soma) % 10);
          const mudado = Number(texto.join(''));
          fc.pre(Number.isSafeInteger(mudado));
          expect(digitosTrocados(cents(valor), cents(mudado))).toBe(false);
        },
      ),
    );
  });
});
