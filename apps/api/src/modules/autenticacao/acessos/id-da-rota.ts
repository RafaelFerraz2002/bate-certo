// Um identificador num caminho da API (`/api/empresas/12`), lido da mesma maneira pelo guard (a
// empresa da rota, #52) e pelos controladores (`@Param('utilizadorId', IdDaRota)`).

import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';
import { ApiParam } from '@nestjs/swagger';

/** Só algarismos, sem zeros à esquerda nem sinal, e até 15: cabe sempre num inteiro seguro. */
const FORMA_DO_ID = /^[1-9][0-9]{0,14}$/;

/** O maior identificador que se aceita no caminho (15 algarismos). */
const MAIOR_ID = 999_999_999_999_999;

/** O parâmetro `nome` do caminho no documento OpenAPI: um inteiro de 1 a 15 algarismos. */
export const ApiIdDaRota = (nome: string, descricao: string): MethodDecorator & ClassDecorator =>
  ApiParam({
    name: nome,
    description: descricao,
    schema: { type: 'integer', minimum: 1, maximum: MAIOR_ID },
  });

/** O identificador do texto, ou `undefined` se não tiver a forma de um. */
export function lerIdDaRota(texto: unknown): number | undefined {
  return typeof texto === 'string' && FORMA_DO_ID.test(texto)
    ? Number.parseInt(texto, 10)
    : undefined;
}

/** O parâmetro do caminho como identificador; sem a forma de um, 400 com o corpo do Nest. */
@Injectable()
export class IdDaRota implements PipeTransform<unknown, number> {
  transform(valor: unknown): number {
    const id = lerIdDaRota(valor);
    if (id === undefined) {
      throw new BadRequestException(['O identificador no caminho tem de ser um número inteiro.']);
    }
    return id;
  }
}
