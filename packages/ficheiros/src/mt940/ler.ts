// Forma lida da app Gabinete 1.10.30: app/parser.js (toMT940, a forma que escreve; validateMT940, as
// marcas C, D, RC e RD do :61:). A app não tem leitor de MT940: nada se porta, é uma função nova, com
// a forma do escritor da app como referência (CRLF, sem blocos SWIFT, NONREF//nnnn, :86: em linhas de
// 65 caracteres, EUR) e as variantes comuns (LF, blocos {1:}…{4:} e -}, RC e RD, a letra da moeda e
// o montante sem cêntimos no :61:). Mudanças em relação à validação da app: RC (estorno de crédito) é
// um débito e RD (estorno de débito) é um crédito, pela norma SWIFT (a app fazia ao contrário: erro da
// app, decisão do dono no #86, 2026-12-12, igual à do PR #148); dinheiro em Cents, a partir do texto.

import { cents, formatar, somar, type Cents } from '@bate-certo/dinheiro';
import {
  compararDatas,
  criarDataCivil,
  diaSeguinte,
  diasEntre,
  validarIban,
  type DataCivil,
  type ExtratoLido,
  type LadoMovimento,
  type MetadadosExtrato,
  type MovimentoLido,
  type SaldoFinal,
  type SaldoInicial,
} from '@bate-certo/dominio';

import { DATAS_EXTRATO } from '../extratos/datas.ts';

/** ⚠️ Provisório: as escolhas do leitor de MT940 que a norma não fixa, num só sítio. */
export const LEITURA_MT940 = Object.freeze({
  /** O século dos anos com 2 algarismos (`AAMMDD`), como nos extratos em PDF: `31` é 2031. */
  seculoDoAnoCurto: DATAS_EXTRATO.seculoDoAnoCurto,
  /**
   * A data de lançamento do `:61:` (`MMDD`, sem ano) fica no ano que a deixa mais perto da
   * data-valor, até este número de dias (meio ano); mais longe, dá erro.
   */
  diasEntreDataValorELancamento: 183,
  /** A única moeda que se lê (o MT940 noutra moeda está fora do âmbito, #86). */
  moeda: 'EUR',
});

/** Um MT940 que não se lê. A mensagem diz a linha, sem citar o conteúdo. */
export class ErroMt940 extends Error {
  override readonly name = 'ErroMt940';
}

/** Um campo do MT940 (`:61:`, `:86:`…), com a linha onde começa e as linhas de continuação. */
interface Campo {
  readonly etiqueta: string;
  readonly linha: number;
  /** O texto depois da etiqueta e, a seguir, as linhas de continuação, como vieram. */
  readonly linhas: string[];
}

const ETIQUETA = /^:(\d{2}[A-Z]?):/;
/** Os blocos SWIFT antes do texto da mensagem: `{1:…}{2:…}{3:{…}}` e o `{4:` que a abre. */
const BLOCOS_INICIAIS = /^(?:\{[1-3]:(?:[^{}]|\{[^{}]*\})*\})*\{4:/;
/** O bloco de fecho SWIFT, que pode vir numa linha a seguir ao fim do texto. */
const BLOCO_FINAL = /^\{5:/;
const SALDO = /^([CD])(\d{6})([A-Z]{3})(\d+,\d{0,2})$/;
/**
 * A data-valor, a de lançamento (opcional), a marca (RC e RD antes de C e D), a letra da moeda
 * (opcional, ignorada), o montante e o código da transação (`N`, `F` ou `S` e 3 caracteres). O resto
 * (as referências) não se lê.
 */
const MOVIMENTO = /^(\d{6})(\d{4})?(RC|RD|C|D)[A-Z]?(\d+,\d{0,2})[NFS][A-Z0-9]{3}/;
/** A marca do `:61:` e o lado do movimento, pela norma SWIFT (decisão do dono, #86). */
const LADO_DA_MARCA: Readonly<Record<string, LadoMovimento>> = Object.freeze({
  C: 'C',
  D: 'D',
  RC: 'D',
  RD: 'C',
});
const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;
/** Os campos que só podem aparecer uma vez: mais um é outro extrato. */
const CAMPOS_UNICOS = new Set(['20', '25', '28C', '60F', '62F']);
const MAL_FORMADO_SALDO =
  'está mal formado (C ou D, a data AAMMDD, a moeda e o montante, como C310131EUR1500,00).';
const MAL_FORMADO_MOVIMENTO =
  'Linha %: o :61: está mal formado (a data-valor AAMMDD, a de lançamento MMDD, C, D, RC ou RD, o montante e o código da transação, como 3101150115C250,00NTRF).';

const erroNaLinha = (linha: number, mensagem: string): ErroMt940 =>
  new ErroMt940(`Linha ${linha}: ${mensagem}`);

/** A marca de ordem dos bytes (BOM) que alguns programas põem no início de um ficheiro UTF-8. */
const BOM = 0xfeff;

/** Uma linha de texto dentro do extrato: começa um campo novo ou continua o anterior. */
function juntarLinha(campos: Campo[], linha: string, n: number): void {
  const etiqueta = ETIQUETA.exec(linha);
  if (etiqueta) {
    campos.push({
      etiqueta: etiqueta[1] ?? '',
      linha: n,
      linhas: [linha.slice(etiqueta[0].length)],
    });
    return;
  }
  const anterior = campos.at(-1);
  if (anterior === undefined) {
    throw erroNaLinha(n, 'não se reconhece; um MT940 começa por um campo, como :20:.');
  }
  anterior.linhas.push(linha);
}

/** Parte o texto nos campos do extrato, sem os blocos SWIFT, as linhas em branco e o fim. */
function partirEmCampos(texto: string): Campo[] {
  const campos: Campo[] = [];
  let terminou = false;
  const semBom = texto.charCodeAt(0) === BOM ? texto.slice(1) : texto;
  semBom.split(/\r\n|\r|\n/).forEach((original, i) => {
    const envelope = campos.length === 0 ? BLOCOS_INICIAIS.exec(original) : null;
    const linha = envelope ? original.slice(envelope[0].length) : original;
    if (linha.trim() === '' || (terminou && BLOCO_FINAL.test(linha))) return;
    if (terminou) {
      throw erroNaLinha(
        i + 1,
        'há texto depois do fim do extrato («-»); um ficheiro só pode ter um extrato.',
      );
    }
    if (linha.trimEnd() === '-' || linha.startsWith('-}')) terminou = true;
    else juntarLinha(campos, linha, i + 1);
  });
  return campos;
}

/** O montante `1234,56` (ou `1234,5`, ou `1234,`) em cêntimos, contado com inteiros. */
function lerMontante(texto: string, linha: number, campo: string): Cents {
  const [inteiros = '', decimais = ''] = texto.split(',');
  const total = BigInt(inteiros) * 100n + BigInt(decimais.padEnd(2, '0'));
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw erroNaLinha(
      linha,
      `o montante do ${campo} é demasiado grande para se ler sem perder cêntimos.`,
    );
  }
  return cents(Number.parseInt(total.toString(), 10));
}

/** Uma data `AAMMDD`, com o ano em 2000–2099. */
function lerData(aammdd: string, linha: number, oQue: string): DataCivil {
  const [ano, mes, dia] = [0, 2, 4].map((i) => Number.parseInt(aammdd.slice(i, i + 2), 10));
  try {
    return criarDataCivil(LEITURA_MT940.seculoDoAnoCurto + (ano ?? 0), mes ?? 0, dia ?? 0);
  } catch {
    throw erroNaLinha(linha, `${oQue} não existe no calendário.`);
  }
}

/** A data de lançamento `MMDD`: no ano (o da data-valor, o anterior ou o seguinte) mais perto dela. */
function dataDeLancamento(mmdd: string, dataValor: DataCivil, linha: number): DataCivil {
  const [mes, dia] = [0, 2].map((i) => Number.parseInt(mmdd.slice(i, i + 2), 10));
  const candidatas = [dataValor.ano - 1, dataValor.ano, dataValor.ano + 1].flatMap((ano) => {
    try {
      return [criarDataCivil(ano, mes ?? 0, dia ?? 0)];
    } catch {
      return [];
    }
  });
  const distancia = (data: DataCivil): number => Math.abs(diasEntre(dataValor, data));
  const maisPerto = candidatas.sort((a, b) => distancia(a) - distancia(b))[0];
  if (
    maisPerto === undefined ||
    distancia(maisPerto) > LEITURA_MT940.diasEntreDataValorELancamento
  ) {
    throw erroNaLinha(
      linha,
      'a data de lançamento do :61: não existe ou fica a mais de meio ano da data-valor.',
    );
  }
  return maisPerto;
}

interface SaldoLido {
  readonly valor: Cents;
  readonly data: DataCivil;
}

/** O `:60F:` ou o `:62F:`: o saldo com sinal (D é negativo) e a sua data. */
function lerSaldo({ etiqueta, linha, linhas }: Campo): SaldoLido {
  const campo = `:${etiqueta}:`;
  const saldo = SALDO.exec(linhas[0]?.trimEnd() ?? '');
  if (!saldo) throw erroNaLinha(linha, `o ${campo} ${MAL_FORMADO_SALDO}`);
  const [, marca, aammdd = '', moeda, montante = ''] = saldo;
  if (moeda !== LEITURA_MT940.moeda) {
    throw erroNaLinha(
      linha,
      `o ${campo} está em ${moeda}; só se leem extratos em ${LEITURA_MT940.moeda}.`,
    );
  }
  const valor = lerMontante(montante, linha, campo);
  return {
    valor: marca === 'D' ? cents(0 - valor) : valor,
    data: lerData(aammdd, linha, `a data do ${campo}`),
  };
}

/** Um `:61:`, ainda sem o descritivo (vem no `:86:` a seguir). */
function lerMovimento({ linha, linhas }: Campo): MovimentoLido {
  const movimento = MOVIMENTO.exec(linhas[0] ?? '');
  if (!movimento) throw new ErroMt940(MAL_FORMADO_MOVIMENTO.replace('%', String(linha)));
  const [, aammdd = '', mmdd, marca = '', montante = ''] = movimento;
  const valor = lerMontante(montante, linha, ':61:');
  if (valor <= 0) throw erroNaLinha(linha, 'o montante do :61: tem de ser maior do que zero.');
  const dataValor = lerData(aammdd, linha, 'a data-valor do :61:');
  return {
    dataLancamento: mmdd === undefined ? dataValor : dataDeLancamento(mmdd, dataValor, linha),
    dataValor,
    valor,
    lado: LADO_DA_MARCA[marca] ?? 'C',
    descritivo: '',
    confianca: 1,
    estado: 'ok',
    // ⚠️ Sem data de lançamento (a norma deixa-a opcional), usa-se a data-valor, a confirmar.
    dataPreenchida: mmdd === undefined,
  };
}

/** O `:25:`: um IBAN (sem espaços, em maiúsculas, com o controlo conferido) ou um n.º de conta. */
function lerConta({ linha, linhas }: Campo): MetadadosExtrato {
  const conta = linhas[0]?.trim() ?? '';
  if (conta === '') throw erroNaLinha(linha, 'a conta (:25:) está vazia.');
  const compacta = conta.replace(/\s/g, '').toUpperCase();
  return IBAN.test(compacta)
    ? { iban: compacta, ibanValido: validarIban(compacta) }
    : { numeroConta: conta };
}

/** R4: o saldo inicial mais os movimentos tem de dar o saldo final. */
function conferirSaldos(inicial: Cents, movimentos: readonly MovimentoLido[], final: Cents): void {
  let calculado: Cents;
  try {
    calculado = somar([
      inicial,
      ...movimentos.map((m) => (m.lado === 'C' ? m.valor : cents(0 - m.valor))),
    ]);
  } catch {
    throw new ErroMt940('A soma dos movimentos sai do limite exato dos inteiros.');
  }
  if (calculado !== final) {
    throw new ErroMt940(
      `O saldo inicial mais os movimentos (${formatar(calculado)}) não dá o saldo final (${formatar(final)}).`,
    );
  }
}

/** O que se vai lendo dos campos. */
interface Leitura {
  metadados: MetadadosExtrato;
  inicial?: SaldoLido;
  final?: SaldoLido & { readonly linha: number };
  readonly movimentos: MovimentoLido[];
  /** A etiqueta do campo anterior: um `:86:` só é de um movimento logo a seguir ao `:61:`. */
  anterior?: string;
}

/**
 * O que cada campo lido faz. Os outros (`:20:`, `:64:`, `:65:`…) não se leem (#86, fora de âmbito);
 * os que só podem aparecer uma vez confere-os `lerMt940`.
 */
const LEITORES: Readonly<Record<string, (campo: Campo, leitura: Leitura) => void>> = Object.freeze({
  '25': (campo, leitura) => {
    leitura.metadados = { ...lerConta(campo), ...leitura.metadados };
  },
  '28C': ({ linhas }, leitura) => {
    const numero = linhas[0]?.trim();
    if (numero) leitura.metadados = { ...leitura.metadados, numeroExtrato: numero };
  },
  '60F': (campo, leitura) => {
    leitura.inicial = lerSaldo(campo);
  },
  '61': (campo, leitura) => {
    if (leitura.inicial === undefined) {
      throw erroNaLinha(campo.linha, 'o movimento (:61:) vem antes do saldo inicial (:60F:).');
    }
    if (leitura.final !== undefined) {
      throw erroNaLinha(campo.linha, 'o movimento (:61:) vem depois do saldo final (:62F:).');
    }
    leitura.movimentos.push(lerMovimento(campo));
  },
  '86': ({ linhas }, { anterior, movimentos }) => {
    const ultimo = movimentos.at(-1);
    if (anterior !== '61' || ultimo === undefined) return;
    movimentos[movimentos.length - 1] = { ...ultimo, descritivo: linhas.join('').trim() };
  },
  '62F': (campo, leitura) => {
    leitura.final = { ...lerSaldo(campo), linha: campo.linha };
  },
});

function lerCampo(campo: Campo, leitura: Leitura): void {
  LEITORES[campo.etiqueta]?.(campo, leitura);
  leitura.anterior = campo.etiqueta;
}

/** O período: do dia a seguir ao saldo inicial até ao dia do saldo final (ou só esse, se é o mesmo). */
function periodo(inicial: SaldoLido, final: SaldoLido & { readonly linha: number }) {
  const ordem = compararDatas(inicial.data, final.data);
  if (ordem > 0) {
    throw erroNaLinha(
      final.linha,
      'a data do saldo inicial (:60F:) é depois da do saldo final (:62F:).',
    );
  }
  return { inicio: ordem === 0 ? final.data : diaSeguinte(inicial.data), fim: final.data };
}

/**
 * ⚠️ Provisório: lê um MT940 de um só extrato, na forma que o escritor da app Gabinete produz e nas
 * variantes comuns (LF, blocos SWIFT, RC e RD). Dá a conta do `:25:`, o n.º do `:28C:`, os saldos do
 * `:60F:` e do `:62F:`, os movimentos dos `:61:` com o descritivo do `:86:` a seguir (as linhas
 * juntas sem separador, porque a app as corta a cada 65 caracteres) e o período (do dia a seguir ao
 * `:60F:` até ao dia do `:62F:`). RC (estorno de crédito) é um débito e RD (estorno de débito) é um
 * crédito, pela norma SWIFT. Dá `ErroMt940`, em português e com o n.º da linha, se um campo falta ou
 * está mal formado, se há mais do que um extrato, ou se o saldo inicial mais os movimentos não dá o
 * saldo final (R4).
 */
export function lerMt940(texto: string): ExtratoLido {
  const campos = partirEmCampos(texto);
  if (campos.length === 0) {
    throw new ErroMt940('O ficheiro está vazio: não tem nenhum campo do MT940.');
  }
  const leitura: Leitura = { metadados: {}, movimentos: [] };
  const vistos = new Set<string>();
  for (const campo of campos) {
    if (CAMPOS_UNICOS.has(campo.etiqueta)) {
      if (vistos.has(campo.etiqueta)) {
        throw erroNaLinha(
          campo.linha,
          `o campo :${campo.etiqueta}: repete-se; um ficheiro só pode ter um extrato.`,
        );
      }
      vistos.add(campo.etiqueta);
    }
    lerCampo(campo, leitura);
  }
  const { metadados, inicial, final, movimentos } = leitura;
  if (!vistos.has('25')) throw new ErroMt940('Falta a conta (:25:).');
  if (inicial === undefined) throw new ErroMt940('Falta o saldo inicial (:60F:).');
  if (final === undefined) throw new ErroMt940('Falta o saldo final (:62F:).');
  conferirSaldos(inicial.valor, movimentos, final.valor);
  const saldoInicial: SaldoInicial = { valor: inicial.valor, origem: 'lido' };
  const saldoFinal: SaldoFinal = { valor: final.valor, origem: 'lido' };
  return {
    metadados,
    periodo: periodo(inicial, final),
    saldoInicial,
    saldoFinal,
    movimentos,
    avisos: [],
  };
}
