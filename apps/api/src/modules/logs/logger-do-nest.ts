// Os logs do próprio Nest (arranque, rotas, erros que o filtro base apanha) e os de quem usa o
// `Logger` do @nestjs/common vão para o pino da API, com as mesmas regras (ADR-004, secção 4; #50).

import type { LoggerService } from '@nestjs/common';
import type { Level, Logger } from 'pino';

/** Uma stack do V8: tem pelo menos uma linha `at …`. */
const PARECE_STACK = /\n\s*at /;
/** O nome de uma classe de erro, para o tirar do início de uma stack. */
const NOME_DE_ERRO = /^[A-Za-z_$][\w$]*$/;

/** O erro de uma chamada `error(mensagem, stack)`, com o tipo tirado da stack quando lá está. */
function erroDaStack(mensagem: string, stack: string): Error {
  const erro = new Error(mensagem);
  erro.stack = stack;
  const fim = stack.indexOf(`: ${mensagem}`);
  const nome = fim > 0 ? stack.slice(0, fim) : '';
  if (NOME_DE_ERRO.test(nome)) erro.name = nome;
  return erro;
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
   * dele: `error(erro.message, erro.stack, contexto)`. Aí a mensagem fica de fora, como a de um erro.
   * Os outros parâmetros não se escrevem.
   */
  private escrever(nivel: Level, mensagem: unknown, resto: readonly unknown[]): void {
    if (!this.pino.isLevelEnabled(nivel)) return;
    const stack = resto.find(
      (parametro): parametro is string =>
        typeof parametro === 'string' && PARECE_STACK.test(parametro),
    );
    const ultimo = resto.at(-1);
    const contexto = typeof ultimo === 'string' && ultimo !== stack ? { context: ultimo } : {};
    const erro =
      typeof mensagem === 'string' && stack !== undefined ? erroDaStack(mensagem, stack) : mensagem;
    if (erro instanceof Error) {
      this.pino[nivel]({ ...contexto, err: erro }, erro.name);
    } else if (typeof erro === 'string') {
      this.pino[nivel](contexto, erro);
    } else {
      this.pino[nivel]({ ...contexto, objeto: erro });
    }
  }
}
