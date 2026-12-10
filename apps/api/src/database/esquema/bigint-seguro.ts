import type { ColumnBaseConfig, ColumnBuilderBaseConfig } from 'drizzle-orm';
import {
  PgBigInt53,
  PgBigInt53Builder,
  type PgBigInt53BuilderInitial,
  type PgTable,
} from 'drizzle-orm/pg-core';
import { lerInt8 } from '../tipos-pg.ts';

/** Confirma que o valor é um inteiro seguro (`RangeError` se não for). */
export function exigirInteiroSeguro(valor: number): number {
  if (!Number.isSafeInteger(valor)) {
    throw new RangeError(`bigint fora dos inteiros seguros: ${String(valor)}`);
  }
  return valor;
}

type ColunaBigint = ColumnBaseConfig<'number', 'PgBigInt53'>;

class PgBigintSeguro extends PgBigInt53<ColunaBigint> {
  override mapFromDriverValue(valor: number | string): number {
    return typeof valor === 'number' ? exigirInteiroSeguro(valor) : lerInt8(valor);
  }

  override mapToDriverValue(valor: number): number {
    return exigirInteiroSeguro(valor);
  }
}

class PgBigintSeguroBuilder<
  T extends ColumnBuilderBaseConfig<'number', 'PgBigInt53'>,
> extends PgBigInt53Builder<T> {
  // O `build` do Drizzle está marcado `@internal` (não aparece nos tipos): é ele que cria a coluna
  // da tabela a partir do construtor. Aqui cria a coluna segura em vez da `PgBigInt53`.
  build(tabela: PgTable): PgBigintSeguro {
    return new PgBigintSeguro(tabela, this.config);
  }
}

// A configuração de tipos que o `bigint(nome, { mode: 'number' })` do Drizzle dá à coluna.
interface ConfigBigint<TNome extends string> {
  name: TNome;
  dataType: 'number';
  columnType: 'PgBigInt53';
  data: number;
  driverParam: number | string;
  enumValues: undefined;
}

/**
 * Uma coluna `bigint` lida e escrita como `number`, com `RangeError` fora dos inteiros seguros (o
 * `bigint(..., { mode: 'number' })` do Drizzle faz `Number(valor)` e perde algarismos em silêncio).
 * Na base de dados é um `bigint` como outro qualquer, com identidade se se pedir.
 */
export function bigintSeguro<TNome extends string>(nome: TNome): PgBigInt53BuilderInitial<TNome> {
  return new PgBigintSeguroBuilder<ConfigBigint<TNome>>(nome);
}
