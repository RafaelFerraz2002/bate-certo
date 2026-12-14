import { cents } from '@bate-certo/dinheiro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

// Pelo index.ts da área: confirma também que a classificação está exportada.
import {
  ePicavel,
  ETIQUETAS_TIPO_DE_CONTA,
  ladoNormalDaConta,
  PREFIXOS_PICAVEIS,
  TIPOS_DE_CONTA_POR_PREFIXO,
  tipoDeConta,
  type Lado,
  type TipoDeConta,
} from './index.ts';

// Classificação das contas do SNC (o plano de contas português), como na app Gabinete 1.10.30
// (#68; R18 a R20 no modelo de domínio). Tudo provisório ⚠️ até o gabinete validar. Os números de
// conta são inventados.

/** Números de conta inventados, só com algarismos. */
const algarismos = (minLength: number, maxLength: number) =>
  fc.string({ unit: fc.constantFrom(...'0123456789'), minLength, maxLength });

describe('tipoDeConta (R18)', () => {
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

describe('ePicavel (R19)', () => {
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

describe('ladoNormalDaConta (R20)', () => {
  it.each<[string, number, number, Lado]>([
    // Fixo nos fornecedores, mesmo no empate (os totais do outro lado estão na tabela de baixo).
    ['2211', 0, 0, 'C'],
    // Nos outros, o lado com mais valor.
    ['2781', 1, 0, 'D'],
    ['2781', 0, 1, 'C'],
    ['2431', 123456, 123457, 'C'], // um cêntimo chega
    ['2311', 123457, 123456, 'D'],
    ['9111', -5, -10, 'D'],
    // ⚠️ Como a app: no empate, o débito.
    ['2781', 0, 0, 'D'],
    ['6221', 50000, 50000, 'D'],
  ])('%s com D %i e C %i → %s', (conta, debito, credito, lado) => {
    expect(ladoNormalDaConta(conta, { debito: cents(debito), credito: cents(credito) })).toBe(lado);
  });

  // ⚠️ Exceções pelos três primeiros algarismos (#113), a validar com o gabinete. Desvio à app,
  // que punha toda a 21 a débito e toda a 22 a crédito. Os totais vão sempre para o lado
  // contrário, para se ver que não contam.
  it.each<[string, Lado, string]>([
    ['2111', 'D', 'clientes: o cliente deve à empresa'],
    ['2181', 'C', 'adiantamentos de clientes: a empresa deve ao cliente'],
    ['2191', 'C', 'imparidade de clientes: abate ao que os clientes devem'],
    ['2211', 'C', 'fornecedores: a empresa deve ao fornecedor'],
    ['2281', 'D', 'adiantamentos a fornecedores: o fornecedor deve à empresa'],
    ['2221', 'C', 'o resto da 22 continua a crédito'],
    ['2291', 'C', 'imparidade dos adiantamentos a fornecedores: abate à 228'],
    ['218', 'C', 'bastam os três algarismos'],
    ['21', 'D', 'com dois algarismos, o lado da 21'],
  ])('%s → %s (%s)', (conta, lado) => {
    const totaisDoOutroLado =
      lado === 'D'
        ? { debito: cents(0), credito: cents(900) }
        : { debito: cents(900), credito: cents(0) };
    expect(ladoNormalDaConta(conta, totaisDoOutroLado)).toBe(lado);
  });

  it('nas 21 e 22, o lado não depende dos totais', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('21', '22'),
        algarismos(0, 6),
        fc.integer(),
        fc.integer(),
        (prefixo, resto, debito, credito) => {
          const conta = prefixo + resto;
          expect(ladoNormalDaConta(conta, { debito: cents(debito), credito: cents(credito) })).toBe(
            ladoNormalDaConta(conta, { debito: cents(0), credito: cents(0) }),
          );
        },
      ),
    );
  });
});

describe('tabelas (R18 a R20)', () => {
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
