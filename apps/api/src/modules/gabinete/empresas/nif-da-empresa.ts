// O NIF de uma empresa nova ou editada (#52): a base de dados só confere os nove algarismos, e o
// dígito de controlo confere-se aqui, com a função do domínio, antes de gravar.

import { nifValido } from '@bate-certo/dominio';

/**
 * O NIF como se guarda (nove algarismos), ou `undefined` se não for válido. Aceita os espaços e o
 * prefixo PT com que às vezes se escreve, como o `nifValido`, e tira-os. Um NIF com zeros à esquerda
 * não é válido (nenhum prefixo começa por 0).
 */
export function nifDaEmpresa(texto: string): string | undefined {
  const nif = texto.replace(/\s/g, '').replace(/^PT/i, '');
  return /^[0-9]{9}$/.test(nif) && nifValido(nif) ? nif : undefined;
}
