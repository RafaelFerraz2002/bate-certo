import { describe, expect, it } from 'vitest';

import * as dominio from './index.ts';

// Os outros pacotes só importam o domínio pelo index.ts (CLAUDE.md, Pacotes).

describe('@bate-certo/dominio', () => {
  it('exporta a classificação das contas do SNC (#68)', () => {
    expect(dominio.tipoDeConta('2211')).toBe('fornecedor');
    expect(dominio.ePicavel('2211')).toBe(true);
    expect(typeof dominio.ladoNormalDaConta).toBe('function');
    expect(dominio.ETIQUETAS_TIPO_DE_CONTA.fornecedor).toBe('Fornecedor');
  });

  it('o lado normal pede o número da conta e mudou de nome, para o tipo já não compilar (#113)', () => {
    expect('ladoNormal' in dominio).toBe(false);
  });

  it('exporta as datas civis e as do Primavera', () => {
    expect(Object.keys(dominio)).toEqual(
      expect.arrayContaining([
        'DATAS_PRIMAVERA',
        'compararDatas',
        'criarDataCivil',
        'diaAnterior',
        'diaSeguinte',
        'diasEntre',
        'fimDoMes',
        'formatarData',
        'lerDataPrimavera',
        'somarDias',
      ]),
    );
  });

  it('exporta a conversão do extrato lido para o movimento (#73)', () => {
    expect(typeof dominio.paraMovimento).toBe('function');
  });

  it('exporta as verificações de integridade do SAF-T (#72)', () => {
    expect(typeof dominio.verificarSaft).toBe('function');
    expect(dominio.VERIFICACOES_SAFT.categoriaDeMovimento).toBe('GM');
  });

  it('exporta a junção dos extratos de uma conta (#87)', () => {
    expect(typeof dominio.juntarExtratos).toBe('function');
    expect(typeof dominio.sequenciaContinua).toBe('function');
    expect(dominio.INTERVALO_MAXIMO_ENTRE_EXTRATOS).toBe(1);
  });

  it('exporta os saldos a uma data e as linhas da conta 12 (#89)', () => {
    expect(Object.keys(dominio)).toEqual(
      expect.arrayContaining([
        'JANELA_DE_PROCURA',
        'LIMITES_AVISOS_CONTABILIDADE',
        'avisosDaContabilidade',
        'compararLinhasDeLancamento',
        'janelaDeProcura',
        'lerInteiro',
        'linhasDaConta',
        'saldoBancoEm',
        'saldoContabilidadeEm',
      ]),
    );
  });

  it('exporta a validação do IBAN (#77)', () => {
    expect(typeof dominio.validarIban).toBe('function');
    expect(dominio.FORMATO_BBAN_POR_PAIS).toBeDefined();
  });

  it('exporta a verificação do extrato revisto (#84)', () => {
    expect(typeof dominio.aplicarCorrecoes).toBe('function');
    expect(typeof dominio.desfazerMarcacao).toBe('function');
    expect(typeof dominio.marcarTodasVerificadas).toBe('function');
    expect(typeof dominio.motivoParaNaoExportar).toBe('function');
    expect(typeof dominio.verificarExtrato).toBe('function');
  });
});
