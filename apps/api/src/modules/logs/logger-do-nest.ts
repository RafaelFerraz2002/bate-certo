// Os logs do próprio Nest (arranque, rotas, erros que o filtro base apanha) e os de quem usa o
// `Logger` do @nestjs/common vão para o pino da API, com as mesmas regras (ADR-004, secção 4; #50).

import type { LoggerService } from '@nestjs/common';
import type { Level, Logger } from 'pino';
import { serializarErro } from './serializadores.ts';

/** Um contexto do Nest: o nome de uma classe, sem espaços. Uma stack ou uma frase não é. */
const NOME_DE_CONTEXTO = /^[\w$.:-]+$/;
/** O nome de uma classe de erro, para o tirar do início de uma stack. */
const NOME_DE_ERRO = /^[A-Za-z_$][\w$]*$/;
/** O contexto do filtro base do Nest, que passa o que foi lançado, seja o que for. */
const FILTRO_BASE = 'ExceptionsHandler';

/** O erro de uma chamada `error(mensagem, stack)`, com o tipo tirado da stack quando lá está. */
function erroDaStack(mensagem: string, stack: unknown): Error {
  const erro = new Error(mensagem);
  erro.stack = typeof stack === 'string' ? stack : '';
  const fim = erro.stack.indexOf(`: ${mensagem}`);
  const nome = fim > 0 ? erro.stack.slice(0, fim) : '';
  if (NOME_DE_ERRO.test(nome)) erro.name = nome;
  return erro;
}

/** O contexto do Nest (o último parâmetro, se tiver a forma de um nome) e os parâmetros antes dele. */
function separarContexto(resto: readonly unknown[]): {
  contexto: string | undefined;
  antesDoContexto: readonly unknown[];
} {
  const ultimo = resto.at(-1);
  return typeof ultimo === 'string' && NOME_DE_CONTEXTO.test(ultimo)
    ? { contexto: ultimo, antesDoContexto: resto.slice(0, -1) }
    : { contexto: undefined, antesDoContexto: resto };
}

export class LoggerDoNest implements LoggerService {
  constructor(private readonly pino: Logger) {}

  fatal(mensagem: unknown, ...resto: unknown[]): void {
    this.escrever('fatal', mensagem, resto);
  }

  error(mensagem: unknown, ...resto: unknown[]): void {
    this.escrever('error', mensagem, resto);
  }

  warn(mensagem: unknown, ...resto: unknown[]): void {
    this.escrever('warn', mensagem, resto);
  }

  log(mensagem: unknown, ...resto: unknown[]): void {
    this.escrever('info', mensagem, resto);
  }

  debug(mensagem: unknown, ...resto: unknown[]): void {
    this.escrever('debug', mensagem, resto);
  }

  verbose(mensagem: unknown, ...resto: unknown[]): void {
    this.escrever('trace', mensagem, resto);
  }

  /**
   * O Nest passa o contexto (o nome da classe) em último lugar e, nos erros, às vezes a stack antes
   * dele: `error(erro.message, erro.stack, contexto)`. Aí a mensagem é a de um erro e fica de fora,
   * mesmo sem stack. O que o filtro base do Nest passa também é sempre um erro, mesmo que não seja um
   * `Error` (um texto lançado). Os outros parâmetros não se escrevem.
   */
  private escrever(nivel: Level, mensagem: unknown, resto: readonly unknown[]): void {
    if (!this.pino.isLevelEnabled(nivel)) return;
    const { contexto, antesDoContexto } = separarContexto(resto);
    const comStack =
      (nivel === 'error' || nivel === 'fatal') &&
      typeof mensagem === 'string' &&
      antesDoContexto.length > 0;
    const erro = comStack ? erroDaStack(mensagem, antesDoContexto[0]) : mensagem;
    const campos = contexto === undefined ? {} : { context: contexto };
    if (erro instanceof Error || contexto === FILTRO_BASE) {
      this.pino[nivel]({ ...campos, err: erro }, serializarErro(erro).tipo);
    } else if (typeof erro === 'string') {
      this.pino[nivel](campos, erro);
    } else {
      this.pino[nivel]({ ...campos, objeto: erro });
    }
  }
}
