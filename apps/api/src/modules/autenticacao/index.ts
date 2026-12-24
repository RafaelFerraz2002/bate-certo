// Autenticação (ADR-004, secção 1): as passwords (#165), o formato do nome de utilizador (#166), o
// login com as sessões e o guard global (#51), e a primeira barreira da separação por empresa no
// guard (#52; ADR-003, secção 4).
export { ApiIdDaRota, IdDaRota } from './acessos/id-da-rota.ts';
export { AutenticacaoModule } from './autenticacao.module.ts';
export { calcularHash, confirmarPassword } from './passwords/hash.ts';
export {
  codigoDaRegra,
  COMPRIMENTO_MINIMO,
  type ValidacaoPassword,
  validarPasswordNova,
} from './passwords/regras.ts';
export { ApiDoGuard } from './sessoes/documentacao-do-guard.ts';
export {
  ComPasswordTemporaria,
  EmpresaDaRota,
  EmpresasDoPedido,
  PARAMETRO_DA_EMPRESA,
  Publica,
  recusarSemAcessoAEmpresa,
  recusarSemPermissao,
  RotaDeEmpresa,
  SessaoAtual,
  SoAdministrador,
} from './sessoes/guarda-da-sessao.ts';
export type { SessaoDoPedido } from './sessoes/servico-de-sessoes.ts';
export {
  FORMA_DO_NOME_DE_UTILIZADOR,
  type ValidacaoNomeDeUtilizador,
  validarNomeDeUtilizador,
} from './utilizadores/nome-de-utilizador.ts';
