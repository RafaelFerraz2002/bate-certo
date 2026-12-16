// Uma resposta de exemplo que cumpre o contrato da demonstração (#189), para a web trabalhar antes de
// a API ter as rotas e para os testes dos ecrãs. Tudo inventado (ADR-004): a empresa, o banco, o
// IBAN (com o dígito de controlo errado de propósito), os movimentos e os textos. Os textos das
// notas, sugestões e avisos imitam os do domínio, mas na demonstração vêm sempre da API.
//
// Os números batem certo entre si, como o mapa da API os daria (R10): o saldo do banco mais os
// pendentes dá o saldo da contabilidade, e um teste confere-o. Os casos: uma comissão por lançar,
// um cheque por descontar, um pagamento agrupado (vários para um), dígitos trocados, sinal trocado,
// um recebimento lançado duas vezes e um pagamento lançado na contabilidade depois da data.
import type { RespostaReconciliacaoDemonstracao } from '@bate-certo/contratos';

const MT940_DE_EXEMPLO = [
  ':20:BATECERTO',
  ':25:PT50000000000000000000000',
  ':28C:1/1',
  ':60F:C261031EUR12500,00',
  ':61:2611031103C2500,00NTRFNONREF',
  ':86:TRF RECEBIDA CLIENTE A',
  ':62F:C261130EUR13611,15',
  '-',
].join('\r\n');

export const RESPOSTA_DE_EXEMPLO: RespostaReconciliacaoDemonstracao = {
  empresa: { nome: 'Padaria do Exemplo, Lda.', anoFiscal: 2026 },
  conta: { codigo: '12101', descricao: 'Banco Fictício, depósitos à ordem', sugerida: true },
  referencia: '2026-11-30',
  extratos: [
    {
      ficheiro: 'extrato-novembro.pdf',
      formato: 'pdf',
      banco: 'Banco Fictício',
      iban: 'PT50 0000 0000 0000 0000 0000 0',
      inicio: '2026-11-01',
      fim: '2026-11-30',
      saldoInicial: 1_250_000,
      saldoFinal: 1_361_115,
      movimentos: [
        {
          id: 'm1',
          data: '2026-11-03',
          dataValor: '2026-11-03',
          valor: 250_000,
          descritivo: 'TRF RECEBIDA CLIENTE A',
        },
        {
          id: 'm2',
          data: '2026-11-05',
          dataValor: '2026-11-05',
          valor: -45_000,
          descritivo: 'PAG FORNECEDOR B',
        },
        {
          id: 'm3',
          data: '2026-11-10',
          dataValor: '2026-11-10',
          valor: -1_230,
          descritivo: 'COMISSAO MANUTENCAO CONTA',
        },
        {
          id: 'm4',
          data: '2026-11-12',
          dataValor: '2026-11-12',
          valor: -30_000,
          descritivo: 'PAG FORNECEDOR C FT 12',
        },
        {
          id: 'm5',
          data: '2026-11-12',
          dataValor: '2026-11-12',
          valor: -50_000,
          descritivo: 'PAG FORNECEDOR C FT 13',
        },
        {
          id: 'm6',
          data: '2026-11-20',
          dataValor: '2026-11-20',
          valor: 12_345,
          descritivo: 'DEPOSITO NUMERARIO',
        },
        {
          id: 'm7',
          data: '2026-11-25',
          dataValor: '2026-11-25',
          valor: -20_000,
          descritivo: 'TRF ENVIADA FORNECEDOR E',
        },
        {
          id: 'm8',
          data: '2026-11-29',
          dataValor: '2026-11-29',
          valor: -5_000,
          descritivo: 'PAG SERVICOS TPA',
        },
      ],
      avisos: [],
    },
  ],
  linhas: [
    {
      id: 'l1',
      data: '2026-11-03',
      valor: 250_000,
      descricao: 'Recebimento cliente A',
      diario: '5',
      numeroDocumento: '11/0001',
    },
    {
      id: 'l2',
      data: '2026-11-05',
      valor: -45_000,
      descricao: 'Pagamento fornecedor B',
      diario: '5',
      numeroDocumento: '11/0002',
    },
    {
      id: 'l3',
      data: '2026-11-12',
      valor: -80_000,
      descricao: 'Pagamento fornecedor C (FT 12 e FT 13)',
      diario: '5',
      numeroDocumento: '11/0003',
    },
    {
      id: 'l4',
      data: '2026-11-20',
      valor: 12_435,
      descricao: 'Depósito de numerário',
      diario: '5',
      numeroDocumento: '11/0004',
    },
    {
      id: 'l5',
      data: '2026-11-25',
      valor: 20_000,
      descricao: 'Transferência fornecedor E',
      diario: '5',
      numeroDocumento: '11/0005',
    },
    {
      id: 'l6',
      data: '2026-11-28',
      valor: -150_000,
      descricao: 'Cheque n.º 1001 a fornecedor D',
      diario: '5',
      numeroDocumento: '11/0006',
    },
    {
      id: 'l7',
      data: '2026-11-04',
      valor: 250_000,
      descricao: 'Recebimento cliente A',
      diario: '5',
      numeroDocumento: '11/0007',
    },
    {
      id: 'l8',
      data: '2026-12-02',
      valor: -5_000,
      descricao: 'Serviços TPA de novembro',
      diario: '5',
      numeroDocumento: '12/0001',
    },
  ],
  emparelhamentos: [
    { tipo: 'um-para-um', movimentos: ['m1'], linhas: ['l1'] },
    { tipo: 'um-para-um', movimentos: ['m2'], linhas: ['l2'] },
    { tipo: 'varios-para-um', movimentos: ['m4', 'm5'], linhas: ['l3'] },
    { tipo: 'um-para-um', movimentos: ['m8'], linhas: ['l8'] },
  ],
  pendentes: [
    { lado: 'banco', id: 'm3', provavel: false, anterior: false, sugestoes: [] },
    {
      lado: 'banco',
      id: 'm6',
      provavel: false,
      anterior: false,
      sugestoes: [
        {
          tipo: 'valor',
          texto:
            'Valor quase igual: 123,45 € no banco e 124,35 € na contabilidade (dígitos trocados).',
          movimentos: ['m6'],
          linhas: ['l4'],
        },
      ],
    },
    {
      lado: 'banco',
      id: 'm7',
      provavel: false,
      anterior: false,
      sugestoes: [
        {
          tipo: 'sinal',
          texto:
            'Sinal trocado: 200,00 € saíram do banco e a contabilidade tem uma entrada do mesmo valor.',
          movimentos: ['m7'],
          linhas: ['l5'],
        },
      ],
    },
    {
      lado: 'banco',
      id: 'm8',
      nota: { tipo: 'lancado-depois', texto: 'lançado na contabilidade em 02/12/2026' },
      provavel: false,
      anterior: false,
      sugestoes: [],
    },
    {
      lado: 'contabilidade',
      id: 'l4',
      provavel: false,
      anterior: false,
      sugestoes: [
        {
          tipo: 'valor',
          texto:
            'Valor quase igual: 123,45 € no banco e 124,35 € na contabilidade (dígitos trocados).',
          movimentos: ['m6'],
          linhas: ['l4'],
        },
      ],
    },
    {
      lado: 'contabilidade',
      id: 'l5',
      provavel: false,
      anterior: false,
      sugestoes: [
        {
          tipo: 'sinal',
          texto:
            'Sinal trocado: 200,00 € saíram do banco e a contabilidade tem uma entrada do mesmo valor.',
          movimentos: ['m7'],
          linhas: ['l5'],
        },
      ],
    },
    { lado: 'contabilidade', id: 'l6', provavel: false, anterior: false, sugestoes: [] },
    {
      lado: 'contabilidade',
      id: 'l7',
      provavel: false,
      anterior: false,
      sugestoes: [
        {
          tipo: 'duplicado',
          texto:
            'Possível lançamento duplicado: igual ao documento 11/0001, que já bateu certo com o banco.',
          movimentos: ['m1'],
          linhas: ['l7', 'l1'],
        },
      ],
    },
  ],
  mapa: {
    saldoBanco: 1_361_115,
    saldoContab: 1_507_435,
    pendContabD: 282_435,
    pendContabC: 150_000,
    pendBancoC: 12_345,
    pendBancoD: 26_230,
    saldoCalculado: 1_507_435,
    diferenca: 0,
    reconciliado: true,
    nPendentes: 8,
  },
  mt940: [{ nome: 'extrato-novembro.sta', conteudo: MT940_DE_EXEMPLO }],
  avisos: [
    {
      origem: 'conta',
      tipo: 'conta-sugerida',
      texto: 'A conta 12101 foi escolhida pelo IBAN do extrato. Confirma que é a conta certa.',
    },
  ],
};
