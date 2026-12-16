// Os erros da demonstração ao gabinete (#189): um código estável do contrato e uma mensagem para
// mostrar. As mensagens dizem o ficheiro e o que falhou, sem citar o conteúdo (ADR-004).

import { BadRequestException } from '@nestjs/common';
import type { ErroDaDemonstracao } from '@bate-certo/contratos';

/** Um pedido que não se pode reconciliar, com o código do contrato. */
export class ErroDemonstracao extends Error {
  override readonly name = 'ErroDemonstracao';

  constructor(
    readonly codigo: ErroDaDemonstracao['codigo'],
    mensagem: string,
  ) {
    super(mensagem);
  }

  /** O erro como resposta HTTP 400, com o corpo do contrato. */
  paraHttp(): BadRequestException {
    const corpo: ErroDaDemonstracao = { codigo: this.codigo, mensagem: this.message };
    return new BadRequestException(corpo);
  }
}

/** A mensagem de um erro de uma biblioteca, sem o nome da classe. */
export const mensagemDe = (erro: unknown): string =>
  erro instanceof Error ? erro.message : String(erro);
