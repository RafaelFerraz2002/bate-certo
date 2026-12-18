// O nome de utilizador (#166): letras minúsculas sem acentos, algarismos, pontos e hífenes, de 3 a
// 32 caracteres ⚠️ (decidido com o dono a 2026-12-12). A base de dados confere a mesma forma (a
// verificação `utilizador_nome_utilizador_forma`) e a unicidade no gabinete.

/** A forma do nome de utilizador; a da base de dados é a mesma. */
export const FORMA_DO_NOME_DE_UTILIZADOR = /^[a-z0-9.-]{3,32}$/;

export type ValidacaoNomeDeUtilizador = { valido: true } | { valido: false; mensagem: string };

/**
 * Diz se o nome de utilizador tem a forma certa. Não corta espaços nem passa a minúsculas: o nome
 * guarda-se como vem. A mensagem, em português, não repete o nome.
 */
export function validarNomeDeUtilizador(nome: string): ValidacaoNomeDeUtilizador {
  if (FORMA_DO_NOME_DE_UTILIZADOR.test(nome)) return { valido: true };
  return {
    valido: false,
    mensagem:
      'O nome de utilizador só pode ter letras minúsculas sem acentos, algarismos, pontos e hífenes, de 3 a 32 caracteres.',
  };
}
