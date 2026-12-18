// Autenticação (ADR-004, secção 1). Por agora, as passwords (#165) e o formato do nome de
// utilizador (#166); o login e as sessões vêm no #51.
export { calcularHash, confirmarPassword } from './passwords/hash.ts';
export {
  COMPRIMENTO_MINIMO,
  type ValidacaoPassword,
  validarPasswordNova,
} from './passwords/regras.ts';
export {
  FORMA_DO_NOME_DE_UTILIZADOR,
  type ValidacaoNomeDeUtilizador,
  validarNomeDeUtilizador,
} from './utilizadores/nome-de-utilizador.ts';
