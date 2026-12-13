// O documento OpenAPI da API (ADR-001, secção 3; #163). O @nestjs/swagger 12 converte os schemas
// Zod de @bate-certo/contratos (Standard JSON Schema) nos schemas do documento. Daqui gera-se o
// @bate-certo/api-client.

import { SwaggerModule, DocumentBuilder, type OpenAPIObject } from '@nestjs/swagger';
import openapiTS, { astToString } from 'openapi-typescript';
import { criarApp } from '../app.ts';

// Para montar a app basta uma configuração válida: o pool do PostgreSQL só liga no primeiro pedido,
// e o gerador não faz nenhum. Com o nível `silent`, os logs não abrem nenhum ficheiro.
const CONFIGURACAO_SO_PARA_O_DOCUMENTO = {
  baseDeDados: 'postgres://localhost:5432/bate_certo_sem_ligacao',
  porta: 0,
  endereco: '127.0.0.1',
  logs: { nivel: 'silent', ficheiro: 'nao-se-escreve.log' },
} as const;

export async function gerarDocumentoOpenApi(): Promise<OpenAPIObject> {
  const app = await criarApp(CONFIGURACAO_SO_PARA_O_DOCUMENTO);
  try {
    const descricao = new DocumentBuilder()
      .setTitle('Bate Certo')
      .setDescription('API do Bate Certo: conciliações contabilísticas.')
      .setVersion('0.0.0')
      .build();
    return SwaggerModule.createDocument(app, descricao);
  } finally {
    await app.close();
  }
}

const CABECALHO_DOS_TIPOS =
  '// Gerado a partir de packages/api-client/openapi.json. Não editar à mão: corre\n' +
  '// `pnpm --filter @bate-certo/api gerar-api-client`.\n\n';

/** Os ficheiros do @bate-certo/api-client: o documento (JSON) e os tipos TypeScript gerados dele. */
export async function gerarFicheirosDoCliente(): Promise<{ documento: string; tipos: string }> {
  const documento = await gerarDocumentoOpenApi();
  const ast = await openapiTS(documento as Parameters<typeof openapiTS>[0]);
  return {
    documento: `${JSON.stringify(documento, null, 2)}\n`,
    // O TypeScript escreve com as quebras de linha do sistema (CRLF no Windows): fica sempre LF.
    tipos: CABECALHO_DOS_TIPOS + astToString(ast).replaceAll('\r\n', '\n'),
  };
}
