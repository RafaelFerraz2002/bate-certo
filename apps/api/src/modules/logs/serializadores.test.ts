import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import { serializarErro, serializarPedido, serializarResposta } from './serializadores.ts';

// Um texto que faz as vezes dos dados de um cliente numa mensagem de erro (ADR-004, secção 4).
const SEGREDO = 'saldo 4321,09 da conta inventada';

class ErroDeLeitor extends Error {
  override readonly name = 'ErroDeLeitor';
}

describe('serializarErro', () => {
  it('guarda o tipo e o sítio, nunca a mensagem', () => {
    const resultado = serializarErro(new ErroDeLeitor(`Linha 6: ${SEGREDO}.`));
    expect(resultado.tipo).toBe('ErroDeLeitor');
    expect(resultado.sitio.length).toBeGreaterThan(0);
    expect(resultado.sitio[0]).toMatch(/^at .*serializadores\.test\.ts:\d+:\d+\)?$/);
    expect(JSON.stringify(resultado)).not.toContain('4321');
  });

  it('não guarda uma mensagem de várias linhas, mesmo com linhas parecidas com as do sítio', () => {
    const erro = new Error(`primeira\n    at ${SEGREDO} (x.ts:1:1)\núltima`);
    const resultado = serializarErro(erro);
    expect(JSON.stringify(resultado)).not.toContain('4321');
    expect(resultado.sitio.every((linha) => linha.startsWith('at '))).toBe(true);
  });

  it('não guarda as outras propriedades do erro (o pg põe dados no detail)', () => {
    const erro = Object.assign(new Error('chave duplicada'), {
      detail: `Key (nif)=(${SEGREDO}) already exists.`,
      code: '23505',
    });
    expect(Object.keys(serializarErro(erro))).toEqual(['tipo', 'sitio']);
  });

  it('segue as causas, também sem as mensagens', () => {
    const causa = new TypeError(SEGREDO);
    const erro = new Error(`Falhou: ${SEGREDO}`, { cause: causa });
    const resultado = serializarErro(erro);
    expect(resultado.tipo).toBe('Error');
    expect(resultado.causa?.tipo).toBe('TypeError');
    expect(JSON.stringify(resultado)).not.toContain('4321');
  });

  it('pára numa cadeia de causas sem fim', () => {
    const erro = new Error('a');
    erro.cause = erro;
    let profundidade = 0;
    for (let atual = serializarErro(erro).causa; atual; atual = atual.causa) profundidade++;
    expect(profundidade).toBe(4);
  });

  it('de um valor que não é um erro guarda só o tipo de JavaScript', () => {
    expect(serializarErro(SEGREDO)).toEqual({ tipo: 'string', sitio: [] });
    expect(serializarErro({ statusCode: 400, message: SEGREDO })).toEqual({
      tipo: 'object',
      sitio: [],
    });
    expect(serializarErro(null)).toEqual({ tipo: 'null', sitio: [] });
    expect(serializarErro(undefined)).toEqual({ tipo: 'undefined', sitio: [] });
  });

  it('um erro sem stack, com a mensagem vazia ou sem nome', () => {
    const semStack = new Error(SEGREDO);
    semStack.stack = undefined;
    expect(serializarErro(semStack)).toEqual({ tipo: 'Error', sitio: [] });
    expect(serializarErro(new Error('')).sitio.length).toBeGreaterThan(0);
    const semNome = new Error(SEGREDO);
    semNome.name = '';
    expect(serializarErro(semNome).tipo).toBe('Error');
  });
});

describe('serializarPedido', () => {
  it('guarda o id, o método e o caminho, sem a query nem os cabeçalhos', () => {
    const pedido = {
      id: 7,
      method: 'POST',
      originalUrl: `/api/extratos?pesquisa=${encodeURIComponent(SEGREDO)}`,
      url: '/extratos',
      headers: { cookie: 'sessao=abc', authorization: 'Bearer xyz', referer: SEGREDO },
    } as unknown as IncomingMessage;
    expect(serializarPedido(pedido)).toEqual({ id: 7, method: 'POST', url: '/api/extratos' });
  });

  it('sem o originalUrl do Express, usa o url do Node', () => {
    const pedido = { id: 1, method: 'GET', url: '/api/saude?x=1' } as unknown as IncomingMessage;
    expect(serializarPedido(pedido)).toEqual({ id: 1, method: 'GET', url: '/api/saude' });
    const semUrl = { id: 2, method: 'GET' } as unknown as IncomingMessage;
    expect(serializarPedido(semUrl).url).toBe('');
  });
});

describe('serializarResposta', () => {
  it('guarda só o código do estado', () => {
    const resposta = {
      statusCode: 201,
      getHeaders: () => ({ 'set-cookie': 'sessao=abc' }),
    } as unknown as ServerResponse;
    expect(serializarResposta(resposta)).toEqual({ statusCode: 201 });
  });
});
