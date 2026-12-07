import { describe, expect, it } from 'vitest';

import * as dominio from './index.ts';

describe('@bate-certo/dominio', () => {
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
        'lerDataPrimavera',
        'somarDias',
      ]),
    );
  });
});
