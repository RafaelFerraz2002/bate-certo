import { pinoHttp } from 'pino-http';
import { describe, expect, it } from 'vitest';
import { LoggerDoNest } from './logger-do-nest.ts';
import { opcoesDoPinoHttp } from './opcoes.ts';

const SEGREDO = 'conta inventada 4321,09';

function loggerDeTeste() {
  const linhas: Record<string, unknown>[] = [];
  const destino = {
    write: (linha: string) => linhas.push(JSON.parse(linha) as Record<string, unknown>),
  };
  const pino = pinoHttp(opcoesDoPinoHttp('trace'), destino).logger;
  return { logger: new LoggerDoNest(pino), linhas };
}

describe('LoggerDoNest', () => {
  it('passa cada nível do Nest para o do pino, com o contexto', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.fatal('f', 'Contexto');
    logger.error('e', 'Contexto');
    logger.warn('w', 'Contexto');
    logger.log('i', 'Contexto');
    logger.debug('d', 'Contexto');
    logger.verbose('t', 'Contexto');
    expect(linhas.map(({ level, msg, context }) => [level, msg, context])).toEqual([
      [60, 'f', 'Contexto'],
      [50, 'e', 'Contexto'],
      [40, 'w', 'Contexto'],
      [30, 'i', 'Contexto'],
      [20, 'd', 'Contexto'],
      [10, 't', 'Contexto'],
    ]);
  });

  it('sem contexto, escreve só a mensagem', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.log('Nest application successfully started');
    expect(linhas[0]).toMatchObject({ msg: 'Nest application successfully started' });
    expect(linhas[0]).not.toHaveProperty('context');
  });

  it('de um erro, guarda o tipo e o sítio, sem a mensagem (como o filtro base do Nest o passa)', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.error(new RangeError(SEGREDO), 'ExceptionsHandler');
    expect(JSON.stringify(linhas[0])).not.toContain('4321');
    expect(linhas[0]).toMatchObject({
      msg: 'RangeError',
      context: 'ExceptionsHandler',
      err: { tipo: 'RangeError' },
    });
  });

  it('com a forma (mensagem, stack, contexto) da documentação do Nest, deixa a mensagem de fora', () => {
    const { logger, linhas } = loggerDeTeste();
    const erro = new Error(SEGREDO);
    logger.error(erro.message, erro.stack, 'Importacao');
    logger.error(erro.message, erro.stack);
    for (const linha of linhas) {
      expect(JSON.stringify(linha)).not.toContain('4321');
      expect(linha).toMatchObject({ msg: 'Error', err: { tipo: 'Error' } });
    }
    expect(linhas[0]).toMatchObject({ context: 'Importacao' });
    expect(linhas[1]).not.toHaveProperty('context');
    const sitio = (linhas[0]?.['err'] as { sitio: string[] }).sitio;
    expect(sitio[0]).toMatch(/logger-do-nest\.test\.ts/);
  });

  it('um objeto vai em `objeto`, com o redact a apagar os campos com dados', () => {
    const { logger, linhas } = loggerDeTeste();
    logger.log({ empresa: { id: 12, nif: SEGREDO } }, 'Contexto');
    expect(linhas[0]).toMatchObject({
      context: 'Contexto',
      objeto: { empresa: { id: 12, nif: '[apagado]' } },
    });
  });
});
