import { cents } from '@bate-certo/dinheiro';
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
  type Lado,
  type TipoDeConta,
} from './index.ts';

// Classificação das contas do SNC (o plano de contas português), como na app Gabinete 1.10.30
// (#68). Tudo provisório ⚠️ até o gabinete validar. Os números de conta são inventados.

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

  it('os prefixos picáveis são 21, 22, 23, 25, 26 e 27: só contas de terceiros', () => {
    expect(PREFIXOS_PICAVEIS.map(tipoDeConta)).toEqual([
      'cliente',
      'fornecedor',
      'pessoal',
      'financiamento',
      'socios',
      'outros',
    ]);
  });
});

describe('ladoNormal', () => {
  it.each<[TipoDeConta, number, number, Lado]>([
    // Fixo nos clientes e nos fornecedores, sejam quais forem os totais.
    ['cliente', 100, 900, 'D'],
    ['cliente', 0, 0, 'D'],
    ['fornecedor', 900, 100, 'C'],
    ['fornecedor', 0, 0, 'C'],
    // Nos outros, o lado com mais valor.
    ['outros', 1, 0, 'D'],
    ['outros', 0, 1, 'C'],
    ['estado', 123456, 123457, 'C'], // um cêntimo chega
    ['pessoal', 123457, 123456, 'D'],
    ['outro', -5, -10, 'D'],
    // ⚠️ Como a app: no empate, o débito.
    ['outros', 0, 0, 'D'],
    ['gastos', 50000, 50000, 'D'],
  ])('%s com D %i e C %i → %s', (tipo, debito, credito, lado) => {
    expect(ladoNormal(tipo, { debito: cents(debito), credito: cents(credito) })).toBe(lado);
  });
});

describe('tabelas', () => {
  it('estão congeladas', () => {
    expect(Object.isFrozen(TIPOS_DE_CONTA_POR_PREFIXO)).toBe(true);
    expect(Object.isFrozen(ETIQUETAS_TIPO_DE_CONTA)).toBe(true);
    expect(Object.isFrozen(PREFIXOS_PICAVEIS)).toBe(true);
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
});
