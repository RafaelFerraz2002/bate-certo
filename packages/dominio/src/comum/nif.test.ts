import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { eConsumidorFinal, NIF_CONSUMIDOR_FINAL, nifValido, PREFIXOS_NIF } from './index.ts';

// Validação do NIF (#65). Os NIFs válidos só existem durante o teste: geram-se aqui, com o dígito de
// controlo calculado por este oráculo, e nunca ficam escritos no código (o repositório é público e o
// `pnpm verificar:dados-reais` apanhava-os).

/** O oráculo do teste: 11 − (Σ dᵢ·(9−i) mod 11), e 0 quando dá 10 ou 11. */
function digitoCerto(oito: string): string {
  const soma = [...oito].reduce((s, d, i) => s + Number.parseInt(d, 10) * (9 - i), 0);
  const controlo = 11 - (soma % 11);
  return controlo >= 10 ? '0' : controlo.toString();
}

const comDigito = (oito: string) => `${oito}${digitoCerto(oito)}`;

/** Um prefixo aceite e os algarismos que faltam para chegar a 8. */
const oitoComPrefixoAceite = fc.constantFrom(...PREFIXOS_NIF).chain((prefixo) =>
  fc
    .array(fc.integer({ min: 0, max: 9 }), {
      minLength: 8 - prefixo.length,
      maxLength: 8 - prefixo.length,
    })
    .map((resto) => `${prefixo}${resto.join('')}`),
);

describe('nifValido', () => {
  it('com um prefixo aceite, o NIF com o dígito calculado é válido e com outro não é', () => {
    fc.assert(
      fc.property(oitoComPrefixoAceite, fc.integer({ min: 1, max: 9 }), (oito, desvio) => {
        const certo = digitoCerto(oito);
        const errado = ((Number.parseInt(certo, 10) + desvio) % 10).toString();
        expect(nifValido(`${oito}${certo}`)).toBe(true);
        expect(nifValido(`${oito}${errado}`)).toBe(false);
      }),
      { numRuns: 2000 },
    );
  });

  it('aceita e ignora espaços e o prefixo PT', () => {
    fc.assert(
      fc.property(oitoComPrefixoAceite, (oito) => {
        const nif = comDigito(oito);
        expect(nifValido(`PT${nif}`)).toBe(true);
        expect(nifValido(`pt ${nif.slice(0, 3)} ${nif.slice(3, 6)} ${nif.slice(6)}`)).toBe(true);
        expect(nifValido(` ${nif}\t`)).toBe(true);
      }),
    );
  });

  it('recusa 8 ou 10 algarismos', () => {
    fc.assert(
      fc.property(oitoComPrefixoAceite, (oito) => {
        const nif = comDigito(oito);
        expect(nifValido(nif.slice(0, 8))).toBe(false);
        expect(nifValido(`${nif}0`)).toBe(false);
      }),
    );
  });

  it('recusa letras e outros caracteres, mesmo com os algarismos certos (a app tirava-os)', () => {
    fc.assert(
      fc.property(oitoComPrefixoAceite, (oito) => {
        const nif = comDigito(oito);
        expect(nifValido(`${nif.slice(0, 4)}A${nif.slice(4)}`)).toBe(false);
        expect(nifValido(`${nif.slice(0, 4)}-${nif.slice(4)}`)).toBe(false);
        expect(nifValido(`ES${nif}`)).toBe(false);
      }),
    );
  });

  it('recusa um prefixo não aceite (0, e o 4 sem ser 45), mesmo com o dígito certo', () => {
    for (const oito of ['01234567', '40000001', '41234567', '49999999', '00000000']) {
      expect(nifValido(comDigito(oito))).toBe(false);
    }
  });

  it('aceita o 45 e o 7 como prefixos', () => {
    expect(nifValido(comDigito('45123456'))).toBe(true);
    expect(nifValido(comDigito('71234567'))).toBe(true);
  });

  it('recusa o texto vazio', () => {
    expect(nifValido('')).toBe(false);
    expect(nifValido('PT')).toBe(false);
  });
});

describe('PREFIXOS_NIF', () => {
  it('é uma lista congelada, com os prefixos da app', () => {
    expect(Object.isFrozen(PREFIXOS_NIF)).toBe(true);
    expect([...PREFIXOS_NIF].sort()).toEqual(['1', '2', '3', '45', '5', '6', '7', '8', '9']);
  });
});

describe('eConsumidorFinal', () => {
  // O NIF genérico de consumidor final da AT é público (não é de uma pessoa) e está na lista de
  // números fictícios autorizados pelo dono. Fica escrito só em nif.ts.
  const nif = NIF_CONSUMIDOR_FINAL;

  it('é um NIF de 9 algarismos que passa na validação', () => {
    expect(nif).toMatch(/^\d{9}$/);
    expect(nifValido(nif)).toBe(true);
  });

  it('reconhece o NIF de consumidor final, com espaços ou o prefixo PT', () => {
    expect(eConsumidorFinal(nif)).toBe(true);
    expect(eConsumidorFinal(`PT ${nif.slice(0, 3)} ${nif.slice(3, 6)} ${nif.slice(6)}`)).toBe(true);
  });

  it('não confunde outros NIFs com o de consumidor final', () => {
    fc.assert(
      fc.property(oitoComPrefixoAceite, (oito) => {
        const outro = comDigito(oito);
        expect(eConsumidorFinal(outro)).toBe(outro === nif);
      }),
    );
    expect(eConsumidorFinal(nif.slice(0, 8))).toBe(false);
    expect(eConsumidorFinal('')).toBe(false);
  });
});
