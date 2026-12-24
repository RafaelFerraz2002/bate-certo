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
    "/api/empresas/{empresaId}/acessos/{utilizadorId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["AcessosController_dar"];
        post?: never;
        delete: operations["AcessosController_retirar"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/empresas": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["EmpresasController_listar"];
        put?: never;
        post: operations["EmpresasController_criar"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/empresas/{empresaId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["EmpresasController_ver"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["EmpresasController_editar"];
        trace?: never;
    };
    "/api/utilizadores": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["UtilizadoresController_listar"];
        put?: never;
        post: operations["UtilizadoresController_criar"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/utilizadores/{utilizadorId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["UtilizadoresController_editar"];
        trace?: never;
    };
    "/api/utilizadores/{utilizadorId}/password-temporaria": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["UtilizadoresController_definirPasswordTemporaria"];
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
            codigo: "credenciais_invalidas" | "password_atual_errada" | "password_conhecida" | "password_curta" | "password_igual" | "password_longa" | "password_so_espacos" | "password_temporaria" | "sem_acesso_a_empresa" | "sem_permissao" | "sem_sessao";
            mensagem: string;
        };
        PedidoMudarPassword: {
            passwordAtual: string;
            passwordNova: string;
        };
        RecusaDoGabinete: {
            /** @enum {string} */
            codigo: "nif_invalido" | "nif_repetido" | "nome_de_utilizador_invalido" | "nome_de_utilizador_repetido" | "password_conhecida" | "password_curta" | "password_longa" | "password_so_espacos" | "ultimo_administrador" | "utilizador_desconhecido";
            mensagem: string;
        };
        RespostaEmpresas: components["schemas"]["RespostaEmpresa"][];
        RespostaEmpresa: {
            id: number;
            nome: string;
            nif: string;
        };
        PedidoCriarEmpresa: {
            nome: string;
            nif: string;
        };
        PedidoEditarEmpresa: {
            nome?: string;
            nif?: string;
        } & (unknown | unknown);
        RespostaUtilizadores: components["schemas"]["RespostaUtilizador"][];
        RespostaUtilizador: {
            id: number;
            nome: string;
            nomeUtilizador: string;
            /** @enum {string} */
            papel: "administrador" | "colaborador";
            ativo: boolean;
            passwordTemporaria: boolean;
            empresas: number[];
        };
        PedidoCriarUtilizador: {
            nome: string;
            nomeUtilizador: string;
            /** @enum {string} */
            papel: "administrador" | "colaborador";
            password: string;
        };
        PedidoEditarUtilizador: {
            nome?: string;
            /** @enum {string} */
            papel?: "administrador" | "colaborador";
            ativo?: boolean;
        } & (unknown | unknown | unknown);
        PedidoPasswordTemporaria: {
            password: string;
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
    AcessosController_dar: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A pessoa do gabinete. */
                utilizadorId: number;
                /** @description A empresa; sem acesso a ela, 403. */
                empresaId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description A pessoa tem acesso à empresa (já o tinha, ou passou a ter; fica no registo). */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description O pedido não cumpre o contrato (campos em falta, vazios ou longos demais, um identificador que não é um número) ou o JSON está mal formado. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PedidoInvalido"];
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
            /** @description A password é temporária, a rota é só do administrador, ou a pessoa não tem acesso à empresa do caminho (a mesma resposta para uma empresa de outro gabinete ou que não existe). */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDaSessao"];
                };
            };
            /** @description A pessoa não existe no gabinete (ou é de outro gabinete). */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDoGabinete"];
                };
            };
        };
    };
    AcessosController_retirar: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A pessoa do gabinete. */
                utilizadorId: number;
                /** @description A empresa; sem acesso a ela, 403. */
                empresaId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description A pessoa deixou de ter o acesso atribuído à empresa (ou já não o tinha; se o tinha, fica no registo). Um colaborador deixa de a ver logo no pedido seguinte; um administrador continua a ver todas as empresas do gabinete, pelo papel. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description O pedido não cumpre o contrato (campos em falta, vazios ou longos demais, um identificador que não é um número) ou o JSON está mal formado. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PedidoInvalido"];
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
            /** @description A password é temporária, a rota é só do administrador, ou a pessoa não tem acesso à empresa do caminho (a mesma resposta para uma empresa de outro gabinete ou que não existe). */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDaSessao"];
                };
            };
            /** @description A pessoa não existe no gabinete (ou é de outro gabinete). */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDoGabinete"];
                };
            };
        };
    };
    EmpresasController_listar: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description As empresas que a pessoa pode ver, por ordem do nome: todas as do gabinete, para um administrador; as que lhe foram atribuídas, para um colaborador (nenhuma, se não tiver acessos). */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RespostaEmpresas"];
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
            /** @description A password é temporária, a rota é só do administrador, ou a pessoa não tem acesso à empresa do caminho (a mesma resposta para uma empresa de outro gabinete ou que não existe). */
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
    EmpresasController_criar: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PedidoCriarEmpresa"];
            };
        };
        responses: {
            /** @description Criou a empresa. Só os administradores a veem até ser atribuída a alguém. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RespostaEmpresa"];
                };
            };
            /** @description Uma recusa do gabinete: o NIF não é válido. Ou: O pedido não cumpre o contrato (campos em falta, vazios ou longos demais, um identificador que não é um número) ou o JSON está mal formado. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDoGabinete"] | components["schemas"]["PedidoInvalido"];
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
            /** @description A password é temporária, a rota é só do administrador, ou a pessoa não tem acesso à empresa do caminho (a mesma resposta para uma empresa de outro gabinete ou que não existe). */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDaSessao"];
                };
            };
            /** @description O gabinete já tem uma empresa com este NIF. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDoGabinete"];
                };
            };
        };
    };
    EmpresasController_ver: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A empresa; sem acesso a ela, 403. */
                empresaId: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description A empresa. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RespostaEmpresa"];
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
            /** @description A password é temporária, a rota é só do administrador, ou a pessoa não tem acesso à empresa do caminho (a mesma resposta para uma empresa de outro gabinete ou que não existe). */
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
    EmpresasController_editar: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A empresa; sem acesso a ela, 403. */
                empresaId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PedidoEditarEmpresa"];
            };
        };
        responses: {
            /** @description A empresa, como ficou. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RespostaEmpresa"];
                };
            };
            /** @description Uma recusa do gabinete: o NIF não é válido. Ou: O pedido não cumpre o contrato (campos em falta, vazios ou longos demais, um identificador que não é um número) ou o JSON está mal formado. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDoGabinete"] | components["schemas"]["PedidoInvalido"];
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
            /** @description A password é temporária, a rota é só do administrador, ou a pessoa não tem acesso à empresa do caminho (a mesma resposta para uma empresa de outro gabinete ou que não existe). */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDaSessao"];
                };
            };
            /** @description O gabinete já tem outra empresa com este NIF. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDoGabinete"];
                };
            };
        };
    };
    UtilizadoresController_listar: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description As pessoas do gabinete, ativas e desativadas, por ordem do nome. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RespostaUtilizadores"];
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
            /** @description A password é temporária, a rota é só do administrador, ou a pessoa não tem acesso à empresa do caminho (a mesma resposta para uma empresa de outro gabinete ou que não existe). */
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
    UtilizadoresController_criar: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PedidoCriarUtilizador"];
            };
        };
        responses: {
            /** @description Criou a pessoa, com a password temporária e sem acessos. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RespostaUtilizador"];
                };
            };
            /** @description Uma recusa do gabinete: o nome de utilizador não tem a forma certa, ou a password temporária não cumpre as regras. Ou: O pedido não cumpre o contrato (campos em falta, vazios ou longos demais, um identificador que não é um número) ou o JSON está mal formado. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDoGabinete"] | components["schemas"]["PedidoInvalido"];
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
            /** @description A password é temporária, a rota é só do administrador, ou a pessoa não tem acesso à empresa do caminho (a mesma resposta para uma empresa de outro gabinete ou que não existe). */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDaSessao"];
                };
            };
            /** @description Já existe uma pessoa com este nome de utilizador no gabinete. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDoGabinete"];
                };
            };
        };
    };
    UtilizadoresController_editar: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A pessoa do gabinete. */
                utilizadorId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PedidoEditarUtilizador"];
            };
        };
        responses: {
            /** @description A pessoa, como ficou. Desativada, as sessões dela terminaram; o histórico fica com o nome dela. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RespostaUtilizador"];
                };
            };
            /** @description O pedido não cumpre o contrato (campos em falta, vazios ou longos demais, um identificador que não é um número) ou o JSON está mal formado. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PedidoInvalido"];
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
            /** @description A password é temporária, a rota é só do administrador, ou a pessoa não tem acesso à empresa do caminho (a mesma resposta para uma empresa de outro gabinete ou que não existe). */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDaSessao"];
                };
            };
            /** @description A pessoa não existe no gabinete (ou é de outro gabinete). */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDoGabinete"];
                };
            };
            /** @description O gabinete ficava sem administrador ativo: não se tira o papel nem se desativa o último. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDoGabinete"];
                };
            };
        };
    };
    UtilizadoresController_definirPasswordTemporaria: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A pessoa do gabinete. */
                utilizadorId: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PedidoPasswordTemporaria"];
            };
        };
        responses: {
            /** @description Definiu a password temporária: a pessoa muda-a ao entrar, e as sessões dela terminaram. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Uma recusa do gabinete: a password temporária não cumpre as regras (curta, longa, só espaços ou conhecida). Ou: O pedido não cumpre o contrato (campos em falta, vazios ou longos demais, um identificador que não é um número) ou o JSON está mal formado. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDoGabinete"] | components["schemas"]["PedidoInvalido"];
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
            /** @description A password é temporária, a rota é só do administrador, ou a pessoa não tem acesso à empresa do caminho (a mesma resposta para uma empresa de outro gabinete ou que não existe). */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDaSessao"];
                };
            };
            /** @description A pessoa não existe no gabinete (ou é de outro gabinete). */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecusaDoGabinete"];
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
