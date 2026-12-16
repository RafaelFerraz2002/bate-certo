import { describe, expect, it } from 'vitest';
import { ErroDeConfiguracao, lerConfiguracao } from './configuracao.ts';

const URL_VALIDO = 'postgres://bate_certo_app@localhost:5432/bate_certo';

function erroDe(ambiente: Record<string, string | undefined>): ErroDeConfiguracao {
  try {
    lerConfiguracao(ambiente);
  } catch (erro) {
    if (erro instanceof ErroDeConfiguracao) return erro;
    throw erro;
  }
  throw new Error('Esperava um ErroDeConfiguracao.');
}

describe('lerConfiguracao', () => {
  it('lê a base de dados e usa a porta e o endereço por omissão', () => {
    expect(lerConfiguracao({ BATE_CERTO_PG_APP: URL_VALIDO })).toEqual({
      baseDeDados: URL_VALIDO,
      porta: 3000,
      endereco: '127.0.0.1',
      logs: { nivel: 'info', ficheiro: 'logs/api.log' },
      web: '../web/dist',
    });
  });

  it('lê a pasta da web compilada (#164)', () => {
    const configuracao = lerConfiguracao({
      BATE_CERTO_PG_APP: URL_VALIDO,
      BATE_CERTO_WEB_PASTA: 'C:\\BateCerto\\web',
    });
    expect(configuracao.web).toBe('C:\\BateCerto\\web');
  });

  it('liga a demonstração ao gabinete só com BATE_CERTO_DEMONSTRACAO=1 (#189)', () => {
    expect(
      lerConfiguracao({ BATE_CERTO_PG_APP: URL_VALIDO, BATE_CERTO_DEMONSTRACAO: '0' }),
    ).not.toHaveProperty('demonstracao');
    expect(
      lerConfiguracao({ BATE_CERTO_PG_APP: URL_VALIDO, BATE_CERTO_DEMONSTRACAO: '1' }).demonstracao,
    ).toEqual({ pasta: 'demonstracao' });
    expect(
      lerConfiguracao({
        BATE_CERTO_PG_APP: URL_VALIDO,
        BATE_CERTO_DEMONSTRACAO: '1',
        BATE_CERTO_DEMONSTRACAO_PASTA: '/tmp/exemplo',
        BATE_CERTO_PASTA_MODELO_OCR: '/tmp/modelo',
      }).demonstracao,
    ).toEqual({ pasta: '/tmp/exemplo', pastaDoModeloOcr: '/tmp/modelo' });
    expect(
      erroDe({ BATE_CERTO_PG_APP: URL_VALIDO, BATE_CERTO_DEMONSTRACAO: 'sim' }).message,
    ).toContain('- BATE_CERTO_DEMONSTRACAO: tem de ser 0 ou 1');
  });

  it('recusa uma pasta da web só com espaços', () => {
    expect(
      erroDe({ BATE_CERTO_PG_APP: URL_VALIDO, BATE_CERTO_WEB_PASTA: '   ' }).message,
    ).toContain('- BATE_CERTO_WEB_PASTA: não pode ser só espaços');
  });

  it('lê a porta e o endereço das variáveis', () => {
    const configuracao = lerConfiguracao({
      BATE_CERTO_PG_APP: 'postgresql://localhost/bate_certo',
      BATE_CERTO_PORTA: '8080',
      BATE_CERTO_ENDERECO: '0.0.0.0',
    });
    expect(configuracao.porta).toBe(8080);
    expect(configuracao.endereco).toBe('0.0.0.0');
  });

  it('para o arranque com a variável em falta (uma variável vazia conta como em falta)', () => {
    for (const valor of [undefined, '']) {
      const erro = erroDe({ BATE_CERTO_PG_APP: valor });
      expect(erro.message).toContain('- BATE_CERTO_PG_APP: em falta');
    }
  });

  it('lista todos os problemas de uma vez, sem mostrar os valores (ADR-004)', () => {
    const senha = 'senha-que-nao-pode-aparecer';
    const erro = erroDe({
      BATE_CERTO_PG_APP: `mysql://utilizador:${senha}@localhost/base`,
      BATE_CERTO_PORTA: '70000',
    });
    expect(erro.message).toContain('- BATE_CERTO_PG_APP: tem de ser um URL postgres://');
    expect(erro.message).toContain('- BATE_CERTO_PORTA: tem de estar entre 1 e 65535');
    expect(erro.message).not.toContain(senha);
    expect(erro.message).not.toContain('70000');
  });

  it('recusa uma porta que não é um número inteiro', () => {
    expect(erroDe({ BATE_CERTO_PG_APP: URL_VALIDO, BATE_CERTO_PORTA: 'abc' }).message).toContain(
      '- BATE_CERTO_PORTA: tem de ser um número',
    );
    expect(erroDe({ BATE_CERTO_PG_APP: URL_VALIDO, BATE_CERTO_PORTA: '80.5' }).message).toContain(
      '- BATE_CERTO_PORTA: tem de ser um número inteiro',
    );
  });

  it('lê o nível e o ficheiro dos logs das variáveis (#50)', () => {
    const configuracao = lerConfiguracao({
      BATE_CERTO_PG_APP: URL_VALIDO,
      BATE_CERTO_LOG_NIVEL: 'debug',
      BATE_CERTO_LOG_FICHEIRO: 'D:\\BateCerto\\logs\\api.log',
    });
    expect(configuracao.logs).toEqual({ nivel: 'debug', ficheiro: 'D:\\BateCerto\\logs\\api.log' });
  });

  it('aceita todos os níveis do pino, incluindo o silent', () => {
    for (const nivel of ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']) {
      expect(
        lerConfiguracao({ BATE_CERTO_PG_APP: URL_VALIDO, BATE_CERTO_LOG_NIVEL: nivel }).logs.nivel,
      ).toBe(nivel);
    }
  });

  it('recusa um nível que o pino não tem, sem mostrar o valor', () => {
    for (const nivel of ['INFO', 'verbose', '   ']) {
      const erro = erroDe({ BATE_CERTO_PG_APP: URL_VALIDO, BATE_CERTO_LOG_NIVEL: nivel });
      expect(erro.message).toContain(
        '- BATE_CERTO_LOG_NIVEL: tem de ser fatal, error, warn, info, debug, trace ou silent',
      );
      expect(erro.message).not.toContain(nivel);
    }
  });

  it('usa os valores por omissão dos logs com as variáveis vazias', () => {
    const configuracao = lerConfiguracao({
      BATE_CERTO_PG_APP: URL_VALIDO,
      BATE_CERTO_LOG_NIVEL: '',
      BATE_CERTO_LOG_FICHEIRO: '',
    });
    expect(configuracao.logs).toEqual({ nivel: 'info', ficheiro: 'logs/api.log' });
  });

  it('recusa um ficheiro dos logs só com espaços', () => {
    const erro = erroDe({ BATE_CERTO_PG_APP: URL_VALIDO, BATE_CERTO_LOG_FICHEIRO: '   ' });
    expect(erro.message).toContain('- BATE_CERTO_LOG_FICHEIRO: não pode ser só espaços');
  });
});
