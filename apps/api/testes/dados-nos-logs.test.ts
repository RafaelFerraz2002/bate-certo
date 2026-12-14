import { criarGerador, SEMENTE_DOS_TESTES } from '@bate-certo/dados-ficticios';
import { describe, expect, it } from 'vitest';
import { dadosNosLogs } from './dados-nos-logs.ts';

const [gabinete] = criarGerador(SEMENTE_DOS_TESTES).gabinetes();
const empresa = gabinete!.empresas[0]!;
const iban = empresa.contas[0]!.iban;

/** Uma linha de log como as do pino, com os campos técnicos. */
const linha = (campos: Record<string, unknown>): string =>
  JSON.stringify({ level: 30, time: '2031-02-28T10:00:00.000Z', pid: 1, hostname: 'h', ...campos });

describe('dadosNosLogs', () => {
  it('não encontra nada em logs só com identificadores', () => {
    const logs = [
      linha({ msg: 'request completed', req: { id: 1, url: '/api/saude' }, responseTime: 3 }),
      linha({ msg: 'importação recebida', empresa: { id: 12 }, importacao: { id: 345 } }),
      '',
    ].join('\n');
    expect(dadosNosLogs(logs, { nifs: [empresa.nif], ibans: [iban], valores: [123_456] })).toEqual(
      [],
    );
  });

  it('encontra o NIF, o IBAN (também em grupos de quatro) e os textos dos pedidos', () => {
    const agrupado = iban.replace(/(.{4})/g, '$1 ').trim();
    const logs = linha({ a: empresa.nif, b: agrupado, c: `cliente ${empresa.nome}` });
    expect(
      dadosNosLogs(logs, { nifs: [empresa.nif], ibans: [iban], textos: [empresa.nome] }),
    ).toEqual(
      expect.arrayContaining([`NIF ${empresa.nif}`, `IBAN ${iban}`, `texto «${empresa.nome}»`]),
    );
  });

  it('encontra um valor em euros, com ou sem milhares, ou em cêntimos', () => {
    for (const escrito of ['1234,56', '1234.56', '1.234,56', '1 234,56', '1 234,56', '123456']) {
      expect(dadosNosLogs(linha({ msg: `saldo ${escrito} €` }), { valores: [-123_456] })).toEqual([
        'valor -123456 cêntimos',
      ]);
    }
  });

  it('não confunde um valor com parte de outro número', () => {
    expect(dadosNosLogs(linha({ msg: 'pedido 91234,567' }), { valores: [123_456] })).toEqual([]);
  });

  it('ignora os campos técnicos de cada linha (a hora, o pid, o tempo de resposta)', () => {
    const logs = JSON.stringify({ level: 30, pid: 123_456, responseTime: 123_456, msg: 'ok' });
    expect(dadosNosLogs(logs, { valores: [123_456] })).toEqual([]);
  });

  it('encontra qualquer coisa com a forma de um NIF ou de um IBAN, mesmo que não seja dos pedidos', () => {
    const encontrados = dadosNosLogs(linha({ a: empresa.nif, b: iban }), {});
    expect(encontrados).toEqual([`forma de NIF ${empresa.nif}`, `forma de IBAN ${iban}`]);
  });

  it('encontra um texto com aspas, barras ou mudanças de linha, que o JSON escapa', () => {
    const texto = 'movimento "inventado" \\ C:\\pasta\nsegunda linha';
    expect(dadosNosLogs(linha({ msg: texto }), { textos: [texto] })).toEqual([`texto «${texto}»`]);
  });

  it('encontra um IBAN partido por mudanças de linha numa mensagem', () => {
    const partido = iban.replace(/(.{4})/g, '$1\n').trim();
    expect(dadosNosLogs(linha({ msg: `conta ${partido}` }), { ibans: [iban] })).toContain(
      `IBAN ${iban}`,
    );
  });

  it('encontra a forma de um IBAN partido por mudanças de linha, mesmo que não seja dos pedidos', () => {
    const partido = iban.replace(/(.{4})/g, '$1\n').trim();
    expect(dadosNosLogs(linha({ msg: `conta ${partido}` }), {})).toEqual([`forma de IBAN ${iban}`]);
  });

  it('não procura NIFs nos campos técnicos que são textos (o hostname)', () => {
    expect(dadosNosLogs(linha({ hostname: `maquina-${empresa.nif}`, msg: 'ok' }), {})).toEqual([]);
  });

  it('não conta textos vazios ou só com espaços', () => {
    expect(dadosNosLogs(linha({ msg: 'ok' }), { textos: ['', '   '], nifs: [''] })).toEqual([]);
  });
});
