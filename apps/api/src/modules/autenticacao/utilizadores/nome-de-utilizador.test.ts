import { describe, expect, it } from 'vitest';
import { CASOS_DO_NOME_DE_UTILIZADOR } from '../../../../testes/nomes-de-utilizador.ts';
import { validarNomeDeUtilizador } from './nome-de-utilizador.ts';

describe('validarNomeDeUtilizador', () => {
  it.each(CASOS_DO_NOME_DE_UTILIZADOR.validos)('aceita «%s»', (nome) => {
    expect(validarNomeDeUtilizador(nome)).toEqual({ valido: true });
  });

  it.each(CASOS_DO_NOME_DE_UTILIZADOR.invalidos)('recusa «%s»', (nome) => {
    const resultado = validarNomeDeUtilizador(nome);
    expect(resultado.valido).toBe(false);
    expect(resultado).toEqual({
      valido: false,
      mensagem:
        'O nome de utilizador só pode ter letras minúsculas sem acentos, algarismos, pontos e hífenes, de 3 a 32 caracteres.',
    });
  });

  it('conta os limites de 3 e de 32 caracteres', () => {
    expect(validarNomeDeUtilizador('abc').valido).toBe(true);
    expect(validarNomeDeUtilizador('ab').valido).toBe(false);
    expect(validarNomeDeUtilizador('a'.repeat(32)).valido).toBe(true);
    expect(validarNomeDeUtilizador('a'.repeat(33)).valido).toBe(false);
  });

  it('não corta espaços nem muda maiúsculas: o nome é guardado como vem', () => {
    expect(validarNomeDeUtilizador(' ana.silva').valido).toBe(false);
    expect(validarNomeDeUtilizador('ana.silva ').valido).toBe(false);
    expect(validarNomeDeUtilizador('Ana.Silva').valido).toBe(false);
  });

  it('a mensagem não repete o nome recusado', () => {
    const resultado = validarNomeDeUtilizador('NOME-RECUSADO');
    expect(resultado.valido).toBe(false);
    expect(JSON.stringify(resultado)).not.toContain('NOME-RECUSADO');
  });
});
