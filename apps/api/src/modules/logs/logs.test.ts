// O teste dos logs sem dados (ADR-004, secções 4 e 9; #50): a app inteira, com um controlador só do
// teste que recebe dados fictícios e os regista e deixa cair de todas as maneiras que o código da
// API pode vir a fazer. No fim, os logs não podem ter nenhum deles.

import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Body, Controller, Get, Logger, Module, Post, Query, Req, Res } from '@nestjs/common';
import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { lerMt940 } from '@bate-certo/ficheiros';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { AppModule } from '../../app.module.ts';
import { criarApp } from '../../app.ts';
import type { Configuracao, NivelDeLog } from '../../config/index.ts';
import { Publica } from '../autenticacao/index.ts';
import {
  dadosNosLogs,
  emEuros,
  linhasDosLogs,
  type DadosDosPedidos,
} from '../../../testes/dados-nos-logs.ts';
import { urlDaBaseDeTeste } from '../../../testes/url-da-base.ts';

const gerador = criarGerador(SEMENTE_DOS_TESTES);
const [gabinete] = gerador.gabinetes();
const empresa = gabinete!.empresas[0]!;
const conta = empresa.contas[0]!;
const extrato = gerador.extrato(conta);
// O movimento com o maior valor: um valor grande não se confunde com outros números dos logs.
const movimento = extrato.movimentos.reduce((maior, atual) =>
  Math.abs(atual.valor) > Math.abs(maior.valor) ? atual : maior,
);

/** O nome da empresa como pedaço de um caminho: minúsculas, sem acentos e com hífenes. */
const nomeNoCaminho = empresa.nome
  .normalize('NFD')
  .replace(/[^A-Za-z0-9]+/g, '-')
  .replace(/^-|-$/g, '')
  .toLowerCase();

const DADOS: DadosDosPedidos = {
  nifs: [empresa.nif],
  ibans: [conta.iban],
  valores: [movimento.valor, extrato.saldoFinal],
  textos: [empresa.nome, movimento.descritivo, nomeNoCaminho],
};

/** Um MT940 cujo saldo final não bate (R4): a mensagem do erro diz os dois saldos. */
const MT940_QUE_NAO_BATE = [
  ':20:STMT20310228',
  `:25:${conta.iban}`,
  ':28C:2/1',
  `:60F:C310131EUR${emEuros(movimento.valor)}`,
  `:62F:C310228EUR${emEuros(extrato.saldoFinal)}`,
  '-',
  '',
].join('\n');

interface CorpoDoTeste {
  readonly nif: string;
  readonly iban: string;
  readonly nome: string;
  readonly movimentos: readonly { valor: number; descritivo: string }[];
}

/** As maneiras de registar e de deixar cair um erro que o código da API pode vir a ter. */
// Sem sessão: o guard global do login (#51) não entra neste teste.
@Controller('teste-dos-logs')
@Publica()
class ControladorDoTeste {
  private readonly logger = new Logger('ControladorDoTeste');

  @Post('importar')
  importar(@Body() corpo: CorpoDoTeste, @Req() pedido: IncomingMessage): { id: number } {
    // O certo: identificadores. O resto é o que o redact tem de apanhar.
    pedido.log.info({ empresa: { id: 12 }, importacao: { id: 345 } }, 'importação recebida');
    pedido.log.info({ empresa: { id: 12, nif: corpo.nif, nome: corpo.nome } }, 'por engano');
    this.logger.log({ conta: { iban: corpo.iban }, movimentos: corpo.movimentos });
    this.logger.debug(corpo);
    // Erros fora do `err` e sem uma mensagem nossa: o pino punha a mensagem deles em `msg`.
    pedido.log.error({ err: new Error(`NIF ${corpo.nif}`) });
    const daBase = Object.assign(new Error(`Falhou: ${corpo.nif}`), {
      detail: `Key (nif)=(${corpo.nif}) already exists.`,
      params: [corpo.nif, corpo.nome],
    });
    pedido.log.warn({ erro: daBase, empresa: { id: 12 } }, 'a gravação falhou');
    return { id: 345 };
  }

  @Post('mt940')
  lerMt940(@Body() corpo: { texto: string }): void {
    lerMt940(corpo.texto);
  }

  @Get('falhar')
  falhar(@Query('nif') nif: string): never {
    throw new Error(`Empresa com o NIF ${nif}`, { cause: new TypeError(`IBAN ${conta.iban}`) });
  }

  @Get('lancar-texto')
  lancarTexto(@Query('nif') nif: string): never {
    // Lançar um texto e não um Error: o filtro base passa-o ao logger tal como está.
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- é o caso que se testa
    throw `Empresa com o NIF ${nif}`;
  }

  @Get('indisponivel')
  indisponivel(@Query('nif') nif: string): never {
    // Um erro HTTP 5xx de uma biblioteca (http-errors): o Nest não o converte numa HttpException.
    throw Object.assign(new Error(`Sem resposta para o NIF ${nif}`), {
      statusCode: 503,
      status: 503,
      expose: false,
    });
  }

  @Get('depois-de-responder')
  async depoisDeResponder(@Res() resposta: ServerResponse): Promise<never> {
    resposta.writeHead(200, { 'content-type': 'text/plain' });
    // Espera que a primeira metade saia: o Nest corta a ligação logo a seguir ao erro.
    await new Promise((saiu) => resposta.write('meia resposta', saiu));
    throw new Error(`Falhou a meio: ${empresa.nif}`);
  }

  @Post('erro-registado')
  erroRegistado(@Body() corpo: CorpoDoTeste): { id: number } {
    const erro = new RangeError(`O saldo ${emEuros(movimento.valor)} de ${corpo.nome}`);
    this.logger.error(erro.message, erro.stack);
    this.logger.warn(erro);
    return { id: 1 };
  }
}

@Module({})
class ModuloDoTeste {}

const CORPO: CorpoDoTeste = {
  nif: empresa.nif,
  iban: conta.iban,
  nome: empresa.nome,
  movimentos: [{ valor: movimento.valor, descritivo: movimento.descritivo }],
};

let pasta: string;

beforeAll(async () => {
  pasta = await mkdtemp(join(tmpdir(), 'bate-certo-logs-'));
});

afterAll(async () => {
  await rm(pasta, { recursive: true, force: true });
});

/** Arranca a app com os logs em `ficheiro`, corre `pedidos` e devolve o que ficou nos logs. */
async function logsDe(
  nivel: NivelDeLog,
  ficheiro: string,
  pedidos: (endereco: string) => Promise<unknown>,
): Promise<string> {
  const configuracao: Configuracao = {
    baseDeDados: urlDaBaseDeTeste(inject('pgApp')),
    porta: 0,
    endereco: '127.0.0.1',
    logs: { nivel, ficheiro },
  };
  const app = await criarApp(configuracao, {
    module: ModuloDoTeste,
    imports: [AppModule.com(configuracao)],
    controllers: [ControladorDoTeste],
  });
  try {
    await app.listen(0, '127.0.0.1');
    await pedidos(await app.getUrl());
  } finally {
    await app.close();
  }
  return existsSync(ficheiro) ? readFile(ficheiro, 'utf8') : '';
}

const json = (corpo: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(corpo),
});

/** Todos os pedidos com dados, com as respostas que cada um tem de ter. */
async function pedidosComDados(endereco: string): Promise<void> {
  const base = `${endereco}/api/teste-dos-logs`;
  const respostas = [
    await fetch(`${base}/importar`, {
      ...json(CORPO),
      headers: {
        'content-type': 'application/json',
        cookie: `sessao=${empresa.nif}`,
        authorization: `Bearer ${conta.iban}`,
        referer: `${endereco}/empresas?nif=${empresa.nif}`,
      },
    }),
    await fetch(`${base}/mt940`, json({ texto: MT940_QUE_NAO_BATE })),
    await fetch(`${base}/falhar?nif=${empresa.nif}&iban=${conta.iban}`),
    await fetch(`${base}/lancar-texto?nif=${empresa.nif}`),
    await fetch(`${base}/indisponivel?nif=${empresa.nif}`),
    await fetch(`${base}/depois-de-responder`),
    await fetch(`${base}/erro-registado`, json(CORPO)),
    // JSON mal formado: o erro do leitor do corpo cita o início do texto.
    await fetch(`${base}/importar`, {
      ...json(CORPO),
      body: `{"nif":"${empresa.nif}","iban":"${conta.iban}",`,
    }),
    await fetch(`${endereco}/api/nao-existe?nif=${empresa.nif}`),
    // Um NIF e um IBAN no caminho de uma rota que não existe (o `empresas` é de uma rota, desde o
    // #52, e fica; os outros pedaços não).
    await fetch(`${endereco}/api/empresas/${empresa.nif}/contas/${conta.iban}`),
    // Um nome em minúsculas e com hífenes, com a forma do nome de uma rota.
    await fetch(`${base}/${nomeNoCaminho}`),
  ];
  expect(respostas.map((resposta) => resposta.status)).toEqual([
    201, 500, 500, 500, 503, 200, 201, 400, 404, 404, 404,
  ]);
  expect(await respostas[1]?.json()).toEqual({ statusCode: 500, message: 'Internal server error' });
  expect(await respostas[4]?.json()).toEqual({ statusCode: 503, message: 'Service Unavailable' });
  // A resposta que falhou a meio é cortada: quem a recebe dá por ela, em vez de a tomar por inteira.
  await expect(respostas[5]?.text()).rejects.toThrow('terminated');
}

describe('os logs técnicos', () => {
  let logs: string;
  let linhas: Record<string, unknown>[];

  beforeAll(async () => {
    logs = await logsDe('trace', join(pasta, 'trace', 'api.log'), pedidosComDados);
    linhas = linhasDosLogs(logs);
  });

  it('não têm nenhum NIF, IBAN, valor ou texto dos pedidos (ADR-004, secção 4)', () => {
    expect(dadosNosLogs(logs, DADOS)).toEqual([]);
  });

  it('têm uma linha por pedido, com o método, o caminho sem a query e o estado', () => {
    const pedidos = linhas
      .filter((linha) => linha['res'] !== undefined)
      .map(({ level, req, res }) => [
        level,
        (req as { method: string }).method,
        (req as { url: string }).url,
        (res as { statusCode: number }).statusCode,
      ]);
    expect(pedidos).toEqual([
      [30, 'POST', '/api/teste-dos-logs/importar', 201],
      [50, 'POST', '/api/teste-dos-logs/mt940', 500],
      [50, 'GET', '/api/teste-dos-logs/falhar', 500],
      [50, 'GET', '/api/teste-dos-logs/lancar-texto', 500],
      [50, 'GET', '/api/teste-dos-logs/indisponivel', 503],
      [50, 'GET', '/api/teste-dos-logs/depois-de-responder', 200],
      [30, 'POST', '/api/teste-dos-logs/erro-registado', 201],
      [40, 'POST', '/api/teste-dos-logs/importar', 400],
      [40, 'GET', '/api/…', 404],
      [40, 'GET', '/api/empresas/…/…/…', 404],
      [40, 'GET', '/api/teste-dos-logs/…', 404],
    ]);
  });

  it('dos erros, guardam o tipo e o sítio no registo do pedido (o do MT940 também)', () => {
    // O JSON mal formado chega como uma HttpException (400): não é um erro da API.
    const erros = linhas
      .filter((linha) => linha['res'] !== undefined && linha['err'] !== undefined)
      .map((linha) => linha['err'] as { tipo: string; sitio: string[]; causa?: { tipo: string } });
    expect(erros.map(({ tipo, causa }) => [tipo, causa?.tipo])).toEqual([
      ['ErroMt940', undefined],
      ['Error', 'TypeError'],
      ['string', undefined],
      ['Error', undefined],
      ['Error', undefined],
    ]);
    expect(erros[1]?.sitio[0]).toMatch(/ControladorDoTeste\.falhar .*logs\.test\.ts:\d+:\d+\)$/);
  });

  it('guardam os identificadores e o que o código regista sem dados', () => {
    expect(linhas).toContainEqual(
      expect.objectContaining({
        msg: 'importação recebida',
        empresa: { id: 12 },
        importacao: { id: 345 },
        req: expect.objectContaining({ url: '/api/teste-dos-logs/importar' }) as unknown,
      }),
    );
    expect(linhas).toContainEqual(
      expect.objectContaining({ context: 'ControladorDoTeste', msg: 'RangeError' }),
    );
  });

  it('têm os logs do arranque do Nest', () => {
    expect(linhas).toContainEqual(
      expect.objectContaining({ msg: 'Nest application successfully started' }),
    );
  });
});

describe('o nível dos logs', () => {
  it('com warn, ficam só os pedidos com erro', async () => {
    const logs = await logsDe('warn', join(pasta, 'warn', 'api.log'), pedidosComDados);
    const niveis = linhasDosLogs(logs).map((linha) => linha['level'] as number);
    expect(niveis.length).toBeGreaterThan(0);
    expect(niveis.every((nivel) => nivel >= 40)).toBe(true);
  });

  it('com silent, não se escreve nada', async () => {
    expect(await logsDe('silent', join(pasta, 'silent', 'api.log'), pedidosComDados)).toBe('');
  });
});

describe('duas apps no mesmo processo', () => {
  const configuracao = (ficheiro: string): Configuracao => ({
    baseDeDados: urlDaBaseDeTeste(inject('pgApp')),
    porta: 0,
    endereco: '127.0.0.1',
    logs: { nivel: 'info', ficheiro },
  });

  it('o logger do Nest é um só por processo: quando a segunda fecha, volta o da primeira', async () => {
    const ficheiroA = join(pasta, 'a', 'api.log');
    const ficheiroB = join(pasta, 'b', 'api.log');
    // O `init` escreve os logs do Nest que estavam em espera (`bufferLogs`).
    const a = await (await criarApp(configuracao(ficheiroA))).init();
    try {
      const b = await (await criarApp(configuracao(ficheiroB))).init();
      new Logger('Teste').log('com as duas abertas');
      await b.close();
      new Logger('Teste').log('depois de fechar a segunda');
    } finally {
      await a.close();
    }
    new Logger('Teste').log('com as duas fechadas');
    const [logsA, logsB] = await Promise.all([
      readFile(ficheiroA, 'utf8'),
      readFile(ficheiroB, 'utf8'),
    ]);
    expect(logsB).toContain('"msg":"com as duas abertas"');
    expect(logsA).toContain('"msg":"depois de fechar a segunda"');
    expect(logsB).not.toContain('depois de fechar a segunda');
    expect(logsA + logsB).not.toContain('com as duas fechadas');
  });
});
