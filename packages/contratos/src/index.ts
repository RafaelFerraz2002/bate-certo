// Os contratos entre a API e a web (ADR-001, secção 3): schemas Zod que validam os pedidos na API e
// alimentam o documento OpenAPI de onde se gera o `@bate-certo/api-client`.
export { pedidoInvalido, type PedidoInvalido } from './pedido-invalido.ts';
export { respostaSaude, type RespostaSaude } from './saude.ts';
export {
  CODIGOS_DE_RECUSA_DA_SESSAO,
  type CodigoDeRecusaDaSessao,
  COMPRIMENTO_MAXIMO_DA_PASSWORD,
  pedidoEntrar,
  type PedidoEntrar,
  pedidoMudarPassword,
  type PedidoMudarPassword,
  recusaDaSessao,
  type RecusaDaSessao,
  respostaSessao,
  type RespostaSessao,
} from './sessao.ts';
