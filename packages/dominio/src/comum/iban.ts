// Portado da app Gabinete 1.10.30: app/parser.js (ibanOk). Mudanças: a validação passa a `comum`,
// num só sítio; confere a forma do IBAN e, para Portugal, o NIB de 21 algarismos (a app só via os
// IBAN portugueses que ela própria montava); aceita os espaços da forma impressa e as minúsculas.

/**
 * ⚠️ Provisório: a forma do BBAN (o que vem depois do país e dos dígitos de controlo) nos países que
 * se conferem. Só Portugal: o NIB, com 21 algarismos (o IBAN tem 25 caracteres). Nos outros países
 * só conta o controlo mod 97, até o gabinete dizer se tem clientes com contas estrangeiras.
 */
export const FORMATO_BBAN_POR_PAIS: Readonly<Record<string, RegExp>> = Object.freeze({
  PT: /^\d{21}$/,
});

/** País (2 letras), dígitos de controlo (2 algarismos) e o BBAN, até 30 letras ou algarismos. */
const FORMA_IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{1,30}$/;

/**
 * O resto da divisão por 97 do IBAN reorganizado (os 4 primeiros caracteres passam para o fim e as
 * letras a números, A = 10 … Z = 35), feito algarismo a algarismo para não sair dos inteiros exatos.
 */
function restoMod97(iban: string): number {
  let resto = 0;
  for (const caracter of `${iban.slice(4)}${iban.slice(0, 4)}`) {
    for (const algarismo of Number.parseInt(caracter, 36).toString()) {
      resto = (resto * 10 + Number.parseInt(algarismo, 10)) % 97;
    }
  }
  return resto;
}

/**
 * Se o texto é um IBAN válido: a forma (país, dígitos de controlo e BBAN), a forma do BBAN do
 * país quando se conhece (`FORMATO_BBAN_POR_PAIS`) e o controlo mod 97 da ISO 13616 (o resto tem de
 * dar 1). Aceita espaços e minúsculas. Não diz se a conta existe: isso só o banco sabe.
 */
export function validarIban(texto: string): boolean {
  const iban = texto.replace(/\s/g, '').toUpperCase();
  if (!FORMA_IBAN.test(iban)) return false;
  const formato = FORMATO_BBAN_POR_PAIS[iban.slice(0, 2)];
  if (formato && !formato.test(iban.slice(4))) return false;
  return restoMod97(iban) === 1;
}
