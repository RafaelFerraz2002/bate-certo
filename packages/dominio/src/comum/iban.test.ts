import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { FORMATO_BBAN_POR_PAIS, validarIban } from './index.ts';

// Validação do IBAN (#77). Os IBAN válidos só existem durante o teste: geram-se aqui, com os dígitos
// de controlo calculados por este oráculo (com BigInt, independente do código), e nunca ficam escritos
// no código (o repositório é público e o `pnpm verificar:dados-reais` apanhava-os).

/** As letras passam a números (A = 10 … Z = 35), como diz a ISO 13616. */
const emAlgarismos = (texto: string): string =>
  [...texto].map((c) => Number.parseInt(c, 36).toString()).join('');

/** O oráculo: os dígitos de controlo que tornam válido o IBAN do país e do BBAN dados. */
function digitosDeControlo(pais: string, bban: string): string {
  const resto = BigInt(emAlgarismos(`${bban}${pais}00`)) % 97n;
  return (98n - resto).toString().padStart(2, '0');
}

const comControlo = (pais: string, bban: string): string =>
  `${pais}${digitosDeControlo(pais, bban)}${bban}`;

/** Troca os dígitos de controlo por outros (o resto mod 97 deixa de dar 1). */
function comControloErrado(iban: string, desvio: number): string {
  const certo = Number.parseInt(iban.slice(2, 4), 10);
  const errado = ((certo - 2 + desvio) % 97) + 2;
  return `${iban.slice(0, 2)}${errado.toString().padStart(2, '0')}${iban.slice(4)}`;
}

const algarismos = (quantos: number) =>
  fc
    .array(fc.integer({ min: 0, max: 9 }), { minLength: quantos, maxLength: quantos })
    .map((a) => a.join(''));

const letraOuAlgarismo = fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789');
const letra = fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ');

/** Um país que não é Portugal e um BBAN de letras e algarismos (até 30, o máximo da ISO 13616). */
const paisEstrangeiro = fc
  .tuple(letra, letra)
  .map(([a, b]) => `${a}${b}`)
  .filter((pais) => pais !== 'PT');
const bbanEstrangeiro = fc
  .array(letraOuAlgarismo, { minLength: 1, maxLength: 30 })
  .map((a) => a.join(''));

describe('validarIban', () => {
  it('um IBAN português com os dígitos de controlo certos é válido e com outros não é', () => {
    fc.assert(
      fc.property(algarismos(21), fc.integer({ min: 1, max: 96 }), (bban, desvio) => {
        const iban = comControlo('PT', bban);
        expect(validarIban(iban)).toBe(true);
        expect(validarIban(comControloErrado(iban, desvio))).toBe(false);
      }),
      { numRuns: 2000 },
    );
  });

  it('mudar um algarismo do BBAN torna-o inválido', () => {
    fc.assert(
      fc.property(
        algarismos(21),
        fc.integer({ min: 0, max: 20 }),
        fc.integer({ min: 1, max: 9 }),
        (bban, posicao, desvio) => {
          const iban = comControlo('PT', bban);
          const trocado = ((Number.parseInt(bban.charAt(posicao), 10) + desvio) % 10).toString();
          const errado = `${iban.slice(0, 4 + posicao)}${trocado}${iban.slice(5 + posicao)}`;
          expect(validarIban(errado)).toBe(false);
        },
      ),
    );
  });

  it('um IBAN português tem 25 caracteres: com outro comprimento não é válido, mesmo com o controlo certo', () => {
    expect(FORMATO_BBAN_POR_PAIS.PT?.source).toBe(String.raw`^\d{21}$`);
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 30 }).filter((n) => n !== 21),
        fc.integer({ min: 0, max: 9 }),
        (quantos, algarismo) => {
          const iban = comControlo('PT', algarismo.toString().repeat(quantos));
          expect(validarIban(iban)).toBe(false);
        },
      ),
    );
  });

  it('o NIB de um IBAN português só tem algarismos: com uma letra não é válido, mesmo com o controlo certo', () => {
    fc.assert(
      fc.property(algarismos(20), fc.integer({ min: 0, max: 20 }), letra, (vinte, posicao, l) => {
        const bban = `${vinte.slice(0, posicao)}${l}${vinte.slice(posicao)}`;
        expect(validarIban(comControlo('PT', bban))).toBe(false);
      }),
    );
  });

  it('⚠️ nos outros países só conta o controlo mod 97', () => {
    fc.assert(
      fc.property(
        paisEstrangeiro,
        bbanEstrangeiro,
        fc.integer({ min: 1, max: 96 }),
        (pais, bban, desvio) => {
          const iban = comControlo(pais, bban);
          expect(validarIban(iban)).toBe(true);
          expect(validarIban(comControloErrado(iban, desvio))).toBe(false);
        },
      ),
      { numRuns: 2000 },
    );
  });

  it('aceita os espaços da forma impressa e as letras minúsculas', () => {
    fc.assert(
      fc.property(algarismos(21), (bban) => {
        const iban = comControlo('PT', bban);
        const impresso = iban.match(/.{1,4}/g)?.join(' ') ?? '';
        expect(validarIban(impresso)).toBe(true);
        expect(validarIban(` ${iban.toLowerCase()}\t`)).toBe(true);
      }),
    );
  });

  it.each([
    ['vazio', ''],
    ['só o país', 'PT'],
    ['sem BBAN', 'PT50'],
    ['dígitos de controlo com letras', 'DEAB37040044'],
    ['país com algarismos', '1250000000'],
    ['pontuação no BBAN', 'DE89-3704'],
  ])('recusa o que não tem a forma de um IBAN: %s', (_, texto) => {
    expect(validarIban(texto)).toBe(false);
  });

  it('recusa um BBAN com mais de 30 caracteres, mesmo com o controlo certo', () => {
    expect(validarIban(comControlo('DE', '1'.repeat(31)))).toBe(false);
    expect(validarIban(comControlo('DE', '1'.repeat(30)))).toBe(true);
  });

  it('a tabela dos comprimentos está congelada', () => {
    expect(Object.isFrozen(FORMATO_BBAN_POR_PAIS)).toBe(true);
  });
});
