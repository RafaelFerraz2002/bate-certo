// Portado da app Gabinete 1.10.30: app/ccengine.js (cents, nos valores do SAF-T). Mudanças: lê o
// texto com o pacote `dinheiro`, em vez de multiplicar um número com casas decimais por 100 (ADR-001
// §2); só aceita o decimal do XML com até 2 casas (mais casas só se forem zeros), e um valor que
// não o seja dá erro em vez de ser arredondado ou dar NaN.

import { cents, lerValor, type Cents } from '@bate-certo/dinheiro';

/** O decimal do XML (xs:decimal) com ponto decimal e até 2 casas: `1234.5`, `-0.07`, `.5`. */
const DECIMAL_DO_SAFT = /^[+-]?(\d+(\.\d{0,2})?|\.\d{1,2})$/;

/** Um valor do SAF-T em cêntimos, ou `null` se o texto não for um valor. Vazio conta como zero. */
export function lerMontante(texto: string): Cents | null {
  // Os zeros depois dos cêntimos não mudam o valor: `1234.500` é 1 234,50 €.
  const limpo = texto.trim().replace(/(\.\d{2})0+$/, '$1');
  // ⚠️ Como a app: um saldo vazio ou em falta é zero.
  if (limpo === '') return cents(0);
  if (!DECIMAL_DO_SAFT.test(limpo)) return null;
  // Com no máximo 2 casas, o `lerValor` lê o ponto como separador dos cêntimos (GL-10).
  const normal = limpo.replace(/^([+-]?)\./, '$10.').replace(/\.$/, '');
  const resultado = lerValor(normal);
  return resultado.ok ? resultado.valor : null;
}
