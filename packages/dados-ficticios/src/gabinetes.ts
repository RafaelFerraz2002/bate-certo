// Gabinetes, empresas e contas bancárias fictícios (ADR-005, secção 7): sempre dois gabinetes e, em
// cada um, pelo menos duas empresas, para que "A não vê nada de B" seja sempre testável (R3).

import type { Aleatorio } from './aleatorio.ts';
import { BANCOS, ibanFicticio, nifFicticio, type Banco } from './identificadores.ts';

export interface ContaBancariaFicticia {
  readonly id: string;
  readonly iban: string;
  readonly banco: Banco;
  /** A subconta da 12 (depósitos à ordem) que corresponde a esta conta na contabilidade. */
  readonly contaContabilistica: string;
}

export interface EmpresaFicticia {
  readonly id: string;
  readonly nome: string;
  readonly nif: string;
  readonly contas: readonly ContaBancariaFicticia[];
}

export interface GabineteFicticio {
  readonly id: string;
  readonly nome: string;
  readonly nif: string;
  readonly empresas: readonly EmpresaFicticia[];
}

/**
 * O máximo de empresas por gabinete: os nomes combinam-se de listas pequenas (300 nomes distintos,
 * partilhados pelos dois gabinetes), e com mais deixava de haver nomes novos.
 */
export const MAXIMO_EMPRESAS_POR_GABINETE = 50;

export interface OpcoesGabinetes {
  /** Quantas empresas em cada gabinete (de 2 a 50; por omissão, 2 ou 3). */
  readonly empresasPorGabinete?: number;
}

const NOMES_GABINETES = ['Contas Claras', 'Balanço Certo', 'Razão e Saldo', 'Partidas Dobradas'];
const ATIVIDADES = [
  'Padaria',
  'Oficina',
  'Talho',
  'Papelaria',
  'Restaurante',
  'Carpintaria',
  'Farmácia',
  'Construções',
  'Transportes',
  'Mercearia',
];
const NOMES = [
  'Sol Nascente',
  'Vale Verde',
  'Pinhal Manso',
  'Rio Sereno',
  'Monte Alto',
  'Ribeira Fria',
  'Quinta Nova',
  'Lua Cheia',
  'Ponte Velha',
  'Cerro Azul',
];
const FORMAS = ['Lda', 'Unipessoal Lda', 'S.A.'];

/** Dois gabinetes fictícios, cada um com as suas empresas e contas. Nada se repete entre eles. */
export function gerarGabinetes(
  aleatorio: Aleatorio,
  opcoes: OpcoesGabinetes = {},
): readonly GabineteFicticio[] {
  const { empresasPorGabinete } = opcoes;
  if (
    empresasPorGabinete !== undefined &&
    !(
      Number.isInteger(empresasPorGabinete) &&
      empresasPorGabinete >= 2 &&
      empresasPorGabinete <= MAXIMO_EMPRESAS_POR_GABINETE
    )
  ) {
    throw new RangeError(
      `Cada gabinete tem de 2 (ADR-005, secção 7) a ${MAXIMO_EMPRESAS_POR_GABINETE} empresas (recebido: ${empresasPorGabinete}).`,
    );
  }
  const unico = criarUnicos(aleatorio);
  const nomesGabinete = aleatorio.baralhar(NOMES_GABINETES);
  const gabinetes = [1, 2].map((g) => {
    const quantas = empresasPorGabinete ?? aleatorio.inteiro(2, 3);
    const empresas = Array.from({ length: quantas }, (_, i) =>
      gerarEmpresa(aleatorio, unico, `${g}-${i + 1}`),
    );
    return Object.freeze({
      id: `gabinete-${g}`,
      nome: `Gabinete ${nomesGabinete[g - 1] ?? g}, Lda`,
      nif: unico.nif(),
      empresas: Object.freeze(empresas),
    });
  });
  return Object.freeze(gabinetes);
}

function gerarEmpresa(aleatorio: Aleatorio, unico: Unicos, id: string): EmpresaFicticia {
  const contas = Array.from({ length: aleatorio.inteiro(1, 3) }, (_, i) => {
    const banco = aleatorio.escolher(BANCOS);
    return Object.freeze({
      id: `conta-${id}-${i + 1}`,
      iban: unico.iban(banco.codigo),
      banco,
      contaContabilistica: `120${i + 1}`,
    });
  });
  return Object.freeze({
    id: `empresa-${id}`,
    nome: unico.nome(),
    nif: unico.nif(),
    contas: Object.freeze(contas),
  });
}

interface Unicos {
  nif(): string;
  iban(codigoBanco: string): string;
  nome(): string;
}

/** Geradores que nunca repetem um valor dentro do mesmo conjunto de gabinetes. */
function criarUnicos(aleatorio: Aleatorio): Unicos {
  const vistos = new Set<string>();
  const novo = (gerar: () => string): string => {
    for (;;) {
      const valor = gerar();
      if (!vistos.has(valor)) {
        vistos.add(valor);
        return valor;
      }
    }
  };
  return {
    nif: () => novo(() => nifFicticio(aleatorio, '5')),
    iban: (codigo) => novo(() => ibanFicticio(aleatorio, codigo)),
    nome: () =>
      novo(
        () =>
          `${aleatorio.escolher(ATIVIDADES)} ${aleatorio.escolher(NOMES)}, ${aleatorio.escolher(FORMAS)}`,
      ),
  };
}
