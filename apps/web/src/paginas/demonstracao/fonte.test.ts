// A fonte das reconciliações da demonstração (#189): o pedido multipart com os campos do contrato,
// a leitura das respostas e dos erros da API, a resposta de exemplo e os formatos dos ecrãs.
import { respostaReconciliacaoDemonstracao } from '@bate-certo/contratos';
import { ESPACO_INSEPARAVEL as NBSP } from '@bate-certo/dinheiro';
import { describe, expect, it, vi } from 'vitest';
import { RESPOSTA_DE_EXEMPLO } from './exemplo';
import { ErroDaDemonstracao, fonteDaApi, fonteLocal, formulario } from './fonte';
import { data, euros } from './formatos';

const saft = new File(['<AuditFile/>'], 'saft.xml', { type: 'text/xml' });
const extrato = (nome: string) => new File([':20:X'], nome);

describe('formulario', () => {
  it('leva o SAF-T, os extratos todos e a data e a conta, com os nomes do contrato', () => {
    const dados = formulario({
      saft,
      extratos: [extrato('a.sta'), extrato('b.pdf')],
      referencia: ' 2026-11-30 ',
      conta: '12101',
    });

    expect((dados.get('saft') as File).name).toBe('saft.xml');
    expect(dados.getAll('extratos').map((f) => (f as File).name)).toEqual(['a.sta', 'b.pdf']);
    expect(dados.get('referencia')).toBe('2026-11-30');
    expect(dados.get('conta')).toBe('12101');
  });

  it('sem data e sem conta (vazias ou só com espaços), não manda esses campos', () => {
    const dados = formulario({ saft, extratos: [extrato('a.sta')], referencia: '  ', conta: '' });

    expect(dados.has('referencia')).toBe(false);
    expect(dados.has('conta')).toBe(false);
  });
});

describe('fonteDaApi', () => {
  const comResposta = (resposta: Response | Promise<Response>) =>
    vi.fn<typeof fetch>(() => Promise.resolve(resposta));

  it('pede o exemplo a GET /api/demonstracao/exemplo e devolve a resposta validada', async () => {
    const pedir = comResposta(Response.json(RESPOSTA_DE_EXEMPLO));
    const fonte = fonteDaApi('http://servidor.test', pedir);

    expect(await fonte.exemplo()).toEqual(RESPOSTA_DE_EXEMPLO);
    expect(pedir.mock.calls[0]?.[0]).toBe('http://servidor.test/api/demonstracao/exemplo');
  });

  it('reconcilia por POST /api/demonstracao/reconciliacao, com o formulário multipart', async () => {
    const pedir = comResposta(Response.json(RESPOSTA_DE_EXEMPLO));
    await fonteDaApi('', pedir).reconciliar({ saft, extratos: [extrato('a.sta')] });

    const [endereco, init] = pedir.mock.calls[0] ?? [];
    expect(endereco).toBe('/api/demonstracao/reconciliacao');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBeInstanceOf(FormData);
  });

  it('mostra a mensagem de um erro do contrato tal como a API a escreveu', async () => {
    const pedir = comResposta(
      Response.json(
        { codigo: 'saft-invalido', mensagem: 'O SAF-T não é de contabilidade.' },
        { status: 400 },
      ),
    );

    await expect(fonteDaApi('', pedir).reconciliar({ saft, extratos: [] })).rejects.toThrow(
      new ErroDaDemonstracao('O SAF-T não é de contabilidade.'),
    );
  });

  it('um 404 sem erro do contrato quer dizer que a demonstração está desligada', async () => {
    const pedir = comResposta(new Response('Not Found', { status: 404 }));

    await expect(fonteDaApi('', pedir).exemplo()).rejects.toThrow('BATE_CERTO_DEMONSTRACAO=1');
  });

  it('outro erro sem corpo do contrato dá uma mensagem genérica', async () => {
    const pedir = comResposta(Response.json({ message: 'erro' }, { status: 500 }));

    await expect(fonteDaApi('', pedir).exemplo()).rejects.toThrow('não com uma reconciliação');
  });

  it('uma resposta 200 que não cumpre o contrato também é um erro', async () => {
    const pedir = comResposta(Response.json({ ...RESPOSTA_DE_EXEMPLO, mapa: undefined }));

    await expect(fonteDaApi('', pedir).exemplo()).rejects.toThrow('não com uma reconciliação');
  });

  it('uma resposta 200 vazia também é um erro', async () => {
    const pedir = comResposta(new Response(null, { status: 200 }));

    await expect(fonteDaApi('', pedir).exemplo()).rejects.toThrow('não com uma reconciliação');
  });

  it('sem servidor, diz que não há ligação', async () => {
    const pedir = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('Failed to fetch')));

    await expect(fonteDaApi('', pedir).exemplo()).rejects.toThrow('Sem ligação ao servidor');
  });

  it('um pedido cancelado continua cancelado (não passa a erro de ligação)', async () => {
    const cancelado = new DOMException('cancelado', 'AbortError');
    const pedir = vi.fn<typeof fetch>(() => Promise.reject(cancelado));

    await expect(fonteDaApi('', pedir).exemplo(new AbortController().signal)).rejects.toBe(
      cancelado,
    );
    expect(pedir.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('lista os ficheiros do exemplo e dá o endereço de cada um, com o nome codificado', async () => {
    const lista = {
      ficheiros: [{ nome: 'saft exemplo.xml', campo: 'saft', descricao: 'O SAF-T' }],
    };
    const fonte = fonteDaApi('', comResposta(Response.json(lista)));

    expect(await fonte.ficheirosDoExemplo()).toEqual(lista);
    expect(fonte.enderecoDoFicheiro('saft exemplo.xml')).toBe(
      '/api/demonstracao/exemplo/ficheiros/saft%20exemplo.xml',
    );
  });
});

describe('fonteLocal', () => {
  it('devolve a resposta de exemplo, e nenhum ficheiro para descarregar', async () => {
    const fonte = fonteLocal();

    expect(await fonte.exemplo()).toBe(RESPOSTA_DE_EXEMPLO);
    expect(await fonte.reconciliar({ saft, extratos: [] })).toBe(RESPOSTA_DE_EXEMPLO);
    expect(await fonte.ficheirosDoExemplo()).toEqual({ ficheiros: [] });
    expect(fonte.enderecoDoFicheiro('a b')).toBe('#a%20b');
  });
});

describe('RESPOSTA_DE_EXEMPLO', () => {
  const r = RESPOSTA_DE_EXEMPLO;
  const soma = (valores: readonly number[]) => valores.reduce((a, b) => a + b, 0);
  const movimentos = r.extratos.flatMap((e) => e.movimentos);
  const valorDe = (p: (typeof r.pendentes)[number]) =>
    p.lado === 'banco'
      ? movimentos.find((m) => m.id === p.id)?.valor
      : r.linhas.find((l) => l.id === p.id)?.valor;

  it('cumpre o contrato', () => {
    expect(respostaReconciliacaoDemonstracao.parse(r)).toEqual(r);
  });

  it('o saldo final do extrato é o inicial mais os movimentos', () => {
    for (const e of r.extratos) {
      expect(e.saldoInicial + soma(e.movimentos.map((m) => m.valor))).toBe(e.saldoFinal);
    }
  });

  it('R10: os totais do mapa são os dos pendentes, e o saldo calculado segue a fórmula', () => {
    const valores = (lado: 'banco' | 'contabilidade') =>
      r.pendentes.filter((p) => p.lado === lado && !p.anterior).map((p) => valorDe(p) ?? NaN);
    const contab = valores('contabilidade');
    const banco = valores('banco');
    const { mapa } = r;

    expect(mapa.pendContabD).toBe(soma(contab.filter((v) => v > 0)));
    expect(mapa.pendContabC).toBe(-soma(contab.filter((v) => v < 0)));
    expect(mapa.pendBancoC).toBe(soma(banco.filter((v) => v > 0)));
    expect(mapa.pendBancoD).toBe(-soma(banco.filter((v) => v < 0)));
    expect(mapa.saldoCalculado).toBe(
      mapa.saldoBanco + mapa.pendContabD - mapa.pendContabC - mapa.pendBancoC + mapa.pendBancoD,
    );
    expect(mapa.diferenca).toBe(mapa.saldoContab - mapa.saldoCalculado);
    expect(mapa.reconciliado).toBe(mapa.diferenca === 0);
    expect(mapa.nPendentes).toBe(contab.length + banco.length);
  });

  it('o saldo da contabilidade é a soma das linhas até à data de referência', () => {
    const ate = r.linhas.filter((l) => l.data <= r.referencia).map((l) => l.valor);
    expect(soma(ate) + r.extratos[0]!.saldoInicial).toBe(r.mapa.saldoContab);
  });

  it('todos os ids dos emparelhamentos, pendentes e sugestões existem', () => {
    const ids = new Set([...movimentos.map((m) => m.id), ...r.linhas.map((l) => l.id)]);
    const usados = [
      ...r.emparelhamentos.flatMap((e) => [...e.movimentos, ...e.linhas]),
      ...r.pendentes.flatMap((p) => [
        p.id,
        ...p.sugestoes.flatMap((s) => [...s.movimentos, ...s.linhas]),
      ]),
    ];
    expect(usados.filter((id) => !ids.has(id))).toEqual([]);
  });
});

describe('formatos', () => {
  it.each([
    [123456, `1${NBSP}234,56${NBSP}€`],
    [-1230, `-12,30${NBSP}€`],
    [0, `0,00${NBSP}€`],
  ])('euros(%s) → «%s»', (valor, texto) => {
    expect(euros(valor)).toBe(texto);
  });

  it('euros recusa um valor que não é um inteiro seguro', () => {
    expect(() => euros(0.5)).toThrow(RangeError);
    expect(() => euros(Number.NaN)).toThrow(RangeError);
  });

  it.each([
    ['2026-11-30', '30/11/2026'],
    ['2028-02-29', '29/02/2028'],
    ['0001-01-01', '01/01/0001'],
    ['30/11/2026', '30/11/2026'],
    ['', ''],
  ])('data(%j) → %j', (texto, esperado) => {
    expect(data(texto)).toBe(esperado);
  });
});
