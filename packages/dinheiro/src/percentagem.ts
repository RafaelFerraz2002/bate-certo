// Percentagens (comissões, IVA) com decimal.js e uma só regra de arredondamento (ADR-001, secção 2).

import { Decimal } from 'decimal.js';

import { cents, type Cents } from './cents.ts';

/**
 * A única regra de arredondamento do Bate Certo, num só sítio para se mudar numa linha.
 * ROUND_HALF_UP: o meio cêntimo vai para longe do zero (0,005 € → 0,01 €; −0,005 € → −0,01 €).
 * ⚠️ Provisório, aceite pelo dono a 2026-12-05 até o gabinete confirmar o que usa (#48).
 */
export const ARREDONDAMENTO = Decimal.ROUND_HALF_UP;

const TAXA = /^\d+(?:[.,]\d+)?$/;

/** `taxa` em percentagem, como texto («23», «1,5»): valor × taxa / 100, arredondado ao cêntimo. */
export function percentagem(valor: Cents, taxa: string): Cents {
  if (!TAXA.test(taxa)) throw new RangeError(`Taxa inválida: «${taxa}».`);
  // Precisão que chega para o produto exato (o decimal.js arredonda cada operação a 20 algarismos
  // por omissão): só se arredonda uma vez, ao cêntimo.
  const Exato = Decimal.clone({ precision: valor.toString().length + taxa.length + 3 });
  const resultado = new Exato(valor)
    .times(new Exato(taxa.replace(',', '.')))
    .dividedBy(100)
    .toDecimalPlaces(0, ARREDONDAMENTO);
  return cents(resultado.toNumber());
}
