import { describe, expect, it } from 'vitest';

import {
  ibanValido,
  lerFicticios,
  nifValido,
  procurarDadosReais,
  textoParaVerificar,
} from './dados-reais.ts';

// Os números válidos geram-se aqui, a partir de prefixos inventados, para nunca ficarem escritos
// no repositório (o próprio check do CI apanhava-os).

/** Acrescenta o dígito de controlo do NIF a oito dígitos. */
function comControlo(oitoDigitos: string): string {
  const soma = [...oitoDigitos].reduce((total, d, i) => total + Number(d) * (9 - i), 0);
  const resto = soma % 11;
  return `${oitoDigitos}${resto < 2 ? 0 : 11 - resto}`;
}

/** Um IBAN português válido: acrescenta a 19 dígitos os 2 que fazem o mod 97 dar 1. */
function ibanComControlo(dezanoveDigitos: string): string {
  for (let k = 0; k < 100; k++) {
    const bban = `${dezanoveDigitos}${String(k).padStart(2, '0')}`;
    // P = 25, T = 29 (ISO 13616); os dígitos de controlo do IBAN português são sempre 50.
    if (BigInt(`${bban}252950`) % 97n === 1n) return `PT50${bban}`;
  }
  throw new Error('sem IBAN válido para este prefixo');
}

function trocarUltimoDigito(texto: string): string {
  const ultimo = Number(texto.at(-1));
  return `${texto.slice(0, -1)}${(ultimo + 1) % 10}`;
}

const NIF = comControlo('12345678');
const NIF_EMPRESA = comControlo('51234567');
const NIF_ENTIDADE = comControlo('71234567');
const IBAN = ibanComControlo('0001000012345678901');

describe('nifValido', () => {
  it('aceita um NIF com o dígito de controlo certo', () => {
    expect(nifValido(NIF)).toBe(true);
  });

  it('recusa um NIF com o dígito de controlo errado', () => {
    expect(nifValido(trocarUltimoDigito(NIF))).toBe(false);
  });
});

describe('ibanValido', () => {
  it('aceita um IBAN com o controlo mod 97 certo', () => {
    expect(ibanValido(IBAN)).toBe(true);
  });

  it('recusa um IBAN com um dígito trocado', () => {
    expect(ibanValido(trocarUltimoDigito(IBAN))).toBe(false);
  });
});

describe('lerFicticios', () => {
  it('ignora comentários e linhas vazias e tira os espaços dos IBANs', () => {
    const ibanComEspacos = IBAN.replace(/(.{4})/g, '$1 ').trim();
    const texto = `# cabeçalho\n\n${NIF}  # da empresa de demonstração\n${ibanComEspacos}\n`;
    expect(lerFicticios(texto)).toEqual(new Set([NIF, IBAN]));
  });
});

describe('procurarDadosReais', () => {
  const nenhum = new Set<string>();

  it('encontra um NIF válido e diz a linha', () => {
    const achados = procurarDadosReais(`linha 1\nlinha 2\nNIF: ${NIF}\n`, nenhum);
    expect(achados).toEqual([{ tipo: 'NIF', tapado: `NIF ${NIF.slice(0, 3)}******`, linha: 3 }]);
  });

  it('encontra NIFs de empresas e de entidades começados por 5 e por 7', () => {
    const achados = procurarDadosReais(`${NIF_EMPRESA} e ${NIF_ENTIDADE}`, nenhum);
    expect(achados.map((a) => a.tipo)).toEqual(['NIF', 'NIF']);
  });

  it('encontra um NIF com o prefixo PT (NIF para efeitos de IVA)', () => {
    expect(procurarDadosReais(`PT${NIF}`, nenhum).map((a) => a.tipo)).toEqual(['NIF']);
    expect(procurarDadosReais(`pt ${NIF}`, nenhum).map((a) => a.tipo)).toEqual(['NIF']);
  });

  it('não assinala um NIF com o controlo errado', () => {
    expect(procurarDadosReais(trocarUltimoDigito(NIF), nenhum)).toEqual([]);
  });

  it('não assinala 9 dígitos dentro de um número maior', () => {
    expect(procurarDadosReais(`ref ${NIF}0123`, nenhum)).toEqual([]);
    expect(procurarDadosReais(`ref 4${NIF}`, nenhum)).toEqual([]);
  });

  it('não assinala um NIF que está na lista de fictícios', () => {
    expect(procurarDadosReais(NIF, new Set([NIF]))).toEqual([]);
  });

  it('encontra um IBAN com espaços e em minúsculas', () => {
    const escrito = IBAN.toLowerCase()
      .replace(/(.{4})/g, '$1 ')
      .trim();
    const achados = procurarDadosReais(`IBAN: ${escrito}`, nenhum);
    expect(achados).toEqual([
      { tipo: 'IBAN', tapado: `IBAN PT50 **** ${IBAN.slice(-2)}`, linha: 1 },
    ]);
  });

  it('não assinala um IBAN fictício escrito com espaços quando a lista o tem sem espaços', () => {
    const escrito = IBAN.replace(/(.{4})/g, '$1 ').trim();
    expect(procurarDadosReais(escrito, new Set([IBAN]))).toEqual([]);
  });

  it('não assinala um IBAN com o controlo errado', () => {
    expect(procurarDadosReais(trocarUltimoDigito(IBAN), nenhum)).toEqual([]);
  });

  it('nunca mostra o número inteiro', () => {
    const achados = procurarDadosReais(`${NIF}\n${IBAN}`, nenhum);
    expect(achados).toHaveLength(2);
    for (const achado of achados) {
      expect(achado.tapado).not.toContain(NIF);
      expect(achado.tapado).not.toContain(IBAN.slice(4, 13));
    }
  });
});

describe('textoParaVerificar', () => {
  it('devolve o texto de um ficheiro de texto', () => {
    expect(textoParaVerificar(Buffer.from(`NIF ${NIF}\n`, 'utf8'))).toBe(`NIF ${NIF}\n`);
  });

  it('salta um ficheiro binário (com o byte 0)', () => {
    expect(textoParaVerificar(Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0x31]))).toBeNull();
  });

  it('lê um ficheiro em UTF-16 (PowerShell, Excel "Texto Unicode"), com e sem BOM', () => {
    const texto = `NIF ${NIF}\n`;
    const le = Buffer.from(texto, 'utf16le');
    const be = Buffer.from(le).swap16();
    for (const conteudo of [
      Buffer.concat([Buffer.from([0xff, 0xfe]), le]),
      le,
      Buffer.concat([Buffer.from([0xfe, 0xff]), be]),
    ]) {
      expect(textoParaVerificar(conteudo)).toBe(texto);
    }
  });

  it('lê um ficheiro que não é UTF-8 sem rebentar', () => {
    const latin1 = Buffer.from(`Situação ${NIF}`, 'latin1');
    expect(procurarDadosReais(textoParaVerificar(latin1) ?? '', new Set())).toHaveLength(1);
  });
});
