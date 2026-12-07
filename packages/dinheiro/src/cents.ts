// Dinheiro em cêntimos inteiros (ADR-001, secção 2): 12,34 € é 1234. O tipo `Cents` é um número
// marcado, por isso o TypeScript recusa misturá-lo com um número qualquer.

declare const marca: unique symbol;

/** Euros em cêntimos inteiros, dentro do limite exato dos inteiros do JavaScript. */
export type Cents = number & { readonly [marca]: 'Cents' };

/** Marca um número como cêntimos, se for um inteiro seguro. O zero negativo passa a zero. */
export function cents(valor: number): Cents {
  if (!Number.isSafeInteger(valor)) {
    throw new RangeError(`Os cêntimos têm de ser um número inteiro seguro (recebido: ${valor}).`);
  }
  return (valor === 0 ? 0 : valor) as Cents;
}

/** Soma exata; falha se o total sair do limite exato dos inteiros. */
export function somar(valores: readonly Cents[]): Cents {
  let total = 0;
  for (const valor of valores) {
    total += valor;
    if (!Number.isSafeInteger(total)) {
      throw new RangeError('A soma sai do limite exato dos inteiros.');
    }
  }
  return cents(total);
}
