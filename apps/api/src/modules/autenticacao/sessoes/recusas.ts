// As recusas da sessão (#51), com o código para a web e a mensagem em português. As mensagens nunca
// repetem o nome de utilizador nem a password, e a de entrar é a mesma para uma conta que não existe,
// desativada, à espera ou com a password errada: não revela que contas há.

import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import type { CodigoDeRecusaDaSessao, RecusaDaSessao } from '@bate-certo/contratos';

const ESPERA =
  'Depois de várias tentativas falhadas, a conta espera um pouco antes de aceitar outra.';

const MENSAGENS: Readonly<Record<CodigoDeRecusaDaSessao, string>> = {
  credenciais_invalidas: `Não foi possível entrar: o nome de utilizador ou a password não estão certos. ${ESPERA}`,
  password_atual_errada: `A password atual não está certa. ${ESPERA}`,
  // As quatro seguintes levam a mensagem das regras da password (validarPasswordNova).
  password_conhecida: 'A password nova está numa lista de passwords conhecidas.',
  password_curta: 'A password nova é demasiado curta.',
  password_longa: 'A password nova é demasiado longa.',
  password_so_espacos: 'A password nova não pode ter só espaços.',
  password_igual: 'A password nova tem de ser diferente da atual.',
  password_temporaria: 'A password é temporária: mude-a antes de continuar.',
  // Não diz se a empresa existe: uma de outro gabinete, ou que não existe, dá a mesma resposta.
  sem_acesso_a_empresa: 'Não tem acesso a esta empresa.',
  sem_permissao: 'Só um administrador do gabinete pode fazer isto.',
  sem_sessao: 'A sessão acabou ou não existe: entre outra vez na app.',
};

export function recusa(codigo: CodigoDeRecusaDaSessao, mensagem?: string): RecusaDaSessao {
  return { codigo, mensagem: mensagem ?? MENSAGENS[codigo] };
}

/** A exceção do Nest com a recusa como corpo: 401 sem sessão, 403 sem permissão, 400 o resto. */
export function excecaoDaRecusa(dados: RecusaDaSessao): HttpException {
  switch (dados.codigo) {
    case 'credenciais_invalidas':
    case 'sem_sessao':
      return new UnauthorizedException(dados);
    case 'password_atual_errada':
    case 'password_temporaria':
    case 'sem_acesso_a_empresa':
    case 'sem_permissao':
      return new ForbiddenException(dados);
    default:
      return new BadRequestException(dados);
  }
}
