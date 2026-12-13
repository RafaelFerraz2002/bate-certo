// Hash das passwords (ADR-004, secção 1; #165). Argon2id com o `crypto.argon2` do próprio Node 24
// (desde a 24.7, ainda experimental ⚠️), sem dependência nativa no Windows. Fica atrás destas duas
// funções para se poder trocar por outra biblioteca (por exemplo, `@node-rs/argon2`) sem mexer no
// resto da app.
//
// Guarda-se a cadeia PHC (`$argon2id$v=19$m=19456,t=2,p=1$<sal>$<hash>`): leva os parâmetros com
// que foi calculada, para se poderem subir mais tarde e continuar a confirmar as passwords antigas.

import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const argon2Async = promisify(argon2);

/** Os mínimos da OWASP (ADR-004, secção 1): 19 MiB de memória, 2 passagens, 1 fio. */
export const PARAMETROS_ARGON2 = Object.freeze({
  /** Memória, em blocos de 1 KiB. */
  memoria: 19 * 1024,
  passagens: 2,
  fios: 1,
});

const BYTES_DO_SAL = 16;
const BYTES_DO_HASH = 32;
const VERSAO = 19; // Argon2 1.3 (0x13), a do RFC 9106.

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;
const MENSAGEM_HASH_INVALIDO = 'O hash guardado não é uma cadeia PHC Argon2id válida.';

type Argon2id = {
  memoria: number;
  passagens: number;
  fios: number;
  sal: Buffer;
  hash: Buffer;
};

/** Base64 sem o `=` no fim, como manda o formato PHC. */
function paraB64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64').replace(/=+$/, '');
}

function hashInvalido(): never {
  throw new Error(MENSAGEM_HASH_INVALIDO);
}

/** Lê um bloco em base64 do PHC, na forma canónica e com pelo menos `minimo` bytes. */
function deB64(texto: string, minimo: number): Buffer {
  const bytes = Buffer.from(texto, 'base64');
  return paraB64(bytes) === texto && bytes.length >= minimo ? bytes : hashInvalido();
}

/** Inteiro decimal sem zeros à esquerda, dentro dos limites do Argon2 (RFC 9106, secção 3.1). */
function inteiroEntre(texto: string, minimo: number, maximo: number): number {
  const valor = Number.parseInt(texto, 10);
  return /^[1-9]\d*$/.test(texto) && valor >= minimo && valor <= maximo ? valor : hashInvalido();
}

function lerPhc(valor: string): Argon2id {
  const [, m = '', t = '', p = '', sal = '', hash = ''] = PHC.exec(valor) ?? hashInvalido();
  const fios = inteiroEntre(p, 1, 2 ** 24 - 1);
  return {
    memoria: inteiroEntre(m, 8 * fios, 2 ** 32 - 1),
    passagens: inteiroEntre(t, 1, 2 ** 32 - 1),
    fios,
    sal: deB64(sal, 8),
    hash: deB64(hash, 4),
  };
}

function derivar(password: string, parametros: Omit<Argon2id, 'hash'>, bytes: number) {
  return argon2Async('argon2id', {
    message: password,
    nonce: parametros.sal,
    memory: parametros.memoria,
    passes: parametros.passagens,
    parallelism: parametros.fios,
    tagLength: bytes,
  });
}

/**
 * Calcula o hash Argon2id de uma password, com um sal novo ao acaso, e devolve a cadeia PHC para
 * guardar. A password não fica no resultado nem se consegue tirar dele.
 */
export async function calcularHash(password: string): Promise<string> {
  const sal = randomBytes(BYTES_DO_SAL);
  const { memoria, passagens, fios } = PARAMETROS_ARGON2;
  const hash = await derivar(password, { memoria, passagens, fios, sal }, BYTES_DO_HASH);
  return `$argon2id$v=${VERSAO}$m=${memoria},t=${passagens},p=${fios}$${paraB64(sal)}$${paraB64(hash)}`;
}

/**
 * Confirma uma password contra a cadeia PHC guardada, com os parâmetros dessa cadeia (também os
 * de hashes antigos). A comparação é em tempo constante. Dá erro se o valor guardado não for uma
 * cadeia PHC Argon2id válida, sem o mostrar.
 */
export async function confirmarPassword(password: string, guardado: string): Promise<boolean> {
  const esperado = lerPhc(guardado);
  const calculado = await derivar(password, esperado, esperado.hash.length);
  return timingSafeEqual(calculado, esperado.hash);
}
