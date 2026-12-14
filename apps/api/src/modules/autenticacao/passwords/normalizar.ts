/**
 * Põe a password na forma Unicode NFKC antes de contar os caracteres, de a comparar com a lista de
 * conhecidas e de calcular ou confirmar o hash (NIST SP 800-63B-4, secção 3.1.1.2). Assim, o mesmo
 * texto escrito noutra forma (um `ç` decomposto, como o macOS às vezes o envia, ou letras de largura
 * total) dá a mesma password ⚠️ (escolha do loop, a confirmar com o dono).
 */
export function normalizarPassword(password: string): string {
  return password.normalize('NFKC');
}
