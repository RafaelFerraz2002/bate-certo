// Como o `pg` lê os tipos do PostgreSQL nesta base de dados (desenho do #49, 4.6). Vai para a
// `Pool` (opção `types`), e não para o `types.setTypeParser` global: não muda a leitura de outras
// ligações no mesmo processo.

import pg from 'pg';
import type { CustomTypesConfig } from 'pg';

// O OID do `int8` (`bigint`) no catálogo do PostgreSQL.
const INT8 = pg.types.builtins.INT8;

// Um `int8` vem do PostgreSQL como texto: um sinal opcional e algarismos.
const FORMA_INT8 = /^-?[0-9]+$/;

/**
 * Lê um `int8` como `number`. Lança `RangeError` se o valor sair do limite seguro dos inteiros
 * (ADR-001, secção 2, ponto 5): aí o `number` já não o guarda sem perder algarismos.
 */
export function lerInt8(texto: string): number {
  const valor = Number.parseInt(texto, 10);
  if (!FORMA_INT8.test(texto) || !Number.isSafeInteger(valor)) {
    throw new RangeError(`int8 fora do limite seguro dos inteiros: ${texto}`);
  }
  return valor;
}

// O `getTypeParser` do `pg-types` está declarado a devolver `any`; aqui diz-se o que ele devolve.
type Leitor = (valor: string) => unknown;

/** Os leitores de tipos da `Pool`: o `int8` com `lerInt8`, o resto como o `pg` o lê por omissão. */
const lerTipo: CustomTypesConfig['getTypeParser'] = (oid, formato): Leitor =>
  oid === INT8 && formato !== 'binary' ? lerInt8 : (pg.types.getTypeParser(oid, formato) as Leitor);

export const TIPOS_PG: CustomTypesConfig = { getTypeParser: lerTipo };
