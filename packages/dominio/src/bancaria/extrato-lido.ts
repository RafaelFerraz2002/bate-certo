// Portado da app Gabinete 1.10.30: app/parser.js (a forma da saída de parse: meta, rows, opening,
// closing, warnings e os estados das linhas) e app/recengine.js (mergeBank: o valor com sinal de
// cada linha). Mudanças: tipos explícitos e readonly; as correções da pessoa são um registo à parte
// (CorrecaoMovimento), em vez dos campos ref, expect, err, status, checked e prevStatus acrescentados
// às linhas; dinheiro em Cents; datas civis de comum; o saldo inicial e o final levam a origem; o
// valor de um movimento lido é sempre positivo (a app deixava passar o zero, como linha a rever).

import { cents, type Cents } from '@bate-certo/dinheiro';

import type { DataCivil } from '../comum/index.ts';

/**
 * O lado do movimento no extrato: `D` (débito, o dinheiro sai) ou `C` (crédito, o dinheiro entra).
 * É o ponto de vista do banco, o contrário do `Lado` das contas da contabilidade (`comum`): um
 * crédito no extrato é um débito na conta 12.
 */
export type LadoMovimento = 'D' | 'C';

/**
 * ⚠️ Provisório (nomes e significado como na app Gabinete): como o leitor confia numa linha.
 * - `ok`: o montante e o saldo lidos batem com a cadeia de saldos;
 * - `auto`: um deles bate e o outro foi corrigido pelo leitor (era igual ou parecido);
 * - `rever`: o resto; uma pessoa tem de confirmar a linha.
 */
export type EstadoLeitura = 'ok' | 'auto' | 'rever';

/** Onde estava a linha no documento, para a mostrar ao lado do original. */
export interface PosicaoNaPagina {
  /** O número da página, como o leitor a conta. */
  readonly pagina: number;
  /** O topo e o fundo da linha na página, nas unidades do leitor. */
  readonly topo: number;
  readonly fundo: number;
}

/** Uma linha do extrato, como o leitor a deixou. Não se altera: as correções ficam à parte. */
export interface MovimentoLido {
  /** O dia do movimento (data de lançamento). É a que conta para o mês (R10) e o emparelhamento (R6). */
  readonly dataLancamento: DataCivil;
  /** O dia em que o dinheiro conta para os juros, segundo o banco. */
  readonly dataValor: DataCivil;
  /** O montante, sempre maior do que zero; o sentido está no `lado`. */
  readonly valor: Cents;
  readonly lado: LadoMovimento;
  readonly descritivo: string;
  /**
   * O saldo da conta depois deste movimento, como o leitor o deixou: o que o extrato mostra ou, num
   * PDF, o que a reconciliação escolheu (o lido ou o corrigido pelas contas, como na app; decisão do
   * dono, 2026-12-12, #81). É o que a verificação (R4) confere linha a linha.
   */
  readonly saldoLido?: Cents;
  /** A confiança do leitor nesta linha, de 0 (nenhuma) a 1 (total). */
  readonly confianca: number;
  readonly estado: EstadoLeitura;
  readonly posicao?: PosicaoNaPagina;
  /** A data não se leu e o leitor preencheu-a (por exemplo, com a do movimento anterior). */
  readonly dataPreenchida: boolean;
}

/** O que o extrato diz sobre a conta e sobre ele próprio. Cada campo só existe se se leu. */
export interface MetadadosExtrato {
  readonly iban?: string;
  /** Se o dígito de controlo do IBAN lido está certo. */
  readonly ibanValido?: boolean;
  readonly banco?: string;
  /** O código internacional do banco (BIC ou SWIFT). */
  readonly bic?: string;
  /** O número da conta, para quando o extrato não traz o IBAN. */
  readonly numeroConta?: string;
  readonly numeroExtrato?: string;
}

/** Os dias que o extrato cobre, do primeiro ao último, inclusive. */
export interface PeriodoExtrato {
  readonly inicio: DataCivil;
  readonly fim: DataCivil;
}

/**
 * O saldo antes do primeiro movimento, com sinal (negativo é uma conta a descoberto), e de onde veio:
 * `lido` (está escrito no extrato), `deduzido` (calculado para trás a partir do primeiro
 * movimento com saldo) ou `indicado` (uma pessoa indicou-o, porque o extrato não o tinha; #84).
 */
export interface SaldoInicial {
  readonly valor: Cents;
  readonly origem: 'lido' | 'deduzido' | 'indicado';
}

/**
 * O saldo depois do último movimento, com sinal, e de onde veio: `lido` (está escrito no extrato) ou
 * `totais` (o saldo inicial mais os créditos menos os débitos da linha de totais).
 */
export interface SaldoFinal {
  readonly valor: Cents;
  readonly origem: 'lido' | 'totais';
}

/** Um extrato bancário como o leitor o deixou (de um PDF ou de um MT940). */
export interface ExtratoLido {
  readonly metadados: MetadadosExtrato;
  /** Falta se o extrato não o diz e não tem movimentos. */
  readonly periodo?: PeriodoExtrato;
  /** Falta se o extrato não o diz e não se pôde deduzir. */
  readonly saldoInicial?: SaldoInicial;
  /** Falta se o extrato não o diz nem tem linha de totais. */
  readonly saldoFinal?: SaldoFinal;
  readonly movimentos: readonly MovimentoLido[];
  /** Avisos do leitor para a pessoa, em português. */
  readonly avisos: readonly string[];
}

/**
 * Os campos de um movimento lido que uma pessoa pode corrigir. Mudar o `estado` para `ok` é marcar a
 * linha como verificada por uma pessoa (R2; #84).
 */
export type CampoCorrigivel =
  'dataLancamento' | 'dataValor' | 'descritivo' | 'valor' | 'lado' | 'saldoLido' | 'estado';

/**
 * Uma correção feita por uma pessoa a um campo de um movimento lido, com os valores do tipo desse
 * campo. O movimento lido não muda: a cadeia de saldos recalcula-se a partir dele e das correções.
 */
export type CorrecaoMovimento = {
  readonly [Campo in CampoCorrigivel]: {
    /** A posição do movimento em `ExtratoLido.movimentos`, a contar do zero. */
    readonly movimento: number;
    readonly campo: Campo;
    readonly valorLido: MovimentoLido[Campo];
    readonly valorNovo: MovimentoLido[Campo];
  };
}[CampoCorrigivel];

/**
 * Uma linha do extrato no modelo de domínio. Ainda sem a conta e a importação, que se juntam quando
 * se guarda, nem a referência do banco.
 */
export interface Movimento {
  /** A data de lançamento do extrato. */
  readonly data: DataCivil;
  readonly dataValor: DataCivil;
  /** R5: positivo é dinheiro que entra na conta (crédito no extrato); negativo, que sai (débito). */
  readonly valor: Cents;
  readonly descritivo: string;
}

/**
 * Converte um movimento lido no movimento do domínio, com o sinal do R5. Converte a linha que
 * recebe: não aplica as correções nem olha para o estado da leitura, que se tratam antes.
 */
export function paraMovimento(lido: MovimentoLido): Movimento {
  // A linha pode chegar de fora (JSON, base de dados): o valor confirma-se como cêntimos inteiros,
  // da mesma forma nos dois lados.
  const valor = cents(lido.valor);
  if (valor <= 0) {
    throw new RangeError(
      `O valor de um movimento lido tem de ser positivo; o sentido vem do lado D ou C (recebido: ${valor} cêntimos).`,
    );
  }
  // O tipo já só deixa D ou C, mas pela mesma razão confirma-se.
  const lado: string = lido.lado;
  if (lado !== 'D' && lado !== 'C') {
    throw new RangeError(`O lado de um movimento lido é D ou C (recebido: «${lado}»).`);
  }
  return Object.freeze({
    data: lido.dataLancamento,
    dataValor: lido.dataValor,
    valor: lado === 'C' ? valor : cents(0 - valor),
    descritivo: lido.descritivo,
  });
}
