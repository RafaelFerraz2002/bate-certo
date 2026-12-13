// A base de dados por injeção de dependências (#163): o módulo dá a `BaseDeDados` do #49 com o
// token BASE_DE_DADOS e fecha as ligações quando a app pára.

import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { sql } from 'drizzle-orm';
import { describe, expect, inject, it } from 'vitest';
import type { BaseDeDados } from './base-de-dados.ts';
import { BASE_DE_DADOS, BaseDeDadosModule } from './base-de-dados.module.ts';

describe('BaseDeDadosModule', () => {
  it('dá a BaseDeDados por injeção e fecha-a quando a app pára', async () => {
    const contexto = await NestFactory.createApplicationContext(
      BaseDeDadosModule.com(inject('pgApp')),
      { logger: false },
    );
    const base = contexto.get<BaseDeDados>(BASE_DE_DADOS);

    const linhas = await base.comEmpresas([1], (tx) => tx.execute(sql`select 1 as um`));
    expect(linhas.rows).toEqual([{ um: 1 }]);

    await contexto.close();
    await expect(base.comEmpresas([1], () => Promise.resolve())).rejects.toThrow();
  });
});
