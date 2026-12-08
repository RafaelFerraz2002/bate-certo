import { cents, type Cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

// Pelo index.ts da área: confirma também que a classificação está exportada.
import {
  ePicavel,
  ETIQUETAS_TIPO_DE_CONTA,
  ladoNormal,
  PREFIXOS_PICAVEIS,
  TIPOS_DE_CONTA_POR_PREFIXO,
  tipoDeConta,
  type TipoDeConta,
} from './index.ts';

// Classificação das contas do SNC (o plano de contas português), como na app Gabinete 1.10.30
// (#68). Tudo provisório ⚠️ até o gabinete validar. Os números de conta são inventados.

const totais = (debito: number, credito: number) => ({
  debito: cents(debito),
  credito: cents(credito),
});

/** Números de conta inventados, só com algarismos. */
const algarismos = (minLength: number, maxLength: number) =>
  fc.string({ unit: fc.constantFrom(...'0123456789'), minLength, maxLength });

describe('tipoDeConta', () => {
  it.each<[string, TipoDeConta]>([
    // Pelos dois primeiros algarismos (as contas da classe 2).
    ['2111', 'cliente'],
    ['2211', 'fornecedor'],
    ['2311', 'pessoal'],
    ['2431', 'estado'],
    ['2511', 'financiamento'],
    ['2651', 'socios'],
    ['2781', 'outros'],
    ['2811', 'diferimentos'],
    ['2921', 'provisoes'],
    // Senão, pela classe (o primeiro algarismo).
    ['1211', 'meios'],
    ['3211', 'inventarios'],
    ['4311', 'investimentos'],
    ['5110', 'capital'],
    ['6221', 'gastos'],
    ['7111', 'rendimentos'],
    ['8111', 'resultados'],
  ])('%s → %s', (conta, tipo) => {
    expect(tipoDeConta(conta)).toBe(tipo);
  });

  it.each([
    ['2011', 'a classe 2 sem uma das subcontas da tabela'],
    ['9111', 'a classe 9 não está na tabela'],
    ['0111', 'a classe 0 não existe'],
    ['', 'sem número'],
    ['A21', 'começa por uma letra'],
    [' 2111', 'com um espaço à frente (como a app, não se limpa)'],
  ])('«%s» → outro, sem tipo (%s)', (conta) => {
    expect(tipoDeConta(conta)).toBe('outro');
  });

  it('⚠️ como a app: basta o prefixo, mesmo numa conta curta', () => {
    expect(tipoDeConta('21')).toBe('cliente');
    expect(tipoDeConta('6')).toBe('gastos');
    expect(tipoDeConta('2')).toBe('outro');
  });

  it('o tipo só depende dos dois primeiros algarismos', () => {
    fc.assert(
      fc.property(algarismos(2, 2), algarismos(0, 6), (prefixo, resto) => {
        expect(tipoDeConta(prefixo + resto)).toBe(tipoDeConta(prefixo));
      }),
    );
  });
});

describe('ePicavel', () => {
  it.each(['2111', '2211', '2311', '2511', '2611', '2781', '21', '271234'])(
    '%s confere-se documento a documento',
    (conta) => {
      expect(ePicavel(conta)).toBe(true);
    },
  );

  it.each(['1211', '2431', '2811', '2921', '6221', '2', '', '0211', ' 2111'])(
    '«%s» não se confere documento a documento',
    (conta) => {
      expect(ePicavel(conta)).toBe(false);
    },
  );

  it('os prefixos picáveis são 21, 22, 23, 25, 26 e 27', () => {
    expect(PREFIXOS_PICAVEIS).toEqual(['21', '22', '23', '25', '26', '27']);
  });

  it('é picável quando, e só quando, começa por um dos prefixos', () => {
    fc.assert(
      fc.property(algarismos(2, 2), algarismos(0, 6), (prefixo, resto) => {
        expect(ePicavel(prefixo + resto)).toBe(PREFIXOS_PICAVEIS.includes(prefixo));
      }),
    );
  });

  it('uma conta picável é de terceiros: nunca do Estado nem de outra classe', () => {
    const picavel = fc
      .tuple(fc.constantFrom(...PREFIXOS_PICAVEIS), algarismos(0, 6))
      .map(([prefixo, resto]) => prefixo + resto);
    fc.assert(
      fc.property(picavel, (conta) => {
        expect(ePicavel(conta)).toBe(true);
        expect(['cliente', 'fornecedor', 'pessoal', 'financiamento', 'socios', 'outros']).toContain(
          tipoDeConta(conta),
        );
      }),
    );
  });
});

describe('ladoNormal', () => {
  it('nos clientes é o débito, sejam quais forem os totais', () => {
    expect(ladoNormal('cliente', totais(100, 900))).toBe('D');
    expect(ladoNormal('cliente', totais(0, 0))).toBe('D');
  });

  it('nos fornecedores é o crédito, sejam quais forem os totais', () => {
    expect(ladoNormal('fornecedor', totais(900, 100))).toBe('C');
    expect(ladoNormal('fornecedor', totais(0, 0))).toBe('C');
  });

  it.each<[TipoDeConta, number, number, 'D' | 'C']>([
    ['outros', 1, 0, 'D'],
    ['outros', 0, 1, 'C'],
    ['estado', 123456, 123457, 'C'], // um cêntimo chega
    ['pessoal', 123457, 123456, 'D'],
    ['outro', -5, -10, 'D'],
  ])('nos outros (%s) é o lado com mais valor: D %i, C %i → %s', (tipo, d, c, lado) => {
    expect(ladoNormal(tipo, totais(d, c))).toBe(lado);
  });

  it.each<[TipoDeConta, number]>([
    ['outros', 0],
    ['gastos', 50000],
  ])('⚠️ como a app: no empate (%s, %i cêntimos de cada lado) é o débito', (tipo, valor) => {
    expect(ladoNormal(tipo, totais(valor, valor))).toBe('D');
  });

  it('nos outros, é crédito só quando o crédito é maior', () => {
    const valor = fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }).map((n): Cents => cents(n));
    const outroTipo = fc.constantFrom<TipoDeConta>(
      ...Object.values(TIPOS_DE_CONTA_POR_PREFIXO).filter(
        (tipo) => tipo !== 'cliente' && tipo !== 'fornecedor',
      ),
      'outro',
    );
    fc.assert(
      fc.property(outroTipo, valor, valor, (tipo, debito, credito) => {
        expect(ladoNormal(tipo, { debito, credito })).toBe(credito > debito ? 'C' : 'D');
      }),
    );
  });
});

describe('tabelas', () => {
  it('estão congeladas', () => {
    expect(Object.isFrozen(TIPOS_DE_CONTA_POR_PREFIXO)).toBe(true);
    expect(Object.isFrozen(ETIQUETAS_TIPO_DE_CONTA)).toBe(true);
    expect(Object.isFrozen(PREFIXOS_PICAVEIS)).toBe(true);
  });

  it('a tabela dos tipos tem as 16 linhas da app', () => {
    expect(TIPOS_DE_CONTA_POR_PREFIXO).toEqual({
      '21': 'cliente',
      '22': 'fornecedor',
      '23': 'pessoal',
      '24': 'estado',
      '25': 'financiamento',
      '26': 'socios',
      '27': 'outros',
      '28': 'diferimentos',
      '29': 'provisoes',
      '1': 'meios',
      '3': 'inventarios',
      '4': 'investimentos',
      '5': 'capital',
      '6': 'gastos',
      '7': 'rendimentos',
      '8': 'resultados',
    });
  });

  it.each<[TipoDeConta, string]>([
    ['cliente', 'Cliente'],
    ['fornecedor', 'Fornecedor'],
    ['pessoal', 'Pessoal'],
    ['estado', 'Estado'],
    ['financiamento', 'Financiamento'],
    ['socios', 'Sócios'],
    ['outros', 'Outros dev./cred.'],
    ['diferimentos', 'Diferimentos'],
    ['provisoes', 'Provisões'],
    ['meios', 'Meios financeiros'],
    ['inventarios', 'Inventários'],
    ['investimentos', 'Investimentos'],
    ['capital', 'Capital'],
    ['gastos', 'Gastos'],
    ['rendimentos', 'Rendimentos'],
    ['resultados', 'Resultados'],
    ['outro', 'Outra'],
  ])('a etiqueta de %s é «%s»', (tipo, etiqueta) => {
    expect(ETIQUETAS_TIPO_DE_CONTA[tipo]).toBe(etiqueta);
  });

  it('cada tipo tem uma etiqueta, e só esses', () => {
    expect(Object.keys(ETIQUETAS_TIPO_DE_CONTA).sort()).toEqual(
      [...new Set([...Object.values(TIPOS_DE_CONTA_POR_PREFIXO), 'outro'])].sort(),
    );
  });
});
