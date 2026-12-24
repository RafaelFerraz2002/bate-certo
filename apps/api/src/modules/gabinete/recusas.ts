// As recusas da gestão do gabinete (#52), com o código para a web e a mensagem em português. As
// mensagens nunca repetem o que veio no pedido (o NIF, o nome, a password).

import {
  BadRequestException,
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import type { CodigoDeRecusaDoGabinete, RecusaDoGabinete } from '@bate-certo/contratos';

const MENSAGENS: Readonly<Record<CodigoDeRecusaDoGabinete, string>> = {
  nif_invalido:
    'O NIF não é válido: tem de ter nove algarismos, e o último (o dígito de controlo) tem de bater certo com os outros.',
  nif_repetido: 'O gabinete já tem uma empresa com este NIF.',
  // O nome de utilizador inválido e as quatro da password levam a mensagem das regras
  // (validarNomeDeUtilizador, validarPasswordNova); estas são as de reserva.
  nome_de_utilizador_invalido: 'O nome de utilizador não tem a forma certa.',
  nome_de_utilizador_repetido: 'Já existe um utilizador com este nome de utilizador no gabinete.',
  password_conhecida: 'A password está numa lista de passwords conhecidas.',
  password_curta: 'A password é demasiado curta.',
  password_longa: 'A password é demasiado longa.',
  password_so_espacos: 'A password não pode ter só espaços.',
  ultimo_administrador:
    'O gabinete tem de ter sempre um administrador ativo: dê primeiro o papel de administrador a outra pessoa.',
  utilizador_desconhecido: 'O utilizador não existe no gabinete.',
};

/** A exceção do Nest com a recusa como corpo: 404 a pessoa, 409 os conflitos, 400 o resto. */
function excecaoDaRecusa(dados: RecusaDoGabinete): HttpException {
  switch (dados.codigo) {
    case 'utilizador_desconhecido':
      return new NotFoundException(dados);
    case 'nif_repetido':
    case 'nome_de_utilizador_repetido':
    case 'ultimo_administrador':
      return new ConflictException(dados);
    default:
      return new BadRequestException(dados);
  }
}

/**
 * Recusa o pedido: lança a exceção do Nest com a recusa. Dentro do `doGabinete`, a transação desfaz
 * tudo o que o pedido já tinha escrito.
 */
export function recusar(codigo: CodigoDeRecusaDoGabinete, mensagem?: string): never {
  throw excecaoDaRecusa({ codigo, mensagem: mensagem ?? MENSAGENS[codigo] });
}
