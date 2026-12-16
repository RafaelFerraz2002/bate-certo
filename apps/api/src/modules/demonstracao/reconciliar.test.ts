// A reconciliação da demonstração ao gabinete (#189), de ficheiros fictícios até à resposta do
// contrato, com as funções do domínio e os leitores verdadeiros (nada simulado).

import {
  respostaReconciliacaoDemonstracao,
  type RespostaReconciliacaoDemonstracao,
} from '@bate-certo/contratos';
import { criarDataCivil } from '@bate-certo/dominio';
import { describe, expect, it } from 'vitest';

import {
  bytes,
  IBAN_FICTICIO,
  LANCAMENTOS_FICTICIOS,
  mt940Ficticio,
  OUTRO_IBAN_FICTICIO,
  pdfSemTexto,
  saftFicticio,
  zipComUmFicheiro,
} from '../../../testes/demonstracao-ficticia.ts';
import { ErroDemonstracao } from './erros.ts';
import {
  lerExtrato,
  lerSaft,
  OcrQuandoPreciso,
  type ExtratoCarregado,
  type FicheiroCarregado,
} from './ler-ficheiros.ts';
import { dataIso, reconciliar, type PedidoDeReconciliacao } from './reconciliar.ts';

const SAFT: FicheiroCarregado = { nome: 'saft.xml', bytes: bytes(saftFicticio()) };
const EXTRATO: FicheiroCarregado = { nome: 'novembro.mt940', bytes: bytes(mt940Ficticio()) };

async function lerExtratos(...ficheiros: FicheiroCarregado[]): Promise<ExtratoCarregado[]> {
  const ocr = new OcrQuandoPreciso(undefined);
  const lidos: ExtratoCarregado[] = [];
  for (const ficheiro of ficheiros) lidos.push(await lerExtrato(ficheiro, ocr, 2026));
  return lidos;
}

async function demonstracao(
  pedido: PedidoDeReconciliacao = {},
  saft: FicheiroCarregado = SAFT,
  ...extratos: FicheiroCarregado[]
): Promise<RespostaReconciliacaoDemonstracao> {
  const resposta = reconciliar(
    await lerSaft(saft),
    await lerExtratos(...(extratos.length > 0 ? extratos : [EXTRATO])),
    pedido,
  );
  // A resposta cumpre sempre o contrato.
  return respostaReconciliacaoDemonstracao.parse(resposta);
}

async function erroDe(trabalho: () => Promise<unknown>): Promise<ErroDemonstracao> {
  try {
    await trabalho();
  } catch (erro) {
    if (erro instanceof ErroDemonstracao) return erro;
    throw erro;
  }
  throw new Error('Esperava um ErroDemonstracao.');
}

/** O movimento ou a linha da resposta com o descritivo dado. */
function idDe(resposta: RespostaReconciliacaoDemonstracao, texto: string): string {
  const movimento = resposta.extratos
    .flatMap((e) => e.movimentos)
    .find((m) => m.descritivo === texto);
  const linha = resposta.linhas.find((l) => l.descricao === texto);
  const id = movimento?.id ?? linha?.id;
  if (id === undefined) throw new Error(`Não há «${texto}» na resposta.`);
  return id;
}

describe('reconciliar (demonstração ao gabinete, #189)', () => {
  it('R10: o mapa do exemplo bate certo, com a diferença de abertura explicada (R2)', async () => {
    const resposta = await demonstracao();
    expect(resposta.empresa).toEqual({
      nome: 'Empresa Inventada de Exemplo, Lda',
      anoFiscal: 2026,
    });
    expect(resposta.referencia).toBe('2026-11-30');
    expect(resposta.mapa).toEqual({
      saldoBanco: 135_320,
      saldoContab: 126_650,
      pendContabD: 50_000,
      pendContabC: 43_350,
      pendBancoC: 20_000,
      pendBancoD: 4_680,
      saldoCalculado: 126_650,
      diferenca: 0,
      reconciliado: true,
      nPendentes: 9,
    });
    expect(resposta.abertura?.diferenca).toBe(-6_000);
    expect(resposta.abertura?.texto).toContain('1 lançamento de antes de 01/11/2026');
    const cheque = resposta.pendentes.find(
      (p) => p.id === idDe(resposta, 'Cheque 99 a fornecedor E'),
    );
    expect(cheque).toMatchObject({ lado: 'contabilidade', provavel: true, anterior: false });
  });

  it('escolhe a conta 12 pelo IBAN, com um aviso para confirmar', async () => {
    const resposta = await demonstracao();
    expect(resposta.conta).toEqual({
      codigo: '12101',
      descricao: 'Depósitos à ordem - Banco Exemplo 5678',
      sugerida: true,
    });
    const aviso = resposta.avisos.find((a) => a.origem === 'conta');
    expect(aviso?.tipo).toBe('conta-sugerida');
    expect(aviso?.texto).toContain('o nome tem algarismos do IBAN');
  });

  it('R6, R7: emparelha 1:1 e vários-para-um, cada elemento num só emparelhamento', async () => {
    const resposta = await demonstracao();
    const recebimento = idDe(resposta, 'TRF RECEBIDA CLIENTE A');
    expect(resposta.emparelhamentos).toContainEqual({
      tipo: 'um-para-um',
      movimentos: [recebimento],
      linhas: [resposta.linhas.find((l) => l.descricao === 'Recebimento cliente A')?.id],
    });
    expect(resposta.emparelhamentos).toContainEqual({
      tipo: 'varios-para-um',
      movimentos: [idDe(resposta, 'TRF PAGAMENTO AGRUPADO')],
      linhas: [idDe(resposta, 'Pagamento fornecedor F'), idDe(resposta, 'Pagamento fornecedor G')],
    });
    const todos = resposta.emparelhamentos.flatMap((e) => [...e.movimentos, ...e.linhas]);
    expect(new Set(todos).size).toBe(todos.length);
  });

  it('R11: os pendentes levam a nota da situação e as sugestões (sinal, valor, duplicado)', async () => {
    const resposta = await demonstracao();
    const pendente = (texto: string) =>
      resposta.pendentes.find((p) => p.id === idDe(resposta, texto));

    expect(pendente('COMISSAO MANUTENCAO CONTA')).toMatchObject({ lado: 'banco', sugestoes: [] });
    expect(pendente('Cheque 123 a fornecedor H')).toMatchObject({ lado: 'contabilidade' });
    expect(pendente('TRF RECEBIDA CLIENTE D')?.nota).toEqual({
      tipo: 'lancado-na-contabilidade',
      texto: 'lançado na contabilidade em 02/12/2026',
    });

    const trocados = pendente('TRF PAGAMENTO FORNECEDOR B')?.sugestoes[0];
    expect(trocados).toMatchObject({
      tipo: 'valor',
      linhas: [idDe(resposta, 'Pagamento fornecedor B')],
    });
    expect(trocados?.texto).toContain('dígitos trocados');
    expect(pendente('Pagamento fornecedor B')?.sugestoes).toEqual([trocados]);

    expect(pendente('TRF RECEBIDA CLIENTE C')?.sugestoes[0]?.tipo).toBe('sinal');
    const duplicado = resposta.pendentes.find(
      (p) => p.lado === 'contabilidade' && p.sugestoes.some((s) => s.tipo === 'duplicado'),
    );
    expect(resposta.linhas.find((l) => l.id === duplicado?.id)?.descricao).toBe(
      'Recebimento cliente A',
    );
  });

  it('dá os movimentos com o sinal do R5 e os ids que ligam tudo', async () => {
    const resposta = await demonstracao();
    const [extrato] = resposta.extratos;
    expect(extrato).toMatchObject({
      ficheiro: 'novembro.mt940',
      formato: 'mt940',
      iban: IBAN_FICTICIO,
      inicio: '2026-11-01',
      fim: '2026-11-30',
      saldoInicial: 100_000,
      saldoFinal: 135_320,
    });
    expect(extrato?.movimentos[1]).toEqual({
      id: 'e1m2',
      data: '2026-11-05',
      dataValor: '2026-11-05',
      valor: -150,
      descritivo: 'COMISSAO MANUTENCAO CONTA',
    });
    // O IBAN fictício tem o dígito de controlo inválido: o extrato avisa.
    expect(extrato?.avisos.map((a) => a.tipo)).toContain('ibanInvalido');
    const ids = new Set([
      ...resposta.extratos.flatMap((e) => e.movimentos.map((m) => m.id)),
      ...resposta.linhas.map((l) => l.id),
    ]);
    for (const p of resposta.pendentes) expect(ids).toContain(p.id);
    expect(resposta.mt940).toEqual([]);
  });

  it('reconcilia a uma data pedida, antes do fim do extrato', async () => {
    const resposta = await demonstracao({ referencia: '2026-11-12' });
    expect(resposta.referencia).toBe('2026-11-12');
    expect(resposta.mapa.saldoBanco).toBe(119_850);
    expect(resposta.mapa.reconciliado).toBe(true);
  });

  it('usa a conta pedida, sem a sugerir', async () => {
    const resposta = await demonstracao({ conta: '12102' });
    expect(resposta.conta).toMatchObject({ codigo: '12102', sugerida: false });
    expect(resposta.linhas).toEqual([]);
    expect(resposta.avisos.map((a) => a.tipo)).toContain('contabilidade-sem-movimentos');
    expect(resposta.mapa.reconciliado).toBe(false);
  });

  it('lê o SAF-T dentro de um ZIP', async () => {
    const zip = zipComUmFicheiro('saft.xml', bytes(saftFicticio()));
    const resposta = await demonstracao({}, { nome: 'saft.zip', bytes: zip });
    expect(resposta.mapa.reconciliado).toBe(true);
  });

  it('junta vários extratos da mesma conta (R4) e avisa da falta entre eles', async () => {
    const outubro = mt940Ficticio({
      inicial: 'C260930EUR1000,00',
      final: 'C261015EUR1000,00',
      movimentos: [],
    });
    const resposta = await demonstracao(
      {},
      SAFT,
      { nome: 'outubro.mt940', bytes: bytes(outubro) },
      EXTRATO,
    );
    expect(resposta.extratos.map((e) => e.ficheiro)).toEqual(['outubro.mt940', 'novembro.mt940']);
    expect(resposta.avisos.map((a) => a.tipo)).toEqual(expect.arrayContaining(['falta', 'corte']));
  });

  it('com os lançamentos todos certos e sem diferença de abertura, não há abertura', async () => {
    const semCheque = LANCAMENTOS_FICTICIOS.filter((l) => l.id !== 'BAN 1');
    const resposta = await demonstracao(
      {},
      { nome: 's.xml', bytes: bytes(saftFicticio(semCheque)) },
    );
    expect(resposta.abertura).toBeUndefined();
    expect(resposta.mapa.reconciliado).toBe(true);
  });

  it('diz quando não encontra o que explica a diferença de abertura', async () => {
    const outra = mt940Ficticio({ inicial: 'C261031EUR1007,00', final: 'C261130EUR1360,20' });
    const resposta = await demonstracao({}, SAFT, { nome: 'n.mt940', bytes: bytes(outra) });
    expect(resposta.abertura?.texto).toContain('não encontrei o que o explica');
  });

  describe('os erros do contrato', () => {
    it.each([
      ['referencia-invalida', { referencia: '30/11/2026' }],
      ['referencia-invalida', { referencia: '2026-02-30' }],
      ['referencia-invalida', { referencia: '2026-10-15' }],
      ['conta-desconhecida', { conta: '12999' }],
      ['conta-desconhecida', { conta: '211' }],
    ] as const)('%s com %o', async (codigo, pedido) => {
      expect((await erroDe(() => demonstracao(pedido))).codigo).toBe(codigo);
    });

    it('contas-diferentes: extratos de dois IBAN', async () => {
      const outro = {
        nome: 'outro.mt940',
        bytes: bytes(mt940Ficticio({ iban: OUTRO_IBAN_FICTICIO })),
      };
      expect((await erroDe(() => demonstracao({}, SAFT, EXTRATO, outro))).codigo).toBe(
        'contas-diferentes',
      );
    });

    it('conta-desconhecida: um SAF-T sem subcontas da 12', async () => {
      const semBancos = saftFicticio([]).replace(/<Account><AccountID>12[\s\S]*?<\/Account>/g, '');
      const erro = await erroDe(() => demonstracao({}, { nome: 's.xml', bytes: bytes(semBancos) }));
      expect(erro.codigo).toBe('conta-desconhecida');
    });

    it('saft-invalido: um ficheiro que não é um SAF-T, com o nome dele', async () => {
      const erro = await erroDe(() =>
        lerSaft({ nome: 'notas.xml', bytes: bytes('<html></html>') }),
      );
      expect(erro.codigo).toBe('saft-invalido');
      expect(erro.message).toContain('notas.xml');
    });

    it('extrato-invalido: um ficheiro que não é PDF nem MT940', async () => {
      const erro = await erroDe(() => lerExtratos({ nome: 'x.csv', bytes: bytes('a;b;c') }));
      expect(erro.codigo).toBe('extrato-invalido');
      expect(erro.message).toContain('x.csv');
    });

    it('extrato-sem-texto: um PDF digitalizado sem o OCR ligado', async () => {
      const erro = await erroDe(() => lerExtratos({ nome: 'scan.pdf', bytes: pdfSemTexto() }));
      expect(erro.codigo).toBe('extrato-sem-texto');
      expect(erro.message).toContain('OCR não está ligado');
    });

    it('extrato-sem-texto: um PDF digitalizado com o modelo do OCR em falta', async () => {
      const ocr = new OcrQuandoPreciso('/pasta/que/nao/existe');
      const erro = await erroDe(() =>
        lerExtrato({ nome: 'scan.pdf', bytes: pdfSemTexto() }, ocr, 2026),
      );
      await ocr.terminar();
      expect(erro.codigo).toBe('extrato-sem-texto');
    });

    it('extrato-invalido: um PDF estragado', async () => {
      const erro = await erroDe(() =>
        lerExtratos({ nome: 'mau.pdf', bytes: bytes('%PDF-1.4\nnada disto é um PDF') }),
      );
      expect(erro.codigo).toBe('extrato-invalido');
    });
  });

  it('dataIso escreve o ano com 4 algarismos', () => {
    expect(dataIso(criarDataCivil(1, 2, 28))).toBe('0001-02-28');
  });
});
