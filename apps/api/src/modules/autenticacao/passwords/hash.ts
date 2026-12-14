// Hash das passwords (ADR-004, secção 1; #165). Argon2id com o `crypto.argon2` do próprio Node 24
// (desde a 24.7, ainda experimental ⚠️), sem dependência nativa no Windows. Fica atrás destas duas
// funções para se poder trocar por outra biblioteca (por exemplo, `@node-rs/argon2`) sem mexer no
// resto da app.
//
// Guarda-se a cadeia PHC (`$argon2id$v=19$m=19456,t=2,p=1$<sal>$<hash>`): leva os parâmetros com
// que foi calculada, para se poderem subir mais tarde e continuar a confirmar as passwords antigas.
// A password entra na forma NFKC (`normalizarPassword`).

import * as nodeCrypto from 'node:crypto';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

import { normalizarPassword } from './normalizar.ts';

// O `engines` do package.json pede o Node 24.7 ou mais recente (#165), mas o Node não o confere
// ao arrancar: num Node mais antigo, sem o argon2, lê-se do namespace (um import com nome falharia
// antes deste código) e para-se o arranque com uma mensagem clara.
if (!('argon2' in nodeCrypto) || typeof nodeCrypto.argon2 !== 'function') {
  throw new Error('As passwords precisam do crypto.argon2, que só existe a partir do Node 24.7.');
}
const argon2Async = promisify(nodeCrypto.argon2);

/** Os mínimos da OWASP (ADR-004, secção 1): 19 MiB de memória, 2 passagens, 1 fio. */
const PARAMETROS_ARGON2 = Object.freeze({
  /** Memória, em blocos de 1 KiB. */
  memoria: 19 * 1024,
  passagens: 2,
  fios: 1,
});

const BYTES_DO_SAL = 16;
const BYTES_DO_HASH = 32;

type Limites = { minimo: number; maximo: number };

/**
 * Os limites de um hash guardado. Os mínimos são os do Argon2 (RFC 9106, secção 3.1). Os máximos
 * são de defesa ⚠️: um valor adulterado na base de dados (por exemplo, 2^32 passagens) prenderia a
 * API; ficam muito acima dos parâmetros de hoje, para se poderem subir.
 */
const LIMITES_DO_HASH_GUARDADO = Object.freeze({
  memoriaMaxima: 1024 * 1024, // 1 GiB; o mínimo é de 8 blocos por fio
  passagens: { minimo: 1, maximo: 10 },
  fios: { minimo: 1, maximo: 16 },
  bytesDoSal: { minimo: 8, maximo: 64 },
  bytesDoHash: { minimo: 16, maximo: 64 },
} satisfies Record<string, Limites | number>);

// `v=19` é o Argon2 1.3 (0x13), o do RFC 9106. Os números são decimais sem zeros à esquerda.
const PHC =
  /^\$argon2id\$v=19\$m=([1-9]\d*),t=([1-9]\d*),p=([1-9]\d*)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;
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

function dentro(valor: number, { minimo, maximo }: Limites): boolean {
  return valor >= minimo && valor <= maximo;
}

/** Lê um bloco em base64 do PHC, na forma canónica e com o tamanho dentro dos limites. */
function deB64(texto: string, limites: Limites): Buffer {
  const bytes = Buffer.from(texto, 'base64');
  return paraB64(bytes) === texto && dentro(bytes.length, limites) ? bytes : hashInvalido();
}

function inteiroEntre(texto: string, limites: Limites): number {
  const valor = Number.parseInt(texto, 10);
  return dentro(valor, limites) ? valor : hashInvalido();
}

function lerPhc(valor: string): Argon2id {
  const [, m = '', t = '', p = '', sal = '', hash = ''] = PHC.exec(valor) ?? hashInvalido();
  const limites = LIMITES_DO_HASH_GUARDADO;
  const fios = inteiroEntre(p, limites.fios);
  return {
    memoria: inteiroEntre(m, { minimo: 8 * fios, maximo: limites.memoriaMaxima }),
    passagens: inteiroEntre(t, limites.passagens),
    fios,
    sal: deB64(sal, limites.bytesDoSal),
    hash: deB64(hash, limites.bytesDoHash),
  };
}

function derivar(password: string, parametros: Omit<Argon2id, 'hash'>, bytes: number) {
  return argon2Async('argon2id', {
    message: normalizarPassword(password),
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
  const hash = await derivar(password, { ...PARAMETROS_ARGON2, sal }, BYTES_DO_HASH);
  return `$argon2id$v=19$m=${memoria},t=${passagens},p=${fios}$${paraB64(sal)}$${paraB64(hash)}`;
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
