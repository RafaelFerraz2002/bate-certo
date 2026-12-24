// O NIF de uma empresa (#52): o dígito de controlo confere-se com o `nifValido` do domínio, e
// guarda-se só com os nove algarismos. Os NIFs vêm do gerador de dados fictícios (com o dígito
// sempre errado); os válidos fazem-se deles durante o teste e nunca ficam escritos.

import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { describe, expect, it } from 'vitest';
import { nifComDigitoCerto } from '../../../../testes/api-de-teste.ts';
import { nifDaEmpresa } from './nif-da-empresa.ts';

const nifs = (criarGerador(SEMENTE_DOS_TESTES).gabinetes()[0]?.empresas ?? []).map((e) => e.nif);

describe('nifDaEmpresa', () => {
  it('aceita o NIF com o dígito de controlo certo, também com espaços ou o prefixo PT, e tira-os', () => {
    expect(nifs.length).toBeGreaterThan(1);
    for (const ficticio of nifs) {
      const nif = nifComDigitoCerto(ficticio);
      expect(nifDaEmpresa(nif)).toBe(nif);
      expect(nifDaEmpresa(` ${nif.slice(0, 3)} ${nif.slice(3, 6)}\t${nif.slice(6)} `)).toBe(nif);
      expect(nifDaEmpresa(`PT${nif}`)).toBe(nif);
      expect(nifDaEmpresa(`pt ${nif}`)).toBe(nif);
    }
  });

  it('recusa o dígito de controlo errado, um prefixo que não existe, e o que não são nove algarismos', () => {
    for (const ficticio of nifs) {
      const nif = nifComDigitoCerto(ficticio);
      for (const errado of [
        ficticio,
        nifComDigitoCerto(`0${nif.slice(1)}`),
        `0${nif}`,
        nif.slice(0, 8),
        `${nif}0`,
        `${nif.slice(0, 4)}-${nif.slice(4)}`,
        `ES${nif}`,
        `${nif}PT`,
        '',
        '   ',
      ]) {
        expect(nifDaEmpresa(errado), errado).toBeUndefined();
      }
    }
  });
});
