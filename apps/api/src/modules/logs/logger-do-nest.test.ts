import { describe, expect, it } from 'vitest';
import type { NivelDeLog } from '../../config/index.ts';
import { loggerDeTeste } from './logger-de-teste.ts';
import { LoggerDoNest } from './logger-do-nest.ts';

const SEGREDO = 'conta inventada 4321,09';

function loggerDoNestDeTeste(nivel: NivelDeLog = 'trace') {
  const { logger, linhas } = loggerDeTeste(nivel);
  return { logger: new LoggerDoNest(logger), linhas };
}

describe('LoggerDoNest', () => {
  it('passa cada nível do Nest para o do pino, com o contexto', () => {
    const { logger, linhas } = loggerDoNestDeTeste();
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
    const { logger, linhas } = loggerDoNestDeTeste();
    logger.log('Nest application successfully started');
    expect(linhas[0]).toMatchObject({ msg: 'Nest application successfully started' });
    expect(linhas[0]).not.toHaveProperty('context');
  });

  it('de um erro, guarda o tipo e o sítio, sem a mensagem (como o filtro base do Nest o passa)', () => {
    const { logger, linhas } = loggerDoNestDeTeste();
    logger.error(new RangeError(SEGREDO), 'ExceptionsHandler');
    expect(JSON.stringify(linhas[0])).not.toContain('4321');
    expect(linhas[0]).toMatchObject({
      msg: 'RangeError',
      context: 'ExceptionsHandler',
      err: { tipo: 'RangeError' },
    });
  });

  it('com a forma (mensagem, stack, contexto) da documentação do Nest, deixa a mensagem de fora', () => {
    const { logger, linhas } = loggerDoNestDeTeste();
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
    const { logger, linhas } = loggerDoNestDeTeste();
    logger.log({ empresa: { id: 12, nif: SEGREDO } }, 'Contexto');
    expect(linhas[0]).toMatchObject({
      context: 'Contexto',
      objeto: { empresa: { id: 12, nif: '[apagado]' } },
    });
  });
  it('abaixo do nível pedido, não escreve nada', () => {
    const { logger, linhas } = loggerDoNestDeTeste('info');
    logger.debug('não aparece', 'Contexto');
    logger.verbose(new Error('também não'));
    logger.log('aparece');
    expect(linhas.map(({ msg }) => msg)).toEqual(['aparece']);
  });

  it('um valor que não é um erro, lançado e apanhado pelo filtro base, fica só com o tipo', () => {
    const { logger, linhas } = loggerDoNestDeTeste();
    logger.error(SEGREDO, 'ExceptionsHandler');
    expect(JSON.stringify(linhas[0])).not.toContain('4321');
    expect(linhas[0]).toMatchObject({
      msg: 'string',
      context: 'ExceptionsHandler',
      err: { tipo: 'string' },
    });
  });

  it('com a forma (mensagem, stack, contexto) e sem stack, deixa a mensagem de fora', () => {
    const { logger, linhas } = loggerDoNestDeTeste();
    logger.error(SEGREDO, undefined, 'Importacao');
    logger.error(SEGREDO, `Error: ${SEGREDO}`);
    for (const linha of linhas) expect(JSON.stringify(linha)).not.toContain('4321');
    expect(linhas[0]).toMatchObject({ msg: 'Error', context: 'Importacao' });
    expect(linhas[1]).not.toHaveProperty('context');
  });

  it('nos outros níveis, uma mensagem com contexto escreve-se como está', () => {
    const { logger, linhas } = loggerDoNestDeTeste();
    logger.warn('Ligação lenta à base de dados', 'BaseDeDados');
    expect(linhas[0]).toMatchObject({
      msg: 'Ligação lenta à base de dados',
      context: 'BaseDeDados',
    });
  });
});
