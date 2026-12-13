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
    });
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
});
