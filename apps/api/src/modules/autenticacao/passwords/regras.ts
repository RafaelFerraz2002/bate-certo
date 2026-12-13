// Regras de uma password nova (ADR-004, secção 1; #165): pelo menos 15 caracteres e fora da lista
// de passwords conhecidas. Sem regras de composição ("uma maiúscula e um símbolo") nem mudanças
// periódicas obrigatórias, que levam a passwords piores (NIST SP 800-63B-4, secção 3.1.1.2).

import { normalizarPassword } from './normalizar.ts';
import { PASSWORDS_CONHECIDAS } from './passwords-conhecidas.ts';

/** Sem segundo fator nesta fase, o mínimo é de 15 caracteres (ADR-004, secção 1). */
export const COMPRIMENTO_MINIMO = 15;

/** A lista guarda-se em minúsculas: a comparação não distingue maiúsculas. */
const CONHECIDAS: ReadonlySet<string> = new Set(PASSWORDS_CONHECIDAS);

export type ValidacaoPassword =
  { valida: true } | { valida: false; motivo: 'curta' | 'conhecida'; mensagem: string };

/**
 * Diz se uma password nova cumpre as regras. A password conta-se na forma NFKC, a mesma do hash
 * (`normalizarPassword`), e os caracteres como pontos de código Unicode (um emoji conta como um),
 * sem cortar os espaços; a lista de conhecidas compara-se sem distinguir maiúsculas. A mensagem, em
 * português, não repete a password.
 */
export function validarPasswordNova(password: string): ValidacaoPassword {
  const normalizada = normalizarPassword(password);
  if ([...normalizada].length < COMPRIMENTO_MINIMO) {
    return {
      valida: false,
      motivo: 'curta',
      mensagem: `A password tem de ter pelo menos ${COMPRIMENTO_MINIMO} caracteres.`,
    };
  }
  if (CONHECIDAS.has(normalizada.toLowerCase())) {
    return {
      valida: false,
      motivo: 'conhecida',
      mensagem:
        'Esta password está numa lista de passwords conhecidas e fáceis de adivinhar. Escolha outra.',
    };
  }
  return { valida: true };
}
