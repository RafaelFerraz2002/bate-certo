// Os ecrãs da demonstração (#189), com a app inteira num DOM simulado: carregar os ficheiros ou usar
// o exemplo, e ver a reconciliação. A API responde por um `fetch` de teste, com respostas do contrato.
import type { RespostaReconciliacaoDemonstracao } from '@bate-certo/contratos';
import { ESPACO_INSEPARAVEL as NBSP } from '@bate-certo/dinheiro';
import { criarClienteApi } from '@bate-certo/api-client';
import { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { montar } from '@/app';
import { RESPOSTA_DE_EXEMPLO } from './exemplo';
import { fonteDaApi } from './fonte';

const montadas: Root[] = [];

afterEach(() => {
  act(() => montadas.splice(0).forEach((raiz) => raiz.unmount()));
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** Põe os espaços inseparáveis dos valores (nos milhares e antes do €) num texto do teste. */
const eur = (texto: string) => texto.replace(/(?<=\d) (?=\d{3}\b|€)/g, NBSP);

/** Desenha a app em `caminho`, com `pedir` no lugar do servidor (para a saúde e a demonstração). */
function abrir(caminho: string, pedir: typeof fetch) {
  const elemento = document.body.appendChild(document.createElement('div'));
  act(() => {
    montadas.push(
      montar(elemento, {
        cliente: criarClienteApi('http://servidor.test', pedir),
        queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
        history: createMemoryHistory({ initialEntries: [caminho] }),
        demonstracao: fonteDaApi('http://servidor.test', pedir),
      }),
    );
  });
}

/** O endereço de um pedido ao `fetch` de teste. */
const enderecoDe = (pedido: Parameters<typeof fetch>[0]) =>
  pedido instanceof Request ? pedido.url : pedido instanceof URL ? pedido.href : pedido;

/** Um servidor que responde a cada caminho com o que `rotas` diz (e 404 ao resto). */
function servidor(rotas: Record<string, () => Response>) {
  return vi.fn<typeof fetch>((pedido) => {
    const caminho = new URL(enderecoDe(pedido)).pathname;
    const resposta = rotas[caminho];
    return Promise.resolve(resposta ? resposta() : new Response('Not Found', { status: 404 }));
  });
}

const comExemplo = (resposta: RespostaReconciliacaoDemonstracao = RESPOSTA_DE_EXEMPLO) =>
  servidor({
    '/api/saude': () => Response.json({ estado: 'ok' }),
    '/api/demonstracao/exemplo': () => Response.json(resposta),
    '/api/demonstracao/exemplo/ficheiros': () => Response.json({ ficheiros: [] }),
    '/api/demonstracao/reconciliacao': () => Response.json(resposta),
  });

const seccao = (nome: string) => screen.getByRole('region', { name: nome });

describe('início', () => {
  it('leva à demonstração', async () => {
    abrir('/', comExemplo());

    await userEvent.click(
      await screen.findByRole('link', { name: 'Experimentar a reconciliação bancária' }),
    );
    expect(await screen.findByRole('button', { name: 'Usar o exemplo' })).toBeTruthy();
  });
});

describe('ecrã de carregar', () => {
  it('«Usar o exemplo» mostra a reconciliação dos ficheiros fictícios', async () => {
    abrir('/demonstracao', comExemplo());

    await userEvent.click(await screen.findByRole('button', { name: 'Usar o exemplo' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Reconciliação bancária' }));
    expect(screen.getByText('Padaria do Exemplo, Lda. · ano 2026')).toBeTruthy();
    expect(
      screen.getByText(
        'Conta 12101 (Banco Fictício, depósitos à ordem), sugerida pelo IBAN do extrato, a 30/11/2026',
      ),
    ).toBeTruthy();
  });

  it('lista os ficheiros do exemplo com o endereço para os descarregar', async () => {
    const pedir = servidor({
      '/api/demonstracao/exemplo/ficheiros': () =>
        Response.json({
          ficheiros: [{ nome: 'saft.xml', campo: 'saft', descricao: 'SAF-T de 2026' }],
        }),
    });
    abrir('/demonstracao', pedir);

    const ligacao = await screen.findByRole('link', { name: 'saft.xml' });
    expect(ligacao.getAttribute('href')).toBe(
      'http://servidor.test/api/demonstracao/exemplo/ficheiros/saft.xml',
    );
    expect(screen.getByText('(SAF-T de 2026)')).toBeTruthy();
  });

  it('sem a lista dos ficheiros do exemplo, o botão do exemplo continua lá', async () => {
    abrir('/demonstracao', servidor({}));

    expect(await screen.findByRole('button', { name: 'Usar o exemplo' })).toBeTruthy();
    expect(screen.queryByText(/para os carregar à mão/)).toBeNull();
  });

  it('sem SAF-T, pede-o e não envia nada', async () => {
    const pedir = comExemplo();
    abrir('/demonstracao', pedir);

    await userEvent.upload(await screen.findByLabelText('Extratos'), new File(['x'], 'a.sta'));
    await userEvent.click(screen.getByRole('button', { name: 'Reconciliar' }));

    expect(screen.getByRole('alert').textContent).toBe(
      'Escolhe o SAF-T de contabilidade da empresa.',
    );
    expect(pedir.mock.calls.some(([url]) => enderecoDe(url).includes('/reconciliacao'))).toBe(
      false,
    );
  });

  it('sem extratos, pede pelo menos um', async () => {
    abrir('/demonstracao', comExemplo());

    await userEvent.upload(
      await screen.findByLabelText('SAF-T de contabilidade'),
      new File(['<x/>'], 'saft.xml'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reconciliar' }));

    expect(screen.getByRole('alert').textContent).toBe('Escolhe pelo menos um extrato da conta.');
  });

  it('envia o SAF-T, os extratos, a data e a conta, e mostra a reconciliação', async () => {
    const pedir = comExemplo();
    abrir('/demonstracao', pedir);

    await userEvent.upload(
      await screen.findByLabelText('SAF-T de contabilidade'),
      new File(['<x/>'], 'saft.xml'),
    );
    await userEvent.upload(screen.getByLabelText('Extratos'), [
      new File(['x'], 'outubro.sta'),
      new File(['y'], 'novembro.pdf'),
    ]);
    await userEvent.type(screen.getByLabelText('Data de referência (opcional)'), '2026-11-30');
    await userEvent.type(screen.getByLabelText('Conta 12 (opcional)'), '12101');
    await userEvent.click(screen.getByRole('button', { name: 'Reconciliar' }));

    expect(await screen.findByRole('heading', { name: 'Mapa de reconciliação' })).toBeTruthy();
    const [, init] =
      pedir.mock.calls.find(([url]) => enderecoDe(url).endsWith('/demonstracao/reconciliacao')) ??
      [];
    const corpo = init?.body as FormData;
    expect((corpo.get('saft') as File).name).toBe('saft.xml');
    expect(corpo.getAll('extratos').map((f) => (f as File).name)).toEqual([
      'outubro.sta',
      'novembro.pdf',
    ]);
    expect(corpo.get('referencia')).toBe('2026-11-30');
    expect(corpo.get('conta')).toBe('12101');
  });

  it('enquanto a API lê os ficheiros, o botão diz que está a ler e não deixa enviar outra vez', async () => {
    // A reconciliação nunca responde.
    abrir(
      '/demonstracao',
      vi.fn<typeof fetch>((url) =>
        enderecoDe(url).endsWith('/reconciliacao')
          ? new Promise<Response>(() => {})
          : Promise.resolve(Response.json({ ficheiros: [] })),
      ),
    );

    await userEvent.upload(
      await screen.findByLabelText('SAF-T de contabilidade'),
      new File(['<x/>'], 'saft.xml'),
    );
    await userEvent.upload(screen.getByLabelText('Extratos'), new File(['x'], 'a.sta'));
    await userEvent.click(screen.getByRole('button', { name: 'Reconciliar' }));

    const botao = await screen.findByRole('button', { name: 'A ler os ficheiros…' });
    expect((botao as HTMLButtonElement).disabled).toBe(true);
  });

  it('mostra o erro da API tal como ela o escreveu, e deixa tentar outra vez', async () => {
    abrir(
      '/demonstracao',
      servidor({
        '/api/demonstracao/reconciliacao': () =>
          Response.json(
            { codigo: 'contas-diferentes', mensagem: 'Os extratos são de contas diferentes.' },
            { status: 400 },
          ),
      }),
    );

    await userEvent.upload(
      await screen.findByLabelText('SAF-T de contabilidade'),
      new File(['<x/>'], 'saft.xml'),
    );
    await userEvent.upload(screen.getByLabelText('Extratos'), new File(['x'], 'a.sta'));
    await userEvent.click(screen.getByRole('button', { name: 'Reconciliar' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Os extratos são de contas diferentes.',
    );
    expect(screen.getByRole('button', { name: 'Reconciliar' })).toBeTruthy();
  });
});

describe('ecrã do exemplo', () => {
  it('enquanto espera, diz que está a ler os ficheiros do exemplo', async () => {
    abrir(
      '/demonstracao/exemplo',
      vi.fn(() => new Promise<Response>(() => {})),
    );

    expect((await screen.findByRole('status')).textContent).toBe('A ler os ficheiros do exemplo…');
  });

  it('com a demonstração desligada no servidor, diz como a ligar e deixa tentar outra vez', async () => {
    const pedir = servidor({});
    abrir('/demonstracao/exemplo', pedir);

    expect((await screen.findByRole('alert')).textContent).toContain('BATE_CERTO_DEMONSTRACAO=1');

    pedir.mockImplementation(() => Promise.resolve(Response.json(RESPOSTA_DE_EXEMPLO)));
    await userEvent.click(screen.getByRole('button', { name: 'Tentar outra vez' }));
    expect(await screen.findByRole('heading', { name: 'Mapa de reconciliação' })).toBeTruthy();
  });
});

describe('ecrã da reconciliação', () => {
  it('sem ficheiros carregados (por exemplo, ao recarregar), leva de volta a carregá-los', async () => {
    abrir('/demonstracao/reconciliacao', comExemplo());

    expect(await screen.findByRole('heading', { name: 'Ainda não há reconciliação' })).toBeTruthy();
    await userEvent.click(screen.getByRole('link', { name: 'Carregar os ficheiros' }));
    expect(await screen.findByRole('button', { name: 'Usar o exemplo' })).toBeTruthy();
  });

  it('R10: o mapa mostra os saldos, os quatro totais, a diferença e que bate certo', async () => {
    abrir('/demonstracao/exemplo', comExemplo());
    await screen.findByRole('heading', { name: 'Mapa de reconciliação' });

    const mapa = seccao('Mapa de reconciliação');
    expect(within(mapa).getByRole('status').textContent).toBe(
      'Bate certo: o saldo do banco mais os pendentes dá o saldo da contabilidade.',
    );
    const linha = (nome: string) => within(mapa).getByRole('row', { name: new RegExp(nome) });
    expect(linha('Saldo do banco').textContent).toContain(eur('13 611,15 €'));
    expect(linha('Entradas na contabilidade').textContent).toContain(eur('2 824,35 €'));
    expect(linha('Saídas na contabilidade').textContent).toContain(eur('1 500,00 €'));
    expect(linha('Entradas no banco').textContent).toContain(eur('123,45 €'));
    expect(linha('Saídas no banco').textContent).toContain(eur('262,30 €'));
    expect(linha('Saldo calculado').textContent).toContain(eur('15 074,35 €'));
    expect(linha('Saldo da contabilidade \\(conta 12101\\)').textContent).toContain(
      eur('15 074,35 €'),
    );
    expect(linha('Diferença').textContent).toContain(eur('0,00 €'));
    expect(within(mapa).getByText('8 pendentes a 30/11/2026.')).toBeTruthy();
  });

  it('quando não bate certo, diz quanto falta explicar e a diferença de abertura', async () => {
    const resposta: RespostaReconciliacaoDemonstracao = {
      ...RESPOSTA_DE_EXEMPLO,
      mapa: { ...RESPOSTA_DE_EXEMPLO.mapa, diferenca: -600, reconciliado: false, nPendentes: 1 },
      abertura: { diferenca: -600, texto: 'Um cheque de outubro ainda por descontar.' },
    };
    abrir('/demonstracao/exemplo', comExemplo(resposta));

    const mapa = await screen.findByRole('region', { name: 'Mapa de reconciliação' });
    expect(within(mapa).getByRole('status').textContent).toBe(
      eur('Não bate certo: falta explicar -6,00 €.'),
    );
    expect(within(mapa).getByText('1 pendente a 30/11/2026.')).toBeTruthy();
    expect(
      // O getByText junta os espaços (os inseparáveis também) num espaço normal.
      within(mapa).getByText(
        'Diferença de abertura de -6,00 €: Um cheque de outubro ainda por descontar.',
      ),
    ).toBeTruthy();
  });

  it('mostra os avisos gerais no topo', async () => {
    abrir('/demonstracao/exemplo', comExemplo());

    const avisos = await screen.findByRole('region', { name: 'Avisos' });
    expect(avisos.textContent).toContain('A conta 12101 foi escolhida pelo IBAN do extrato.');
  });

  it('sem avisos gerais, não mostra a secção', async () => {
    abrir('/demonstracao/exemplo', comExemplo({ ...RESPOSTA_DE_EXEMPLO, avisos: [] }));
    await screen.findByRole('heading', { name: 'Mapa de reconciliação' });

    expect(screen.queryByRole('region', { name: 'Avisos' })).toBeNull();
  });

  it('mostra cada extrato lido, com o período, os saldos, os avisos e os movimentos', async () => {
    const extrato = RESPOSTA_DE_EXEMPLO.extratos[0]!;
    const comAviso: RespostaReconciliacaoDemonstracao = {
      ...RESPOSTA_DE_EXEMPLO,
      extratos: [
        extrato,
        {
          ...extrato,
          ficheiro: 'dezembro.sta',
          formato: 'mt940',
          banco: undefined,
          iban: undefined,
          movimentos: [extrato.movimentos[0]!],
          avisos: [{ origem: 'extrato', tipo: 'repetido', texto: 'Há 1 movimento repetido.' }],
        },
      ],
    };
    abrir('/demonstracao/exemplo', comExemplo(comAviso));

    const extratos = await screen.findByRole('region', { name: 'Extratos lidos' });
    const [pdf, mt940] = within(extratos).getAllByRole('article');
    expect(pdf!.textContent).toContain('PDF com texto');
    expect(pdf!.textContent).toContain('Banco Fictício');
    expect(pdf!.textContent).toContain('PT50 0000 0000 0000 0000 0000 0');
    expect(pdf!.textContent).toContain('01/11/2026 a 30/11/2026');
    expect(pdf!.textContent).toContain(eur('12 500,00 €'));
    expect(pdf!.textContent).toContain('Sem avisos: os saldos batem com os movimentos.');
    await userEvent.click(within(pdf!).getByText('Ver os 8 movimentos'));
    expect(within(pdf!).getByRole('row', { name: /COMISSAO MANUTENCAO CONTA/ }).textContent).toBe(
      eur('10/11/2026COMISSAO MANUTENCAO CONTA-12,30 €'),
    );

    expect(mt940!.textContent).toContain('MT940');
    expect(mt940!.textContent).not.toContain('IBAN');
    expect(mt940!.textContent).toContain('Há 1 movimento repetido.');
    expect(within(mt940!).getByText('Ver o movimento')).toBeTruthy();
  });

  it('diz que um PDF lido por OCR é digitalizado', async () => {
    const extrato = RESPOSTA_DE_EXEMPLO.extratos[0]!;
    const porOcr: RespostaReconciliacaoDemonstracao = {
      ...RESPOSTA_DE_EXEMPLO,
      extratos: [
        {
          ...extrato,
          avisos: [{ origem: 'extrato', tipo: 'leitura-ocr', texto: 'Lido por OCR.' }],
        },
      ],
    };
    abrir('/demonstracao/exemplo', comExemplo(porOcr));

    const extratos = await screen.findByRole('region', { name: 'Extratos lidos' });
    const [pdf] = within(extratos).getAllByRole('article');
    expect(pdf!.textContent).toContain('PDF digitalizado (lido por OCR)');
    expect(pdf!.textContent).not.toContain('PDF com texto');
  });

  it('mostra os que bateram certo, um para um e vários para um', async () => {
    abrir('/demonstracao/exemplo', comExemplo());

    const bateram = await screen.findByRole('region', { name: 'Bateram certo' });
    await userEvent.click(within(bateram).getByText('Ver os 4 emparelhamentos'));
    const grupo = within(bateram).getByRole('row', { name: /Vários para um/ });
    expect(grupo.textContent).toContain(eur('12/11/2026 · PAG FORNECEDOR C FT 12 · -300,00 €'));
    expect(grupo.textContent).toContain(eur('12/11/2026 · PAG FORNECEDOR C FT 13 · -500,00 €'));
    expect(grupo.textContent).toContain(
      eur(
        '12/11/2026 · Diário 5, doc. 11/0003 · Pagamento fornecedor C (FT 12 e FT 13) · -800,00 €',
      ),
    );
  });

  it('sem emparelhamentos, diz que nada bateu certo', async () => {
    abrir('/demonstracao/exemplo', comExemplo({ ...RESPOSTA_DE_EXEMPLO, emparelhamentos: [] }));

    const bateram = await screen.findByRole('region', { name: 'Bateram certo' });
    expect(bateram.textContent).toContain('Nenhum movimento bateu certo com a contabilidade.');
  });

  it('R11: mostra os pendentes de cada lado, com a nota e as sugestões', async () => {
    abrir('/demonstracao/exemplo', comExemplo());

    const pendentes = await screen.findByRole('region', { name: 'Pendentes' });
    const doBanco = within(pendentes).getByRole('table', {
      name: 'No banco, por lançar na contabilidade',
    });
    expect(within(doBanco).getAllByRole('row')).toHaveLength(5);
    expect(within(doBanco).getByRole('row', { name: /COMISSAO/ }).textContent).toContain(
      'Sem par.',
    );
    expect(within(doBanco).getByRole('row', { name: /PAG SERVICOS TPA/ }).textContent).toContain(
      'lançado na contabilidade em 02/12/2026',
    );
    expect(within(doBanco).getByRole('row', { name: /DEPOSITO/ }).textContent).toContain(
      'dígitos trocados',
    );

    const daContab = within(pendentes).getByRole('table', {
      name: 'Na contabilidade, por movimentar no banco',
    });
    const duplicado = within(daContab).getByRole('row', { name: /doc\. 11\/0007/ });
    expect(duplicado.textContent).toContain('Possível lançamento duplicado');
    expect(duplicado.textContent).toContain(eur('2 500,00 €'));
  });

  it('marca os pendentes prováveis e os do período anterior', async () => {
    const [primeiro, ...resto] = RESPOSTA_DE_EXEMPLO.pendentes;
    abrir(
      '/demonstracao/exemplo',
      comExemplo({
        ...RESPOSTA_DE_EXEMPLO,
        pendentes: [{ ...primeiro!, provavel: true, anterior: true }, ...resto],
      }),
    );

    const pendentes = await screen.findByRole('region', { name: 'Pendentes' });
    const linha = within(pendentes).getByRole('row', { name: /COMISSAO/ });
    expect(linha.textContent).toContain('Provável, a confirmar');
    expect(linha.textContent).toContain('Do período anterior');
  });

  it('sem pendentes de um lado, diz que não há nenhum', async () => {
    abrir(
      '/demonstracao/exemplo',
      comExemplo({
        ...RESPOSTA_DE_EXEMPLO,
        pendentes: RESPOSTA_DE_EXEMPLO.pendentes.filter((p) => p.lado === 'banco'),
      }),
    );

    const pendentes = await screen.findByRole('region', { name: 'Pendentes' });
    expect(
      within(pendentes).getByRole('heading', {
        name: 'Na contabilidade, por movimentar no banco (0)',
      }),
    ).toBeTruthy();
    expect(within(pendentes).getByText('Nenhum.')).toBeTruthy();
  });

  it('descarrega o MT940 dos extratos em PDF, com o nome e o conteúdo da API', async () => {
    const blobs: Blob[] = [];
    // O jsdom não tem estas duas funções.
    URL.createObjectURL = (blob: Blob) => {
      blobs.push(blob);
      return 'blob:servidor.test/1';
    };
    URL.revokeObjectURL = () => {};
    const cliques: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      cliques.push(this);
    });
    abrir('/demonstracao/exemplo', comExemplo());

    const mt940 = await screen.findByRole('region', { name: 'MT940 para o Primavera' });
    await userEvent.click(
      within(mt940).getByRole('button', { name: 'Descarregar extrato-novembro.sta' }),
    );

    expect(cliques.map((a) => a.download)).toEqual(['extrato-novembro.sta']);
    expect(await blobs[0]?.text()).toBe(RESPOSTA_DE_EXEMPLO.mt940[0]!.conteudo);
  });

  it('com os extratos já em MT940, diz que não há nada a converter', async () => {
    abrir('/demonstracao/exemplo', comExemplo({ ...RESPOSTA_DE_EXEMPLO, mt940: [] }));

    const mt940 = await screen.findByRole('region', { name: 'MT940 para o Primavera' });
    expect(mt940.textContent).toContain('não há nada a converter');
    expect(within(mt940).queryByRole('button')).toBeNull();
  });

  it('leva de volta ao ecrã de carregar', async () => {
    abrir('/demonstracao/exemplo', comExemplo());

    await userEvent.click(await screen.findByRole('link', { name: 'Carregar outros ficheiros' }));
    expect(await screen.findByRole('button', { name: 'Reconciliar' })).toBeTruthy();
  });
});
