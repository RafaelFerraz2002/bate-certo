// Um identificador num caminho da API (`/api/empresas/12`), lido da mesma maneira pelo guard (a
// empresa da rota, #52) e pelos controladores (`@Param('utilizadorId', IdDaRota)`).

import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';

/** Só algarismos, sem zeros à esquerda nem sinal, e até 15: cabe sempre num inteiro seguro. */
const FORMA_DO_ID = /^[1-9][0-9]{0,14}$/;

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
