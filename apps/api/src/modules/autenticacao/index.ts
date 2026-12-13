// Autenticação (ADR-004, secção 1). Por agora, só as passwords (#165); o login e as sessões vêm
// no #51.
export { calcularHash, confirmarPassword } from './passwords/hash.ts';
export {
  COMPRIMENTO_MINIMO,
  type ValidacaoPassword,
  validarPasswordNova,
} from './passwords/regras.ts';
