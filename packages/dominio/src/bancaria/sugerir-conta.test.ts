import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { cents } from '@bate-certo/dinheiro';
import { describe, expect, it } from 'vitest';

import {
  PALAVRAS_DOS_BANCOS,
  PONTOS_DA_SUGESTAO,
  sugerirConta,
  type ContaParaSugerir,
  type SaldosNaReferencia,
} from './sugerir-conta.ts';

// O IBAN vem do gerador de dados fictícios (#63): o dígito de controlo é sempre inválido. Os nomes
// das contas são inventados.

const contaDoGerador = criarGerador(SEMENTE_DOS_TESTES).gabinetes()[0]?.empresas[0]?.contas[0];
if (contaDoGerador === undefined) throw new Error('O gerador não deu nenhuma conta.');
const { iban } = contaDoGerador;
/** Sete algarismos do número da conta, que estão no IBAN. */
const doIban = iban.slice(-7);

const EMPRESA = 'empresa-a';
const extrato = { empresa: EMPRESA, iban, banco: 'Banco BPI' };

const conta = (id: string, nome: string, empresa = EMPRESA): ContaParaSugerir => ({
  empresa,
  id,
  nome,
});

const semSaldos: SaldosNaReferencia = { banco: undefined, contas: new Map() };

const pontosDe = (sugestao: ReturnType<typeof sugerirConta>) =>
  Object.fromEntries(sugestao.pontuacoes.map((p) => [p.conta, p.pontos]));

describe('sugerirConta', () => {
  describe('pontuação', () => {
    it(`cada grupo de 4 algarismos ou mais do nome que está no IBAN dá ${PONTOS_DA_SUGESTAO.numeroDeConta} + o comprimento`, () => {
      const sugestao = sugerirConta(
        extrato,
        [
          conta('1201', `DO ${doIban}`),
          conta('1202', `DO ${doIban} E ${doIban.slice(0, 4)}`),
          conta('1203', 'DO 999'),
          conta('1204', 'DO 0000000000'),
        ],
        semSaldos,
      );

      expect(pontosDe(sugestao)).toEqual({ '1201': 17, '1202': 31, '1203': 0, '1204': 0 });
      expect(sugestao.pontuacoes[0]?.razoes).toEqual([
        { tipo: 'numeroDeConta', algarismos: doIban },
        { tipo: 'numeroDeConta', algarismos: doIban.slice(0, 4) },
      ]);
    });

    it(`o nome com uma palavra do banco (sem acentos nem maiúsculas) dá ${PONTOS_DA_SUGESTAO.banco}, só com a palavra inteira`, () => {
      const pontos = (banco: string | undefined, nome: string) =>
        sugerirConta({ ...extrato, banco }, [conta('1201', nome)], semSaldos).pontuacoes[0]?.pontos;

      expect(pontos('Crédito Agrícola', 'Depósitos à ordem Crédito Agrícola')).toBe(5);
      expect(pontos('Caixa Geral de Depósitos', 'cgd sede')).toBe(5);
      expect(pontos('EuroBic', 'BICICLETAS')).toBe(0);
      // Um banco fora da tabela procura-se pelo próprio nome (como a app), mesmo com sinais.
      expect(pontos('Banco (Novo) 2', 'conta banco (novo) 2')).toBe(5);
      expect(pontos('Banco (Novo)', 'CONTA BANCO (NOVO)')).toBe(5);
      expect(pontos('Banco (Novo)', 'CONTA BANCO (NOVO)X')).toBe(0);
      expect(pontos('Outro Banco', 'BANCO')).toBe(0);
      expect(pontos(undefined, 'BPI')).toBe(0);
      expect(pontos('   ', 'BPI')).toBe(0);
      // Um nome que é também o de uma propriedade dos objetos não vem da tabela.
      expect(pontos('constructor', 'CONSTRUCTOR')).toBe(5);
      expect(pontos('toString', 'BPI')).toBe(0);
    });

    it(`o saldo da conta igual ao do banco na data de referência dá ${PONTOS_DA_SUGESTAO.saldo}`, () => {
      const saldos = {
        banco: cents(-1500),
        contas: new Map([
          ['1201', cents(-1500)],
          ['1202', cents(1500)],
        ]),
      };
      const contas = [conta('1201', 'A'), conta('1202', 'B'), conta('1203', 'C')];

      expect(pontosDe(sugerirConta(extrato, contas, saldos))).toEqual({
        '1201': 4,
        '1202': 0,
        '1203': 0,
      });
      expect(pontosDe(sugerirConta(extrato, contas, { ...saldos, banco: undefined }))).toEqual({
        '1201': 0,
        '1202': 0,
        '1203': 0,
      });
    });

    it('só se pontuam as contas 12, da melhor para a pior (com os mesmos pontos, pelo número)', () => {
      const sugestao = sugerirConta(
        extrato,
        [
          conta('1203', 'BPI'),
          conta('1101', `CAIXA ${doIban}`),
          conta('1202', 'BPI'),
          conta('1201', `BPI ${doIban}`),
        ],
        semSaldos,
      );
      expect(sugestao.pontuacoes.map((p) => [p.conta, p.pontos])).toEqual([
        ['1201', 22],
        ['1202', 5],
        ['1203', 5],
      ]);
    });
  });

  describe('escolha', () => {
    it(`escolhe sozinha a melhor com ${PONTOS_DA_SUGESTAO.minimoParaEscolher} pontos ou mais, estritamente acima da segunda`, () => {
      const sugestao = sugerirConta(
        extrato,
        [conta('1201', 'BPI'), conta('1202', 'OUTRO')],
        semSaldos,
      );
      expect(sugestao).toMatchObject({ conta: '1201', automatica: true, origem: 'pontuacao' });
    });

    it('com um empate no topo, não escolhe: pergunta', () => {
      const sugestao = sugerirConta(
        extrato,
        [conta('1201', 'BPI'), conta('1202', 'BPI')],
        semSaldos,
      );
      expect(sugestao).toMatchObject({ conta: undefined, automatica: false, origem: undefined });
      expect(sugestao.pontuacoes).toHaveLength(2);
    });

    it('com 4 pontos, não escolhe, mesmo sendo a única conta 12 com pontos', () => {
      const saldos = { banco: cents(0), contas: new Map([['1201', cents(0)]]) };
      const sugestao = sugerirConta(extrato, [conta('1201', 'A'), conta('1202', 'B')], saldos);
      expect(sugestao).toMatchObject({ conta: undefined, automatica: false });
      expect(pontosDe(sugestao)).toEqual({ '1201': 4, '1202': 0 });
    });

    it('a associação guardada ganha a tudo', () => {
      const sugestao = sugerirConta(
        extrato,
        [conta('1201', `BPI ${doIban}`), conta('1202', 'OUTRO')],
        semSaldos,
        '1202',
      );
      expect(sugestao).toMatchObject({ conta: '1202', automatica: true, origem: 'guardada' });
    });

    it('a associação guardada só conta se a conta existir na empresa', () => {
      const contas = [conta('1201', 'BPI'), conta('1202', 'X'), conta('1209', 'Y', 'empresa-b')];
      expect(sugerirConta(extrato, contas, semSaldos, '1209').origem).toBe('pontuacao');
      expect(sugerirConta(extrato, contas, semSaldos, '1299').conta).toBe('1201');
    });

    it('sem associação, se só há uma conta 1x, é essa, mesmo sem pontos e mesmo que não seja 12', () => {
      const unica = sugerirConta(extrato, [conta('1101', 'CAIXA'), conta('2211', 'X')], semSaldos);
      expect(unica).toMatchObject({ conta: '1101', automatica: true, origem: 'unica' });
      // Sem contas 1x, contam todas (como a app).
      expect(sugerirConta(extrato, [conta('2211', 'X')], semSaldos).origem).toBe('unica');
    });

    it('R15: as contas de outra empresa não se pontuam nem se escolhem', () => {
      const contas = [conta('1201', `BPI ${doIban}`, 'empresa-b'), conta('1202', 'OUTRO')];
      const sugestao = sugerirConta(extrato, contas, semSaldos, '1201');

      expect(sugestao).toMatchObject({ conta: '1202', origem: 'unica' });
      expect(sugestao.pontuacoes.map((p) => p.conta)).toEqual(['1202']);
    });

    it('sem contas da empresa, não há sugestão', () => {
      expect(sugerirConta(extrato, [], semSaldos)).toEqual({
        conta: undefined,
        automatica: false,
        origem: undefined,
        pontuacoes: [],
      });
    });
  });

  it('as constantes estão congeladas e a tabela tem os bancos da app', () => {
    expect(Object.isFrozen(PONTOS_DA_SUGESTAO)).toBe(true);
    expect(Object.isFrozen(PALAVRAS_DOS_BANCOS)).toBe(true);
    expect(Object.keys(PALAVRAS_DOS_BANCOS)).toHaveLength(11);
    expect(PALAVRAS_DOS_BANCOS['Banco BPI']).toEqual(['BPI']);
  });
});
