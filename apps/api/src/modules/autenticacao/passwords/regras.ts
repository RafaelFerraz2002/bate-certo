// Regras de uma password nova (ADR-004, secção 1; #165): pelo menos 15 caracteres, no máximo os do
// contrato do login (#51), sem ser só espaços e fora da lista de passwords conhecidas. Sem regras de
// composição ("uma maiúscula e um símbolo") nem mudanças periódicas obrigatórias, que levam a
// passwords piores (NIST SP 800-63B-4, secção 3.1.1.2).

import { COMPRIMENTO_MAXIMO_DA_PASSWORD } from '@bate-certo/contratos';
import { normalizarPassword } from './normalizar.ts';
import { PASSWORDS_CONHECIDAS } from './passwords-conhecidas.ts';

/** Sem segundo fator nesta fase, o mínimo é de 15 caracteres (ADR-004, secção 1). */
export const COMPRIMENTO_MINIMO = 15;

/** A lista guarda-se em minúsculas: a comparação não distingue maiúsculas. */
const CONHECIDAS: ReadonlySet<string> = new Set(PASSWORDS_CONHECIDAS);

export type ValidacaoPassword =
  | { valida: true }
  | { valida: false; motivo: 'curta' | 'longa' | 'so_espacos' | 'conhecida'; mensagem: string };

/**
 * Diz se uma password nova cumpre as regras. A password conta-se na forma NFKC, a mesma do hash
 * (`normalizarPassword`), e os caracteres como pontos de código Unicode (um emoji conta como um),
 * sem cortar os espaços; a lista de conhecidas compara-se sem distinguir maiúsculas. O máximo é o
 * do contrato do login e conta-se como ele (o Zod): pontos de código da password como chega, antes
 * do NFKC. Assim, uma password que se cria (o `criar-admin`, a mudança) serve sempre para entrar. A
 * mensagem, em português, não repete a password.
 */
/**
 * O código da recusa de uma regra da password nova (`password_curta`…), o mesmo nas recusas da
 * sessão e nas do gabinete (#52).
 */
export function codigoDaRegra<M extends Extract<ValidacaoPassword, { valida: false }>['motivo']>(
  motivo: M,
): `password_${M}` {
  return `password_${motivo}`;
}

export function validarPasswordNova(password: string): ValidacaoPassword {
  if ([...password].length > COMPRIMENTO_MAXIMO_DA_PASSWORD) {
    return {
      valida: false,
      motivo: 'longa',
      mensagem: `A password pode ter até ${COMPRIMENTO_MAXIMO_DA_PASSWORD} caracteres.`,
    };
  }
  const normalizada = normalizarPassword(password);
  if ([...normalizada].length < COMPRIMENTO_MINIMO) {
    return {
      valida: false,
      motivo: 'curta',
      mensagem: `A password tem de ter pelo menos ${COMPRIMENTO_MINIMO} caracteres.`,
    };
  }
  // Só espaços, também os de largura zero, adivinha-se depressa (decisão do dono, 2026-12-23).
  if (/^[\s\p{Default_Ignorable_Code_Point}]+$/u.test(normalizada)) {
    return {
      valida: false,
      motivo: 'so_espacos',
      mensagem: 'A password não pode ter só espaços.',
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
