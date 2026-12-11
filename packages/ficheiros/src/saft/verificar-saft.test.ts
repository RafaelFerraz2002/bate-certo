import { createReadStream } from 'node:fs';
import { join } from 'node:path';

import { verificarSaft } from '@bate-certo/dominio';
import { describe, expect, it } from 'vitest';

import { lerLancamentos, lerSaftContabilidade } from '../index.ts';

// As verificações de integridade (#72, no domínio) correm sobre o que os dois leitores do SAF-T dão,
// sem conversões: o SAF-T fictício de referência (#70) passa pelos leitores e pelas verificações.

const REFERENCIA = join(import.meta.dirname, 'referencia', 'saft-contabilidade-ficticio.xml');

describe('verificarSaft sobre os leitores do SAF-T', () => {
  it('R4: o SAF-T de referência passa pelos leitores e pelas verificações', async () => {
    const saft = await lerSaftContabilidade(createReadStream(REFERENCIA));
    const verificacoes = await verificarSaft({
      ...saft,
      lancamentos: lerLancamentos(createReadStream(REFERENCIA)),
    });
    // O ficheiro foi escrito à mão para o leitor: os saldos dos clientes e fornecedores não batem
    // com o único lançamento, e os NIFs têm o dígito de controlo errado.
    expect(Object.fromEntries(verificacoes.map((v) => [v.codigo, v.resultado]))).toStrictEqual({
      'lancamentos-equilibrados': 'passou',
      'totais-do-cabecalho': 'passou',
      'balancete-equilibrado': 'falhou',
      'abertura-movimentos-fecho': 'falhou',
      'contas-agregadoras': 'passou',
      'datas-e-periodos': 'passou',
      'lancamentos-repetidos': 'passou',
      'nifs-validos': 'falhou',
      'nif-em-varias-contas': 'a_confirmar',
    });
    const porCodigo = new Map(verificacoes.map((v) => [v.codigo, v]));
    expect(porCodigo.get('totais-do-cabecalho')?.valores).toMatchObject({
      lancamentosNoCabecalho: 1,
      lancamentosCalculados: 1,
      debitoCalculado: 125035,
    });
    expect(porCodigo.get('contas-agregadoras')?.valores).toStrictEqual({
      contasAgregadoras: 2,
      agregadorasComDiferenca: 0,
    });
    expect(porCodigo.get('nifs-validos')?.valores).toStrictEqual({
      nifsVerificados: 4,
      nifsInvalidos: 4,
    });
  });
});
