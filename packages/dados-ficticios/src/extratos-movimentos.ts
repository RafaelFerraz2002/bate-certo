// Os movimentos de um extrato fictício (#63): descritivos plausíveis, em maiúsculas e sem acentos como
// os bancos os escrevem, com entidades sempre inventadas. Ainda sem saldos: esses calculam-se ao montar
// o extrato (extratos.ts).

import { cents, percentagem, type Cents } from '@bate-certo/dinheiro';

import type { Aleatorio } from './aleatorio.ts';
import { diasEntre, somarDias, type DataFicticia } from './datas.ts';
import type { TipoMovimento } from './extratos.ts';
import { referenciaFicticia } from './identificadores.ts';

/** Um movimento ainda sem o saldo corrente. */
export interface MovimentoBruto {
  readonly dataLancamento: DataFicticia;
  readonly dataValor: DataFicticia;
  readonly valor: Cents;
  readonly descritivo: string;
  readonly tipo: TipoMovimento;
}

const ATIVIDADES = [
  'PADARIA',
  'OFICINA',
  'TALHO',
  'PAPELARIA',
  'CARPINTARIA',
  'MERCEARIA',
  'TRANSPORTES',
];
const NOMES = [
  'SOL NASCENTE',
  'VALE VERDE',
  'PINHAL MANSO',
  'RIO SERENO',
  'MONTE ALTO',
  'LUA CHEIA',
];
const FORMAS = ['LDA', 'UNIP LDA', 'SA'];
const CREDORES = [
  'AGUAS DO VALE VERDE',
  'LUZ DO MONTE ALTO',
  'TELECOM RIO SERENO',
  'GAS PINHAL MANSO',
  'SEGUROS CERRO AZUL',
];
const SERVICOS = ['AGUA', 'ELECTRICIDADE', 'TELEFONE', 'CONDOMINIO', 'RENDA'];

function entidade(aleatorio: Aleatorio): string {
  return `${aleatorio.escolher(ATIVIDADES)} ${aleatorio.escolher(NOMES)} ${aleatorio.escolher(FORMAS)}`;
}

function algarismos(aleatorio: Aleatorio, quantos: number): string {
  return Array.from({ length: quantos }, () => aleatorio.inteiro(0, 9)).join('');
}

/** Às vezes, o número do documento a que o movimento se refere (`FT 2026/123`). */
function documento(aleatorio: Aleatorio, dia: DataFicticia): string {
  if (!aleatorio.sorte(0.4)) return '';
  return ` ${aleatorio.escolher(['FT', 'FR', 'NC'])} ${dia.ano}/${aleatorio.inteiro(1, 999)}`;
}

interface Modelo {
  readonly tipo: TipoMovimento;
  readonly minimo: number;
  readonly maximo: number;
  readonly descritivo: (aleatorio: Aleatorio, dia: DataFicticia) => string;
}

const MODELOS: Readonly<Record<Exclude<TipoMovimento, 'comissao' | 'imposto-selo'>, Modelo>> = {
  'transferencia-recebida': {
    tipo: 'transferencia-recebida',
    minimo: 10_000,
    maximo: 500_000,
    descritivo: (a, dia) => `TRF CRED SEPA+ DE ${entidade(a)}${documento(a, dia)}`,
  },
  'transferencia-emitida': {
    tipo: 'transferencia-emitida',
    minimo: -400_000,
    maximo: -5_000,
    descritivo: (a, dia) => `TRF P/ ${entidade(a)}${documento(a, dia)}`,
  },
  'debito-direto': {
    tipo: 'debito-direto',
    minimo: -20_000,
    maximo: -500,
    descritivo: (a) => `DD ${a.escolher(CREDORES)} REF ${referenciaFicticia(a)}`,
  },
  'pagamento-servicos': {
    tipo: 'pagamento-servicos',
    minimo: -30_000,
    maximo: -1_000,
    descritivo: (a) =>
      `PAG SERV ${a.escolher(SERVICOS)} ENT ${algarismos(a, 5)} REF ${referenciaFicticia(a)}`,
  },
  deposito: {
    tipo: 'deposito',
    minimo: 5_000,
    maximo: 200_000,
    descritivo: () => 'DEP NUMERARIO',
  },
  levantamento: {
    tipo: 'levantamento',
    minimo: -20_000,
    maximo: -2_000,
    descritivo: () => 'LEV ATM',
  },
};

const TIPOS_SIMPLES = Object.keys(MODELOS) as (keyof typeof MODELOS)[];

function movimentoDe(
  aleatorio: Aleatorio,
  modelo: Modelo,
  dia: DataFicticia,
  valor: Cents,
  descritivo: string,
): MovimentoBruto {
  return {
    dataLancamento: dia,
    dataValor: somarDias(dia, aleatorio.inteiro(0, 3)),
    valor,
    descritivo,
    tipo: modelo.tipo,
  };
}

/** Uma comissão e, logo a seguir, o imposto do selo: 4 % da comissão, no mesmo dia. */
function comissaoComSelo(aleatorio: Aleatorio, dia: DataFicticia): MovimentoBruto[] {
  const comissao = cents(-aleatorio.inteiro(100, 1_500));
  const selo = cents(0 - percentagem(cents(0 - comissao), '4'));
  return [
    {
      dataLancamento: dia,
      dataValor: dia,
      valor: comissao,
      descritivo: 'COMISSAO MANUTENCAO CONTA',
      tipo: 'comissao',
    },
    {
      dataLancamento: dia,
      dataValor: dia,
      valor: selo,
      descritivo: 'IMPOSTO SELO S/ COMISSAO',
      tipo: 'imposto-selo',
    },
  ];
}

/** Os movimentos que repetem o mesmo valor e sentido (por exemplo, salários iguais). */
function repetidos(aleatorio: Aleatorio, quantos: number, dias: readonly DataFicticia[]) {
  const modelo =
    MODELOS[
      aleatorio.escolher([
        'transferencia-emitida',
        'debito-direto',
        'transferencia-recebida',
      ] as const)
    ];
  const valor = cents(aleatorio.inteiro(modelo.minimo, modelo.maximo) || modelo.maximo);
  const nome = modelo.descritivo(aleatorio, dias[0] as DataFicticia);
  return dias.slice(0, quantos).map((dia) => movimentoDe(aleatorio, modelo, dia, valor, nome));
}

export interface PedidoMovimentos {
  readonly inicio: DataFicticia;
  readonly fim: DataFicticia;
  readonly quantos: number;
  readonly valoresRepetidos: number;
}

/** `quantos` movimentos (no mínimo os repetidos) em [inicio, fim], por ordem de data de lançamento. */
export function gerarMovimentos(aleatorio: Aleatorio, pedido: PedidoMovimentos): MovimentoBruto[] {
  const { inicio, fim, valoresRepetidos } = pedido;
  if (!Number.isSafeInteger(valoresRepetidos) || valoresRepetidos < 0) {
    throw new RangeError(
      `valoresRepetidos tem de ser um inteiro não negativo (recebido: ${valoresRepetidos}).`,
    );
  }
  const total = Math.max(pedido.quantos, valoresRepetidos);
  const diasDoPeriodo = diasEntre(inicio, fim) + 1;
  const umDia = (): DataFicticia => somarDias(inicio, aleatorio.inteiro(0, diasDoPeriodo - 1));

  const grupos: MovimentoBruto[][] = [];
  if (valoresRepetidos > 0) {
    const dias = Array.from({ length: valoresRepetidos }, umDia);
    // Um a um: com muitos repetidos, um argumento por grupo passava o limite da pilha.
    for (const movimento of repetidos(aleatorio, valoresRepetidos, dias)) grupos.push([movimento]);
  }
  let falta = total - valoresRepetidos;
  while (falta > 0) {
    const dia = umDia();
    if (falta >= 2 && aleatorio.sorte(0.12)) {
      grupos.push(comissaoComSelo(aleatorio, dia));
      falta -= 2;
    } else {
      const modelo = MODELOS[aleatorio.escolher(TIPOS_SIMPLES)];
      const valor = cents(aleatorio.inteiro(modelo.minimo, modelo.maximo));
      grupos.push([movimentoDe(aleatorio, modelo, dia, valor, modelo.descritivo(aleatorio, dia))]);
      falta -= 1;
    }
  }
  // A ordenação é estável: o selo fica logo a seguir à comissão.
  return grupos
    .map((grupo, ordem) => ({ grupo, ordem, dia: grupo[0]?.dataLancamento ?? inicio }))
    .sort((a, b) => diasEntre(b.dia, a.dia) || a.ordem - b.ordem)
    .flatMap(({ grupo }) => grupo);
}
