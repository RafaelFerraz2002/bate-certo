import { describe, expect, it } from 'vitest';
import { loggerDeTeste } from './logger-de-teste.ts';
import { CAMPOS_COM_DADOS } from './opcoes.ts';

const SEGREDO = 'conta inventada 4321,09';

describe('opcoesDoPinoHttp: redact', () => {
  it('apaga os campos com dados até quatro níveis, e deixa os identificadores', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.info(
      {
        nif: SEGREDO,
        empresa: { id: 12, nif: SEGREDO, nome: SEGREDO },
        importacao: { id: 345, extrato: { conta: { iban: SEGREDO } } },
        movimentos: [{ valor: SEGREDO, descritivo: SEGREDO }],
      },
      'importação recebida',
    );
    const [linha] = linhas;
    expect(JSON.stringify(linha)).not.toContain('4321');
    expect(linha).toMatchObject({
      nif: '[apagado]',
      empresa: { id: 12, nif: '[apagado]', nome: '[apagado]' },
      importacao: { id: 345, extrato: { conta: { iban: '[apagado]' } } },
      msg: 'importação recebida',
    });
  });

  it('apaga também no 5.º nível (o LoggerDoNest acrescenta um, `objeto`)', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.info({ objeto: { importacao: { extrato: { conta: { iban: SEGREDO } } } } });
    expect(JSON.stringify(linhas[0])).not.toContain('4321');
  });

  it('apaga cada um dos campos conhecidos', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.info({ objeto: Object.fromEntries(CAMPOS_COM_DADOS.map((campo) => [campo, SEGREDO])) });
    expect(JSON.stringify(linhas[0])).not.toContain('4321');
  });

  it('apaga os cabeçalhos cookie, authorization e set-cookie, se alguém os registar', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.info({
      headers: { cookie: SEGREDO, authorization: SEGREDO, 'content-type': 'application/json' },
      resposta: { headers: { 'set-cookie': SEGREDO } },
    });
    expect(JSON.stringify(linhas[0])).not.toContain('4321');
    expect(linhas[0]).toMatchObject({ headers: { 'content-type': 'application/json' } });
  });
});

describe('opcoesDoPinoHttp: erros', () => {
  it('um erro passado sozinho fica com o tipo como mensagem, e não com a mensagem dele', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.error(new RangeError(SEGREDO));
    expect(JSON.stringify(linhas[0])).not.toContain('4321');
    expect(linhas[0]).toMatchObject({ msg: 'RangeError', err: { tipo: 'RangeError' } });
  });

  it('um erro com uma mensagem nossa fica com a nossa', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.warn(new Error(SEGREDO), 'a importação falhou');
    expect(JSON.stringify(linhas[0])).not.toContain('4321');
    expect(linhas[0]).toMatchObject({ msg: 'a importação falhou', err: { tipo: 'Error' } });
  });

  it('um erro dentro de { err } passa pelo mesmo serializador', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.error({ err: new TypeError(SEGREDO), empresa: { id: 12 } }, 'falhou');
    expect(JSON.stringify(linhas[0])).not.toContain('4321');
    expect(linhas[0]).toMatchObject({ err: { tipo: 'TypeError' }, empresa: { id: 12 } });
  });
});

describe('opcoesDoPinoHttp: erros sem mensagem nossa e erros noutros campos', () => {
  it('{ err } sem mensagem fica com o tipo como mensagem (o pino usava a do erro)', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.error({ err: new TypeError(SEGREDO), empresa: { id: 12 } });
    expect(JSON.stringify(linhas[0])).not.toContain('4321');
    expect(linhas[0]).toMatchObject({ msg: 'TypeError', err: { tipo: 'TypeError' } });
  });

  it('um erro noutro campo, a qualquer profundidade, fica só com o tipo e o sítio', () => {
    const { logger, linhas } = loggerDeTeste();
    // Como os erros do pg e do drizzle: a mensagem, o detail e os params têm os dados.
    const daBase = Object.assign(new Error(SEGREDO), { detail: SEGREDO, params: [SEGREDO] });
    logger.error({ erro: daBase, pedido: { passos: [{ falha: new RangeError(SEGREDO) }] } }, 'x');
    expect(JSON.stringify(linhas[0])).not.toContain('4321');
    expect(linhas[0]).toMatchObject({
      erro: { tipo: 'Error' },
      pedido: { passos: [{ falha: { tipo: 'RangeError' } }] },
    });
  });

  it('{ err } ou um erro com a mensagem undefined também fica com o tipo como mensagem', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.error(new RangeError(SEGREDO), undefined);
    logger.error({ err: new TypeError(SEGREDO) }, undefined);
    expect(JSON.stringify(linhas)).not.toContain('4321');
    expect(linhas.map(({ msg }) => msg)).toEqual(['RangeError', 'TypeError']);
  });

  it('depois do 5.º nível, os objetos e as listas apagam-se (o redact não chega lá)', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.info({
      objeto: { importacao: { extrato: { conta: { titular: { nif: SEGREDO } } } } },
      a: { b: { c: { d: { lista: [SEGREDO], id: 7 } } } },
    });
    expect(JSON.stringify(linhas[0])).not.toContain('4321');
    expect(linhas[0]).toMatchObject({
      objeto: { importacao: { extrato: { conta: { titular: '[apagado]' } } } },
      a: { b: { c: { d: { lista: '[apagado]', id: 7 } } } },
    });
  });

  it('não mexe no que não é um erro nem nos objetos que não são simples', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.info({ empresa: { id: 12 }, ids: [1, 2], quando: new Date(0) }, 'ok');
    expect(linhas[0]).toMatchObject({
      empresa: { id: 12 },
      ids: [1, 2],
      quando: '1970-01-01T00:00:00.000Z',
    });
  });

  it('apaga as instâncias de classes que não conhece, com o que tiverem dentro', () => {
    class Importacao {
      constructor(
        readonly id: number,
        readonly falha: Error,
      ) {}
    }
    // Um erro com campos seus: dentro de uma instância, não passava pelo tipo e sítio.
    const falha = Object.assign(new Error(SEGREDO), { consulta: SEGREDO });
    const { logger, linhas } = loggerDeTeste();
    logger.error(
      {
        importacao: new Importacao(345, falha),
        conteudo2: Buffer.from(SEGREDO),
        mapa: new Map([['a', SEGREDO]]),
        empresa: { id: 12 },
      },
      'a importação falhou',
    );
    expect(JSON.stringify(linhas[0])).not.toContain('4321');
    expect(linhas[0]).toMatchObject({
      importacao: '[apagado]',
      conteudo2: '[apagado]',
      mapa: '[apagado]',
      empresa: { id: 12 },
    });
  });

  it('deixa o req e o res para os seus serializadores', () => {
    const { logger, linhas } = loggerDeTeste();
    const resposta = Object.assign(Object.create({}) as object, { statusCode: 204 });
    const pedido = Object.assign(Object.create({}) as object, { id: 3, method: 'GET', url: '/x' });
    logger.info({ req: pedido, res: resposta }, 'respondido');
    expect(linhas[0]).toMatchObject({
      req: { id: 3, method: 'GET', url: '/…' },
      res: { statusCode: 204 },
    });
  });
});

describe('opcoesDoPinoHttp: nível e formato', () => {
  it('não escreve abaixo do nível pedido', () => {
    const { logger, linhas } = loggerDeTeste('warn');
    logger.info('não aparece');
    logger.warn('aparece');
    expect(linhas.map((linha) => linha['msg'])).toEqual(['aparece']);
  });

  it('com o nível silent não escreve nada', () => {
    const { logger, linhas } = loggerDeTeste('silent');
    logger.fatal('nada');
    expect(linhas).toEqual([]);
  });

  it('escreve a hora em ISO 8601, para se ler no servidor', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.info('olá');
    expect(linhas[0]?.['time']).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});
