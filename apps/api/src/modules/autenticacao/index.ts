// Autenticação (ADR-004, secção 1): as passwords (#165), o formato do nome de utilizador (#166) e o
// login com as sessões e o guard global (#51).
export { AutenticacaoModule } from './autenticacao.module.ts';
export { calcularHash, confirmarPassword } from './passwords/hash.ts';
export {
  COMPRIMENTO_MINIMO,
  type ValidacaoPassword,
  validarPasswordNova,
} from './passwords/regras.ts';
export { ComPasswordTemporaria, Publica, SessaoAtual } from './sessoes/guarda-da-sessao.ts';
export type { SessaoDoPedido } from './sessoes/servico-de-sessoes.ts';
export {
  FORMA_DO_NOME_DE_UTILIZADOR,
  type ValidacaoNomeDeUtilizador,
  validarNomeDeUtilizador,
} from './utilizadores/nome-de-utilizador.ts';
