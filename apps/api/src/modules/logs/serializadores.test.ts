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
      app: { router: { stack: [{ route: { path: '/api/extratos' } }] } },
      id: 7,
      method: 'POST',
      originalUrl: `/api/extratos?pesquisa=${encodeURIComponent(SEGREDO)}`,
      url: '/extratos',
      headers: { cookie: 'sessao=abc', authorization: 'Bearer xyz', referer: SEGREDO },
    } as unknown as IncomingMessage;
    expect(serializarPedido(pedido)).toEqual({ id: 7, method: 'POST', url: '/api/extratos' });
  });

  it('sem o originalUrl do Express, usa o url do Node', () => {
    const app = { router: { stack: [{ route: { path: '/api/saude' } }] } };
    const pedido = {
      id: 1,
      method: 'GET',
      url: '/api/saude?x=1',
      app,
    } as unknown as IncomingMessage;
    expect(serializarPedido(pedido)).toEqual({ id: 1, method: 'GET', url: '/api/saude' });
    const semUrl = { id: 2, method: 'GET' } as unknown as IncomingMessage;
    expect(serializarPedido(semUrl).url).toBe('');
  });
});

describe('serializarPedido: o caminho', () => {
  // As rotas registadas no Express da app (o Nest regista-as com o prefixo).
  const ROTAS = [
    '/api/saude',
    '/api/empresas/:empresa/extratos/:extrato',
    '/api/teste-dos-logs/importar',
    '/api/ficheiros/mt940/saf-t2',
  ];
  const app = { router: { stack: [{}, ...ROTAS.map((path) => ({ route: { path } }))] } };
  const caminho = (url: string) =>
    serializarPedido({ id: 1, method: 'GET', url, app } as unknown as IncomingMessage).url;

  it('guarda os nomes das rotas registadas e os identificadores numéricos', () => {
    expect(caminho('/api/empresas/12/extratos/345')).toBe('/api/empresas/12/extratos/345');
    expect(caminho('/api/teste-dos-logs/importar')).toBe('/api/teste-dos-logs/importar');
    expect(caminho('/api/ficheiros/mt940/saf-t2')).toBe('/api/ficheiros/mt940/saf-t2');
    expect(caminho('/')).toBe('/');
    expect(caminho('/api/saude/')).toBe('/api/saude/');
  });

  it('guarda os identificadores até 8 algarismos, e não com 9 (um NIF)', () => {
    expect(caminho('/api/empresas/1234')).toBe('/api/empresas/1234');
    expect(caminho('/api/empresas/12345')).toBe('/api/empresas/12345');
    expect(caminho('/api/empresas/12345678')).toBe('/api/empresas/12345678');
    expect(caminho('/api/empresas/123456780')).toBe('/api/empresas/…');
  });

  it('troca por … o que pode ser um dado: um NIF, um IBAN, um nome, um valor', () => {
    expect(caminho('/api/empresas/123456780')).toBe('/api/empresas/…');
    expect(caminho('/api/empresas/PT50000000000000000000000/extratos')).toBe(
      '/api/empresas/…/extratos',
    );
    expect(caminho('/api/empresas/pt50000000000000000000000')).toBe('/api/empresas/…');
    expect(caminho('/api/x/Empresa%20Inventada%20Lda')).toBe('/api/…/…');
    expect(caminho('/api/empresas/1234,56')).toBe('/api/empresas/…');
    expect(caminho('/api/Saude')).toBe('/api/…');
  });

  it('troca por … um nome em minúsculas com hífenes que não é de uma rota registada', () => {
    expect(caminho('/api/x/empresa-inventada')).toBe('/api/…/…');
    expect(caminho('/api/empresas/empresa-inventada/extratos')).toBe('/api/empresas/…/extratos');
  });

  it('não guarda os parâmetros das rotas como nomes', () => {
    expect(caminho('/api/empresas/:empresa')).toBe('/api/empresas/…');
  });

  it('um nome de rota só conta no seu sítio: num parâmetro, fica …', () => {
    expect(caminho('/api/empresas/saude/extratos/12')).toBe('/api/empresas/…/extratos/12');
    expect(caminho('/api/saude')).toBe('/api/saude');
    expect(caminho('/api/importar/mt940')).toBe('/api/…/…');
  });

  it('sem as rotas do Express, só ficam os identificadores', () => {
    const semRotas = (pedido: object) =>
      serializarPedido({ id: 1, method: 'GET', ...pedido } as unknown as IncomingMessage).url;
    expect(semRotas({ url: '/api/saude/12' })).toBe('/…/…/12');
    expect(semRotas({ url: '/api/saude', app: {} })).toBe('/…/…');
    expect(
      semRotas({ url: '/api/saude', app: { router: { stack: [{ route: { path: 5 } }] } } }),
    ).toBe('/…/…');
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
