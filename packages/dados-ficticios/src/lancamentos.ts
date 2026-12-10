// Lançamentos fictícios da contabilidade (#63): sempre equilibrados (débito = crédito, R9), incluindo
// o "espelho" de um extrato na conta 12, com desvios configuráveis para os testes do emparelhamento.

import { cents, percentagem, somar, type Cents } from '@bate-certo/dinheiro';

import type { Aleatorio } from './aleatorio.ts';
import { data, diasEntre, diasNoMes, somarDias, type DataFicticia } from './datas.ts';
import type { ExtratoFicticio, MovimentoFicticio, TipoMovimento } from './extratos.ts';

export interface LinhaLancamentoFicticia {
  /** A conta do SNC (por exemplo, 1201, 6241, 2211). */
  readonly conta: string;
  readonly lado: 'D' | 'C';
  /** Sempre maior do que zero; o sentido está no `lado`. */
  readonly valor: Cents;
  readonly descricao: string;
}

export interface LancamentoFicticio {
  readonly diario: string;
  readonly data: DataFicticia;
  readonly numeroDocumento: string;
  readonly descricao: string;
  /** R9: a soma das linhas a débito é igual à das linhas a crédito. */
  readonly linhas: readonly LinhaLancamentoFicticia[];
  /** Só no espelho de um extrato: a posição do movimento que este lançamento espelha. */
  readonly movimento?: number;
}

export interface OpcoesLancamentos {
  readonly inicio?: DataFicticia;
  readonly fim?: DataFicticia;
  /** Quantos lançamentos (por omissão, entre 5 e 15). */
  readonly quantidade?: number;
}

/**
 * Como um lançamento do espelho se afasta do movimento do extrato:
 * - `outro-mes`: lançado com a data de outro mês;
 * - `em-falta`: não foi lançado;
 * - `valor-diferente`: lançado com outro valor;
 * - `sinal-trocado`: lançado do lado contrário na conta 12.
 */
export type DesvioEspelho = 'outro-mes' | 'em-falta' | 'valor-diferente' | 'sinal-trocado';

export interface DesvioAplicado {
  /** A posição do movimento em `ExtratoFicticio.movimentos`. */
  readonly movimento: number;
  readonly desvio: DesvioEspelho;
}

export interface OpcoesEspelho {
  /** Desvios pedidos, movimento a movimento. */
  readonly desvios?: readonly DesvioAplicado[];
}

export interface EspelhoFicticio {
  readonly lancamentos: readonly LancamentoFicticio[];
  /** Os desvios aplicados, para o teste saber o que esperar. */
  readonly desvios: readonly DesvioAplicado[];
}

// ⚠️ Tudo o que está abaixo é inventado e por validar com o gabinete: os códigos dos diários (BCO,
// CMP, VND, CXA), a forma do número de documento e as contas de contrapartida (o gabinete usa, por
// exemplo, 622714 para comissões, mas as restantes contas são só plausíveis no SNC).

const ANO_POR_OMISSAO = 2026;
const TAXA_IVA = '23';
const BANCOS_12 = ['1201', '1202', '1203'] as const;
const GASTOS = ['6241', '6242', '6261', '6262', '6221'] as const;

type Linha = Omit<LinhaLancamentoFicticia, 'descricao'> & { readonly descricao?: string };

interface Modelo {
  readonly diario: string;
  readonly descricao: string;
  readonly linhas: (aleatorio: Aleatorio) => Linha[];
}

const debito = (conta: string, valor: Cents): Linha => ({ conta, lado: 'D', valor });
const credito = (conta: string, valor: Cents): Linha => ({ conta, lado: 'C', valor });

function valorAoAcaso(aleatorio: Aleatorio, maximo = 400_000): Cents {
  return cents(aleatorio.inteiro(100, maximo));
}

/** Uma base e o IVA a 23 % (⚠️ taxa de exemplo, sem os escalões reais), nunca menor do que 1 cêntimo. */
function ivaDe(base: Cents): Cents {
  const iva = percentagem(base, TAXA_IVA);
  return iva > 0 ? iva : cents(1);
}

function baseComIva(aleatorio: Aleatorio): { base: Cents; iva: Cents; total: Cents } {
  const base = valorAoAcaso(aleatorio);
  const iva = ivaDe(base);
  return { base, iva, total: somar([base, iva]) };
}

const MODELOS: readonly Modelo[] = [
  {
    diario: 'CMP',
    descricao: 'Compra a fornecedor com IVA',
    linhas: (a) => {
      const { base, iva, total } = baseComIva(a);
      return [debito(a.escolher(GASTOS), base), debito('2432', iva), credito('2211', total)];
    },
  },
  {
    diario: 'CMP',
    descricao: 'Compra a fornecedor sem IVA',
    linhas: (a) => {
      const valor = valorAoAcaso(a);
      return [debito(a.escolher(GASTOS), valor), credito('2212', valor)];
    },
  },
  {
    diario: 'VND',
    descricao: 'Venda a cliente com IVA',
    linhas: (a) => {
      const { base, iva, total } = baseComIva(a);
      return [debito('2111', total), credito('711', base), credito('2433', iva)];
    },
  },
  {
    diario: 'VND',
    descricao: 'Venda de mercadorias e serviços com IVA',
    linhas: (a) => {
      const { base, iva } = baseComIva(a);
      const prestacao = valorAoAcaso(a, 100_000);
      const ivaTotal = somar([iva, ivaDe(prestacao)]);
      return [
        debito('2112', somar([base, prestacao, ivaTotal])),
        credito('711', base),
        credito('721', prestacao),
        credito('2433', ivaTotal),
      ];
    },
  },
  {
    diario: 'BCO',
    descricao: 'Recebimento de cliente',
    linhas: (a) => {
      const valor = valorAoAcaso(a);
      return [debito(a.escolher(BANCOS_12), valor), credito('2111', valor)];
    },
  },
  {
    diario: 'BCO',
    descricao: 'Pagamento a fornecedor',
    linhas: (a) => {
      const valor = valorAoAcaso(a);
      return [debito('2211', valor), credito(a.escolher(BANCOS_12), valor)];
    },
  },
  {
    diario: 'BCO',
    descricao: 'Depósito de numerário',
    linhas: (a) => {
      const valor = valorAoAcaso(a);
      return [debito(a.escolher(BANCOS_12), valor), credito('111', valor)];
    },
  },
  {
    diario: 'CXA',
    descricao: 'Gasto pago em caixa com IVA',
    linhas: (a) => {
      const { base, iva, total } = baseComIva(a);
      return [debito(a.escolher(GASTOS), base), debito('2432', iva), credito('111', total)];
    },
  },
];

function periodo(aleatorio: Aleatorio, opcoes: OpcoesLancamentos): [DataFicticia, DataFicticia] {
  const inicio = opcoes.inicio ?? data(ANO_POR_OMISSAO, aleatorio.inteiro(1, 12), 1);
  const fim = opcoes.fim ?? data(inicio.ano, inicio.mes, diasNoMes(inicio.ano, inicio.mes));
  if (diasEntre(inicio, fim) < 0) {
    throw new RangeError('O período dos lançamentos acaba antes de começar.');
  }
  return [inicio, fim];
}

function congelarLinhas(linhas: readonly Linha[], descricaoPorOmissao: string) {
  return Object.freeze(
    linhas.map((linha) =>
      Object.freeze({ ...linha, descricao: linha.descricao ?? descricaoPorOmissao }),
    ),
  );
}

export function gerarLancamentos(
  aleatorio: Aleatorio,
  opcoes: OpcoesLancamentos = {},
): readonly LancamentoFicticio[] {
  const [inicio, fim] = periodo(aleatorio, opcoes);
  const quantidade = opcoes.quantidade ?? aleatorio.inteiro(5, 15);
  if (!Number.isInteger(quantidade) || quantidade < 0) {
    throw new RangeError(
      `A quantidade de lançamentos tem de ser um inteiro não negativo: ${quantidade}.`,
    );
  }
  const dias = diasEntre(inicio, fim);
  const sorteados = Array.from({ length: quantidade }, () => ({
    modelo: aleatorio.escolher(MODELOS),
    data: somarDias(inicio, aleatorio.inteiro(0, dias)),
  })).sort((a, b) => diasEntre(b.data, a.data));
  // A numeração é sequencial em cada diário, por ordem de data.
  const contadores = new Map<string, number>();
  const lancamentos = sorteados.map(({ modelo, data: dia }) => {
    const numero = (contadores.get(modelo.diario) ?? 0) + 1;
    contadores.set(modelo.diario, numero);
    return Object.freeze({
      diario: modelo.diario,
      data: dia,
      numeroDocumento: `${modelo.diario} ${dia.ano}/${numero}`,
      descricao: modelo.descricao,
      linhas: congelarLinhas(modelo.linhas(aleatorio), modelo.descricao),
    });
  });
  return Object.freeze(lancamentos);
}

// ⚠️ Contrapartidas por tipo de movimento: plausíveis, não as do gabinete.
const CONTRAPARTIDAS: Readonly<Record<TipoMovimento, readonly string[]>> = {
  'transferencia-recebida': ['2111', '2112'],
  'transferencia-emitida': ['2211', '2212'],
  comissao: ['622714'],
  'imposto-selo': ['6318'],
  'debito-direto': ['2211', '6241', '6242'],
  'pagamento-servicos': ['2212', '6261', '6262'],
  deposito: ['111'],
  levantamento: ['111'],
};

function validarDesvios(extrato: ExtratoFicticio, desvios: readonly DesvioAplicado[]): void {
  const vistos = new Set<number>();
  for (const { movimento } of desvios) {
    if (!Number.isInteger(movimento) || movimento < 0 || movimento >= extrato.movimentos.length) {
      throw new RangeError(`Não há o movimento ${movimento} no extrato para lhe dar um desvio.`);
    }
    if (vistos.has(movimento)) {
      throw new RangeError(`Dois desvios para o mesmo movimento (${movimento}).`);
    }
    vistos.add(movimento);
  }
}

function mesSeguinte({ ano, mes, dia }: DataFicticia): DataFicticia {
  const [novoAno, novoMes] = mes === 12 ? [ano + 1, 1] : [ano, mes + 1];
  return data(novoAno, novoMes, Math.min(dia, diasNoMes(novoAno, novoMes)));
}

/** Outro valor positivo: mais, se houver margem nos `Cents`; senão, menos. */
function outroValor(aleatorio: Aleatorio, valor: Cents): Cents {
  const margem = Number.MAX_SAFE_INTEGER - valor;
  if (margem >= 1) return cents(valor + aleatorio.inteiro(1, Math.min(Math.max(1, valor), margem)));
  return cents(valor - aleatorio.inteiro(1, valor - 1));
}

function espelharMovimento(
  aleatorio: Aleatorio,
  extrato: ExtratoFicticio,
  posicao: number,
  desvio: DesvioEspelho | undefined,
): LancamentoFicticio {
  const movimento = extrato.movimentos[posicao] as MovimentoFicticio;
  // R5: o extrato fala do ponto de vista do banco; na conta 12 o dinheiro que entra é um débito.
  let ladoBanco: 'D' | 'C' = movimento.valor > 0 ? 'D' : 'C';
  if (desvio === 'sinal-trocado') ladoBanco = ladoBanco === 'D' ? 'C' : 'D';
  const ladoContrapartida = ladoBanco === 'D' ? 'C' : 'D';
  const absoluto = cents(Math.abs(movimento.valor));
  const valor = desvio === 'valor-diferente' ? outroValor(aleatorio, absoluto) : absoluto;
  const dia =
    desvio === 'outro-mes' ? mesSeguinte(movimento.dataLancamento) : movimento.dataLancamento;
  const contrapartida = aleatorio.escolher(CONTRAPARTIDAS[movimento.tipo]);
  return Object.freeze({
    diario: 'BCO',
    data: dia,
    numeroDocumento: `BCO ${dia.ano}/${posicao + 1}`,
    descricao: movimento.descritivo,
    linhas: congelarLinhas(
      [
        { conta: extrato.conta.contaContabilistica, lado: ladoBanco, valor },
        { conta: contrapartida, lado: ladoContrapartida, valor },
      ],
      movimento.descritivo,
    ),
    movimento: posicao,
  });
}

export function espelharExtrato(
  aleatorio: Aleatorio,
  extrato: ExtratoFicticio,
  opcoes: OpcoesEspelho = {},
): EspelhoFicticio {
  const desvios = [...(opcoes.desvios ?? [])].sort((a, b) => a.movimento - b.movimento);
  validarDesvios(extrato, desvios);
  const desvioDe = new Map(desvios.map((d) => [d.movimento, d.desvio]));
  const lancamentos = extrato.movimentos.flatMap((_, posicao) => {
    const desvio = desvioDe.get(posicao);
    return desvio === 'em-falta' ? [] : [espelharMovimento(aleatorio, extrato, posicao, desvio)];
  });
  return Object.freeze({
    lancamentos: Object.freeze(lancamentos),
    desvios: Object.freeze(desvios.map((d) => Object.freeze({ ...d }))),
  });
}
