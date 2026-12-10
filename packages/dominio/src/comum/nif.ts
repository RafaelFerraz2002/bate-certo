// Portado da app Gabinete 1.10.30: app/ccengine.js (nifOk). Mudanças: função pura tipada, num só
// sítio; ignora só os espaços e o prefixo PT (a app tirava qualquer carácter que não fosse um
// algarismo, e um NIF com letras ou traços no meio passava); os prefixos numa constante congelada.

/**
 * ⚠️ Provisório (como na app Gabinete 1.10.30, `nifOk`): os prefixos com que um NIF pode começar.
 * 1, 2 e 3: pessoas singulares; 45: não residentes; 5: pessoas coletivas; 6: Estado; 7: heranças,
 * fundos e outras entidades; 8: empresários em nome individual (antigos); 9: condomínios e outras
 * entidades. É mais permissivo do que a lista da AT (por exemplo, aceita qualquer 7 e qualquer 9);
 * aperta-se aqui, num só sítio, quando o gabinete o pedir.
 */
export const PREFIXOS_NIF: readonly string[] = Object.freeze([
  '1',
  '2',
  '3',
  '45',
  '5',
  '6',
  '7',
  '8',
  '9',
]);

/**
 * O NIF genérico de consumidor final da AT, usado nas faturas a quem não dá o NIF. É um número
 * público, não de uma pessoa; está na lista de números fictícios autorizados pelo dono, para o
 * `pnpm verificar:dados-reais` não o assinalar.
 */
export const NIF_CONSUMIDOR_FINAL = '999999990';

/** Se o texto é o NIF genérico de consumidor final (aceita espaços e o prefixo PT). */
export function eConsumidorFinal(texto: string): boolean {
  return limparNif(texto) === NIF_CONSUMIDOR_FINAL;
}

/** Tira os espaços e o prefixo PT (do NIF para efeitos de IVA), em maiúsculas ou minúsculas. */
function limparNif(texto: string): string {
  return texto.replace(/\s/g, '').replace(/^PT/i, '');
}

/**
 * Se o texto é um NIF português válido: 9 algarismos, um prefixo de `PREFIXOS_NIF` e o dígito de
 * controlo certo (Σ dᵢ·(9−i) para os 8 primeiros; 11 menos o resto da divisão por 11; 0 se der 10 ou
 * 11). Aceita espaços e o prefixo PT. Não diz se o NIF existe: isso só a AT sabe.
 */
export function nifValido(texto: string): boolean {
  const nif = limparNif(texto);
  if (!/^\d{9}$/.test(nif)) return false;
  if (!PREFIXOS_NIF.some((prefixo) => nif.startsWith(prefixo))) return false;
  let soma = 0;
  for (let i = 0; i < 8; i++) soma += Number.parseInt(nif.charAt(i), 10) * (9 - i);
  const controlo = 11 - (soma % 11);
  return (controlo >= 10 ? 0 : controlo) === Number.parseInt(nif.charAt(8), 10);
}
