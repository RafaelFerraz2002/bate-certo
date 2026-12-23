// Gerado a partir de packages/api-client/openapi.json. Não editar à mão: corre
// `pnpm --filter @bate-certo/api gerar-api-client`.

export interface paths {
    "/api/sessao": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SessaoController_quemSou"];
        put?: never;
        post: operations["SessaoController_entrar"];
        delete: operations["SessaoController_sair"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/sessao/password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SessaoController_mudarPassword"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/saude": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SaudeController_ver"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        PedidoEntrar: {
            nomeUtilizador: string;
            password: string;
        };
        RespostaSessao: {
            utilizador: {
                id: number;
                nome: string;
                nomeUtilizador: string;
                /** @enum {string} */
                papel: "administrador" | "colaborador";
            };
            passwordTemporaria: boolean;
        };
        PedidoInvalido: {
            /** @enum {number} */
            statusCode: 400;
            message: string[];
            error: string;
        };
        RecusaDaSessao: {
            /** @enum {string} */
            codigo: "credenciais_invalidas" | "password_atual_errada" | "password_conhecida" | "password_curta" | "password_igual" | "password_longa" | "password_so_espacos" | "password_temporaria" | "sem_sessao";
            mensagem: string;
        };
        PedidoMudarPassword: {
            passwordAtual: string;
            passwordNova: string;
        };
        RespostaSaude: {
            /** @enum {string} */
            estado: "ok";
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    SessaoController_quemSou: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description A pessoa da sessão. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RespostaSessao"];
                };
            };
            /** @description Sem uma sessão válida. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDaSessao"];
                };
            };
        };
    };
    SessaoController_entrar: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PedidoEntrar"];
            };
        };
        responses: {
            /** @description Entrou: o cookie da sessão vem no Set-Cookie. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RespostaSessao"];
                };
            };
            /** @description O pedido não cumpre o contrato (campos em falta, vazios ou longos demais) ou o JSON está mal formado. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PedidoInvalido"];
                };
            };
            /** @description Não entrou. A mesma resposta para uma conta que não existe, desativada, à espera depois de falhas ou com a password errada. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDaSessao"];
                };
            };
        };
    };
    SessaoController_sair: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Saiu: a sessão terminou no servidor. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Sem uma sessão válida. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDaSessao"];
                };
            };
        };
    };
    SessaoController_mudarPassword: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PedidoMudarPassword"];
            };
        };
        responses: {
            /** @description Mudou a password; as outras sessões da pessoa terminaram. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Uma recusa da sessão: a password nova não cumpre as regras ou é igual à atual. Ou: O pedido não cumpre o contrato (campos em falta, vazios ou longos demais) ou o JSON está mal formado. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDaSessao"] | components["schemas"]["PedidoInvalido"];
                };
            };
            /** @description Sem uma sessão válida. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDaSessao"];
                };
            };
            /** @description A password atual não está certa (ou a conta está à espera depois de falhas). */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDaSessao"];
                };
            };
        };
    };
    SaudeController_ver: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description O servidor está a responder. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RespostaSaude"];
                };
            };
        };
    };
}
