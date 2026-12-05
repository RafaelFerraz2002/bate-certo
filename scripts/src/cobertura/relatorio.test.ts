import { describe, expect, it } from 'vitest';

import {
  alteradasDoDiffCover,
  montarRelatorio,
  percentagemGlobal,
  somarLcov,
} from './relatorio.ts';

const LCOV = [
  'TN:',
  'SF:packages/dinheiro/src/a.ts',
  'DA:1,1',
  'DA:2,0',
  'LF:2',
  'LH:1',
  'end_of_record',
  'SF:packages/dominio/src/b.ts',
  'DA:1,3',
  'DA:2,1',
  'LF:2',
  'LH:2',
  'end_of_record',
  '',
].join('\n');

describe('somarLcov', () => {
  it('conta as linhas e as que correram pelo menos uma vez', () => {
    expect(somarLcov(LCOV)).toEqual({ linhas: 4, cobertas: 3 });
  });

  it('lê um lcov escrito em Windows (CRLF)', () => {
    expect(somarLcov(LCOV.replaceAll('\n', '\r\n'))).toEqual({ linhas: 4, cobertas: 3 });
  });
});

describe('percentagemGlobal', () => {
  it('dá a percentagem de linhas cobertas', () => {
    expect(percentagemGlobal(LCOV)).toBe(75);
  });

  it('sem relatório ou sem linhas não há percentagem (nunca 100%)', () => {
    expect(percentagemGlobal(null)).toBeNull();
    expect(percentagemGlobal('TN:\n')).toBeNull();
  });
});

describe('alteradasDoDiffCover', () => {
  it('lê a percentagem e o número de linhas do JSON do diff-cover', () => {
    const json = JSON.stringify({ total_percent_covered: 87.5, total_num_lines: 16 });
    expect(alteradasDoDiffCover(json)).toEqual({ percentagem: 87.5, linhas: 16 });
  });

  it('sem JSON (o diff-cover não correu) não há valor', () => {
    expect(alteradasDoDiffCover(null)).toBeNull();
  });

  it('um JSON noutro formato (outra versão do diff-cover) não rebenta', () => {
    expect(alteradasDoDiffCover(JSON.stringify({ percent: 90 }))).toBeNull();
    expect(alteradasDoDiffCover('não é JSON')).toBeNull();
  });
});

describe('montarRelatorio', () => {
  it('mostra as linhas alteradas acima do mínimo e a global como informação', () => {
    const texto = montarRelatorio({
      alteradas: { percentagem: 87.5, linhas: 16 },
      global: 75,
      minimo: 80,
    });
    expect(texto).toContain('## Cobertura dos testes');
    expect(texto).toContain('✅ **Linhas alteradas:** 87,5% (16 linhas; mínimo 80%)');
    expect(texto).toContain('**Global (só informativa):** 75,0%');
  });

  it('assinala as linhas alteradas abaixo do mínimo', () => {
    const texto = montarRelatorio({
      alteradas: { percentagem: 50, linhas: 4 },
      global: null,
      minimo: 80,
    });
    expect(texto).toContain('❌ **Linhas alteradas:** 50,0% (4 linhas; mínimo 80%)');
    expect(texto).not.toContain('Global');
  });

  it('nunca arredonda para cima até ao mínimo: 79,96% mostra-se 79,9%', () => {
    const texto = montarRelatorio({
      alteradas: { percentagem: 79.96, linhas: 2500 },
      global: null,
      minimo: 80,
    });
    expect(texto).toContain('❌ **Linhas alteradas:** 79,9% (2500 linhas; mínimo 80%)');
  });

  it('um PR sem linhas de código que contem passa', () => {
    const texto = montarRelatorio({
      alteradas: { percentagem: 100, linhas: 0 },
      global: 75,
      minimo: 80,
    });
    expect(texto).toContain('✅ **Linhas alteradas:** sem linhas de código que contem.');
  });

  it('diz quando os testes ou o diff-cover falharam', () => {
    const texto = montarRelatorio({ alteradas: null, global: null, minimo: 80 });
    expect(texto).toContain(
      '⚠️ **Linhas alteradas:** indisponível (os testes ou o diff-cover falharam; ver o log do job).',
    );
  });
});
