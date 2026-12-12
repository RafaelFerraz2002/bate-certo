// Os contratos entre a API e a web (ADR-001, secção 3): schemas Zod que validam os pedidos na API e
// alimentam o documento OpenAPI de onde se gera o `@bate-certo/api-client`.
export { respostaSaude, type RespostaSaude } from './saude.ts';
