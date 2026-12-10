// NIFs e IBANs fictícios (ADR-004; CLAUDE.md): têm sempre o dígito de controlo errado, para nunca
// coincidirem com os de uma pessoa ou empresa real, e para o `pnpm verificar:dados-reais` continuar a
// apanhar qualquer número válido que entre no repositório. A regra do dígito é a mesma do check
// (scripts/src/dados-reais.ts); o teste em scripts/src/dados-ficticios.test.ts confere-o com o próprio
// check, porque o gerador não pode importar os scripts.

import type { Aleatorio } from './aleatorio.ts';

/** Um banco português: nome, código (os 4 algarismos a seguir ao PT50) e BIC. Dados públicos. */
export interface Banco {
  readonly codigo: string;
  readonly nome: string;
  readonly bic: string;
}

/** Bancos reais (o código e o BIC são públicos); as contas geradas neles é que são fictícias. */
export const BANCOS: readonly Banco[] = Object.freeze(
  [
    { codigo: '0007', nome: 'Novo Banco', bic: 'BESCPTPL' },
    { codigo: '0010', nome: 'Banco BPI', bic: 'BBPIPTPL' },
    { codigo: '0018', nome: 'Banco Santander Totta', bic: 'TOTAPTPL' },
    { codigo: '0033', nome: 'Millennium BCP', bic: 'BCOMPTPL' },
    { codigo: '0035', nome: 'Caixa Geral de Depósitos', bic: 'CGDIPTPL' },
    { codigo: '0036', nome: 'Banco Montepio', bic: 'MPIOPTPL' },
    { codigo: '0045', nome: 'Crédito Agrícola', bic: 'CCCMPTPL' },
  ].map((banco) => Object.freeze(banco)),
);

/** O 9.º algarismo que tornaria válido um NIF com estes 8 algarismos (regra da AT). */
export function digitoControloNif(oitoAlgarismos: string): number {
  if (!/^\d{8}$/.test(oitoAlgarismos)) {
    throw new RangeError(`São precisos 8 algarismos (recebido: «${oitoAlgarismos}»).`);
  }
  let soma = 0;
  for (let i = 0; i < 8; i++) soma += Number.parseInt(oitoAlgarismos.charAt(i), 10) * (9 - i);
  const controlo = 11 - (soma % 11);
  return controlo >= 10 ? 0 : controlo;
}

/**
 * Um NIF de 9 algarismos, começado por `prefixo` (5 para empresas, 1 ou 2 para pessoas…), com o
 * dígito de controlo sempre errado.
 */
export function nifFicticio(aleatorio: Aleatorio, prefixo = '5'): string {
  if (!/^\d{1,2}$/.test(prefixo)) {
    throw new RangeError(`O prefixo de um NIF são 1 ou 2 algarismos (recebido: «${prefixo}»).`);
  }
  const oito = prefixo + algarismos(aleatorio, 8 - prefixo.length);
  const certo = digitoControloNif(oito);
  return `${oito}${(certo + aleatorio.inteiro(1, 9)) % 10}`;
}

/**
 * Uma referência de 9 algarismos (de um débito direto ou de um pagamento de serviços), que nunca tem
 * a forma de um NIF válido: com 9 algarismos ao acaso, cerca de uma em onze passaria no controlo, e o
 * `pnpm verificar:dados-reais` apanhava-a se um ficheiro de referência de um teste a levasse.
 */
export function referenciaFicticia(aleatorio: Aleatorio): string {
  return nifFicticio(aleatorio, aleatorio.inteiro(0, 9).toString());
}

/** Um IBAN português (PT50 + 21 algarismos) do banco dado, que nunca passa no controlo mod 97. */
export function ibanFicticio(aleatorio: Aleatorio, codigoBanco: string): string {
  if (!/^\d{4}$/.test(codigoBanco)) {
    throw new RangeError(`O código do banco tem 4 algarismos (recebido: «${codigoBanco}»).`);
  }
  const iban = `PT50${codigoBanco}${algarismos(aleatorio, 17)}`;
  if (!ibanPassaControlo(iban)) return iban;
  // Mudar só o último algarismo muda o resto mod 97 (o 10 não é múltiplo de 97): deixa de passar.
  const ultimo = Number.parseInt(iban.slice(-1), 10);
  return `${iban.slice(0, -1)}${(ultimo + 1) % 10}`;
}

/** O controlo mod 97 do IBAN (ISO 13616), como no check de dados reais. */
export function ibanPassaControlo(iban: string): boolean {
  const limpo = iban.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(limpo)) return false;
  const rearranjado = `${limpo.slice(4)}${limpo.slice(0, 4)}`;
  let resto = 0;
  for (const c of rearranjado) {
    const valor = Number.parseInt(c, 36);
    resto = (resto * (valor > 9 ? 100 : 10) + valor) % 97;
  }
  return resto === 1;
}

function algarismos(aleatorio: Aleatorio, quantos: number): string {
  return Array.from({ length: quantos }, () => aleatorio.inteiro(0, 9)).join('');
}
