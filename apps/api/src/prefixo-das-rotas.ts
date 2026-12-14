// O prefixo de todas as rotas da API (ADR-001): o resto do servidor fica para a web. Num ficheiro
// sem dependências, para o app.ts e o módulo da web (#164) o usarem sem um import circular.
export const PREFIXO_DAS_ROTAS = 'api';
