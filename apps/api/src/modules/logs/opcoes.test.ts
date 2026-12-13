import { pinoHttp } from 'pino-http';
import { describe, expect, it } from 'vitest';
import type { NivelDeLog } from '../../config/index.ts';
import { CAMPOS_COM_DADOS, opcoesDoPinoHttp } from './opcoes.ts';

const SEGREDO = 'conta inventada 4321,09';

/** Um logger com as opções da API que escreve para uma lista, uma linha JSON por entrada. */
function loggerDeTeste(nivel: NivelDeLog = 'trace') {
  const linhas: Record<string, unknown>[] = [];
  const destino = {
    write: (linha: string) => linhas.push(JSON.parse(linha) as Record<string, unknown>),
  };
  return { logger: pinoHttp(opcoesDoPinoHttp(nivel), destino).logger, linhas };
}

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
