// O documento OpenAPI diz o que a API aceita (#52): os pedidos de editar precisam de um campo editável, e os
// identificadores do caminho são inteiros de 1 a 15 algarismos, como o `IdDaRota` os lê.

import { describe, expect, it } from 'vitest';
import { gerarDocumentoOpenApi, gerarFicheirosDoCliente } from './documento.ts';

describe('documento OpenAPI da gestão do gabinete', () => {
  it('os pedidos de editar pedem pelo menos um campo editável, e um campo desconhecido não chega', async () => {
    const { components } = await gerarDocumentoOpenApi();
    for (const nome of ['PedidoEditarEmpresa', 'PedidoEditarUtilizador']) {
      const schema = components?.schemas?.[nome] as {
        properties: Record<string, unknown>;
        allOf?: { anyOf: { required: string[] }[] }[];
        minProperties?: number;
      };
      const campos = Object.keys(schema.properties);
      const alternativas = schema.allOf?.[0]?.anyOf ?? [];
      // O que o `anyOf` aceita: um corpo com os campos pedidos por uma das alternativas.
      const aceita = (corpo: object): boolean =>
        alternativas.some(({ required }) => required.every((c) => c in corpo));
      // O `minProperties` contava também campos desconhecidos, que a API deita fora e recusa.
      expect(schema.minProperties, nome).toBeUndefined();
      expect(aceita({}), nome).toBe(false);
      expect(aceita({ campoDesconhecido: true }), nome).toBe(false);
      for (const campo of campos) {
        expect(aceita({ [campo]: 'x', campoDesconhecido: true }), `${nome}.${campo}`).toBe(true);
      }
      expect(schema.allOf, nome).toEqual([
        { anyOf: campos.map((campo) => ({ required: [campo] })) },
      ]);
    }
  });

  it('os tipos gerados dos pedidos de editar continuam a ser objetos, e não unknown', async () => {
    const { tipos } = await gerarFicheirosDoCliente();
    for (const nome of ['PedidoEditarEmpresa', 'PedidoEditarUtilizador']) {
      const tipo = new RegExp(`${nome}: \\{[^}]*\\}([^;]*);`).exec(tipos);
      expect(tipo, nome).not.toBeNull();
      // `objeto & (unknown | …)` é o objeto; `objeto | unknown` seria `unknown`.
      expect(tipo?.[1], nome).not.toMatch(/^\s*\|/);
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
