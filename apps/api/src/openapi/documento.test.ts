// O documento OpenAPI diz o que a API aceita (#52): os pedidos de editar precisam de um campo, e os
// identificadores do caminho são inteiros de 1 a 15 algarismos, como o `IdDaRota` os lê.

import { describe, expect, it } from 'vitest';
import { gerarDocumentoOpenApi } from './documento.ts';

describe('documento OpenAPI da gestão do gabinete', () => {
  it('os pedidos de editar pedem pelo menos um campo', async () => {
    const { components } = await gerarDocumentoOpenApi();
    for (const nome of ['PedidoEditarEmpresa', 'PedidoEditarUtilizador']) {
      expect(components?.schemas?.[nome], nome).toMatchObject({ minProperties: 1 });
    }
  });

  it('o empresaId e o utilizadorId do caminho são inteiros de 1 a 15 algarismos', async () => {
    const { paths } = await gerarDocumentoOpenApi();
    const parametros = Object.values(paths)
      .flatMap((caminho) => Object.values(caminho as Record<string, { parameters?: unknown[] }>))
      .flatMap((operacao) => operacao.parameters ?? [])
      .filter((p): p is { name: string; schema: unknown } =>
        ['empresaId', 'utilizadorId'].includes((p as { name?: string }).name ?? ''),
      );
    expect(parametros.length).toBeGreaterThanOrEqual(8);
    for (const { name, schema } of parametros) {
      expect(schema, name).toEqual({ type: 'integer', minimum: 1, maximum: 999_999_999_999_999 });
    }
  });
});
