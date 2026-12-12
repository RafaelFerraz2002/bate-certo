// Forma lida da app Gabinete 1.10.30: app/parser.js (toMT940, a forma que escreve; validateMT940, as
// marcas C, D, RC e RD do :61:). A app não tem leitor de MT940: nada se porta, é uma função nova, com
// a forma do escritor da app como referência (CRLF, sem blocos SWIFT, NONREF//nnnn, :86: em linhas de
// 65 caracteres, EUR) e as variantes comuns (LF, blocos {1:}…{4:} e -}, RC e RD, a letra da moeda e
// o montante sem cêntimos no :61:). Mudanças em relação à validação da app: RC (estorno de crédito) é
// um débito e RD (estorno de débito) é um crédito, pela norma SWIFT (a app fazia ao contrário: erro da
// app, decisão do dono no #86, 2026-12-12, igual à do PR #148); dinheiro em Cents, a partir do texto.

import { cents, formatar, lerValor, somar, type Cents } from '@bate-certo/dinheiro';
import {
  compararDatas,
  diaSeguinte,
  diasEntre,
  formatarData,
  paraMovimento,
  validarIban,
  type DataCivil,
  type ExtratoLido,
  type MetadadosExtrato,
  type MovimentoLido,
} from '@bate-certo/dominio';

import { DATAS_EXTRATO, dataCivilSeExistir } from '../extratos/datas.ts';

import { ErroMt940 } from './regras.ts';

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

/** Um campo do MT940 (`:61:`, `:86:`…), com a linha onde começa e as linhas de continuação. */
interface Campo {
  readonly etiqueta: string;
  readonly linha: number;
  /** O texto depois da etiqueta e, a seguir, as linhas de continuação, como vieram. */
  readonly linhas: [string, ...string[]];
  /** Os n.ºs das linhas de continuação, pela ordem de `linhas` (sem a primeira). */
  readonly continuacoes: number[];
}

/**
 * O início de um campo do MT940, só com as etiquetas da norma. Uma linha que comece por outra
 * (`:30:`…) é a continuação do campo anterior: a app corta o `:86:` a cada 65 caracteres, sem olhar.
 */
export const CAMPO_MT940 = /^:(13D|20|21|25P?|28C|34F|60[FM]|61|62[FM]|64|65|86|90[CD]):/;
/** Os blocos SWIFT antes do texto da mensagem: `{1:…}{2:…}{3:{…}}` e o `{4:` que a abre. */
const BLOCOS_INICIAIS = /^(?:\{[1-3]:(?:[^{}]|\{[^{}]*\})*\})*\{4:/;
/** O bloco de fecho SWIFT `{5:{…}}`, só ele numa linha a seguir ao fim, ou logo depois do `-}`. */
const BLOCO_FINAL = /^\{5:(?:[^{}]|\{[^{}]*\})*\}\s*$/;
const FIM_COM_BLOCOS = new RegExp(`^-\\}(?:${BLOCO_FINAL.source.slice(1)}|\\s*$)`);
const DEPOIS_DO_FIM =
  'há texto depois do fim do extrato («-»); um ficheiro só pode ter um extrato.';
const SALDO = /^([CD])(\d{6})([A-Z]{3})(\d+,\d{0,2})$/;
/**
 * A data-valor, a de lançamento (opcional), a marca (RC e RD antes de C e D), a letra da moeda
 * (opcional: a 3.ª do código, `R` no EUR), o montante e o código da transação (`N`, `F` ou `S` e 3
 * caracteres). O resto (as referências) não se lê.
 */
const MOVIMENTO = /^(\d{6})(\d{4})?(RC|RD|C|D)([A-Z])?(\d+,\d{0,2})[NFS][A-Z0-9]{3}/;
/** O n.º do extrato no `:28C:`: até 5 algarismos e, se vier, a sequência depois de `/` (norma SWIFT). */
const NUMERO_DO_EXTRATO = /^\d{1,5}(?:\/\d{1,5})?$/;
const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;
/** Um BIC (o código SWIFT do banco): 8 ou 11 caracteres. */
const BIC = /^[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/;
/** Os campos que só podem aparecer uma vez: mais um é outro extrato. */
const CAMPOS_UNICOS = new Set(['20', '25', '28C', '60F', '62F']);
/** Os campos lidos que só têm uma linha: uma continuação esconderia um campo (um `:61:` com espaço). */
const CAMPOS_DE_UMA_LINHA = new Set(['25', '28C', '60F', '62F']);
const MAL_FORMADO_SALDO =
  'está mal formado (C ou D, a data AAMMDD, a moeda e o montante, como C310131EUR1500,00).';
const MAL_FORMADO_MOVIMENTO =
  'está mal formado (a data-valor AAMMDD, a de lançamento MMDD, C, D, RC ou RD, o montante e o código da transação, como 3101150115C250,00NTRF).';
/** Mais algarismos (sem os zeros à esquerda) do que cabem nos cêntimos exatos: nem se convertem. */
const ALGARISMOS_A_MAIS = /^0*[1-9]\d{16}/;

const erroNaLinha = (linha: number, mensagem: string): ErroMt940 =>
  new ErroMt940(`Linha ${linha}: ${mensagem}`);

/** A marca de ordem dos bytes (BOM) que alguns programas põem no início de um ficheiro UTF-8. */
const BOM = 0xfeff;

/** Uma linha de texto dentro do extrato: começa um campo novo ou continua o anterior. */
function juntarLinha(campos: Campo[], linha: string, n: number): void {
  const etiqueta = CAMPO_MT940.exec(linha);
  if (etiqueta) {
    campos.push({
      etiqueta: etiqueta[1] ?? '',
      linha: n,
      linhas: [linha.slice(etiqueta[0].length)],
      continuacoes: [],
    });
    return;
  }
  const anterior = campos.at(-1);
  if (anterior === undefined) {
    throw erroNaLinha(n, 'não se reconhece; um MT940 começa por um campo, como :20:.');
  }
  if (CAMPOS_DE_UMA_LINHA.has(anterior.etiqueta)) {
    throw erroNaLinha(n, `não se reconhece; o :${anterior.etiqueta}: só tem uma linha.`);
  }
  anterior.linhas.push(linha);
  anterior.continuacoes.push(n);
}

/** A primeira linha com texto depois da linha `i`, ou `undefined` se não houver. */
function linhaSeguinte(linhas: readonly string[], i: number): string | undefined {
  for (let j = i + 1; j < linhas.length; j++) {
    const linha = linhas[j] ?? '';
    if (linha.trim() !== '') return linha;
  }
  return undefined;
}

/** Se o último campo é o `:86:` de um movimento (logo a seguir a um `:61:`). */
const noDescritivoDeUmMovimento = (campos: readonly Campo[]): boolean =>
  campos.at(-1)?.etiqueta === '86' && campos.at(-2)?.etiqueta === '61';

/**
 * Se a linha `i` acaba o extrato. `-}` acaba sempre (só com o bloco `{5:}` a seguir). `-` sozinho
 * também, menos no meio do `:86:` de um movimento (logo a seguir a um `:61:`) com mais texto a seguir
 * que não seja outro extrato (o `:20:` ou os blocos SWIFT): aí é um pedaço do descritivo, que a app
 * corta a cada 65 caracteres. Depois de um `:86:` do extrato (a seguir ao `:62F:`…), acaba sempre.
 */
function acabaOExtrato(linhas: readonly string[], i: number, campos: readonly Campo[]): boolean {
  const linha = linhas[i] ?? '';
  if (linha.startsWith('-}')) {
    if (!FIM_COM_BLOCOS.test(linha)) throw erroNaLinha(i + 1, DEPOIS_DO_FIM);
    return true;
  }
  if (linha.trimEnd() !== '-') return false;
  if (!noDescritivoDeUmMovimento(campos)) return true;
  const seguinte = linhaSeguinte(linhas, i);
  return seguinte === undefined || seguinte.startsWith(':20:') || seguinte.startsWith('{');
}

/** Parte o texto nos campos do extrato, sem os blocos SWIFT, as linhas em branco e o fim. */
function partirEmCampos(texto: string): Campo[] {
  const campos: Campo[] = [];
  let terminou = false;
  /** O bloco `{5:}` só pode vir uma vez: na linha do `-}` ou na seguinte. */
  let blocoFinalLido = false;
  const semBom = texto.charCodeAt(0) === BOM ? texto.slice(1) : texto;
  const linhas = semBom.split(/\r\n|\r|\n/);
  linhas.forEach((original, i) => {
    const envelope = campos.length === 0 ? BLOCOS_INICIAIS.exec(original) : null;
    const linha = envelope ? original.slice(envelope[0].length) : original;
    if (linha.trim() === '') return;
    if (terminou && !blocoFinalLido && BLOCO_FINAL.test(linha)) {
      blocoFinalLido = true;
      return;
    }
    if (terminou) throw erroNaLinha(i + 1, DEPOIS_DO_FIM);
    if (acabaOExtrato(linhas, i, campos)) {
      terminou = true;
      // Depois de um `-` simples não há bloco {5:}; depois de `-}`, só um, se não veio na mesma linha.
      blocoFinalLido = !linha.startsWith('-}') || linha.startsWith('-}{5:');
    } else juntarLinha(campos, linha, i + 1);
  });
  return campos;
}

/**
 * O montante `1234,56` (ou `1234,5`, ou `1234,`), já conferido pela expressão do campo, em cêntimos,
 * com o `lerValor` (sem a vírgula do fim, que ele não aceita). Um número com algarismos a mais nem se
 * converte (seria lento e sairia sempre do limite).
 */
function lerMontante(texto: string, linha: number, campo: string): Cents {
  const lido = ALGARISMOS_A_MAIS.test(texto) ? null : lerValor(texto.replace(/,$/, ''));
  if (!lido?.ok) {
    throw erroNaLinha(
      linha,
      `o montante do ${campo} é demasiado grande para se ler sem perder cêntimos.`,
    );
  }
  return lido.valor;
}

/** Os 2 algarismos de `texto` que começam na posição `i`, como número. */
const doisAlgarismos = (texto: string, i: number): number =>
  Number.parseInt(texto.slice(i, i + 2), 10);

/** Uma data `AAMMDD`, com o ano em 2000–2099. */
function lerData(aammdd: string, linha: number, oQue: string): DataCivil {
  const data = dataCivilSeExistir(
    LEITURA_MT940.seculoDoAnoCurto + doisAlgarismos(aammdd, 0),
    doisAlgarismos(aammdd, 2),
    doisAlgarismos(aammdd, 4),
  );
  if (data === null) throw erroNaLinha(linha, `${oQue} não existe no calendário.`);
  return data;
}

/** A data de lançamento `MMDD`: no ano (o da data-valor, o anterior ou o seguinte) mais perto dela. */
function dataDeLancamento(mmdd: string, dataValor: DataCivil, linha: number): DataCivil {
  const [mes, dia] = [doisAlgarismos(mmdd, 0), doisAlgarismos(mmdd, 2)];
  const distancia = (data: DataCivil): number => Math.abs(diasEntre(dataValor, data));
  const maisPerto = [dataValor.ano - 1, dataValor.ano, dataValor.ano + 1]
    .map((ano) => dataCivilSeExistir(ano, mes, dia))
    .filter((data) => data !== null)
    .sort((a, b) => distancia(a) - distancia(b))[0];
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

/** O `:60F:` ou o `:62F:` lido, com a linha onde está. */
interface SaldoLido {
  readonly valor: Cents;
  readonly data: DataCivil;
  readonly linha: number;
}

/** O `:60F:` ou o `:62F:`: o saldo com sinal (D é negativo) e a sua data. */
function lerSaldo({ etiqueta, linha, linhas }: Campo): SaldoLido {
  const campo = `:${etiqueta}:`;
  const saldo = SALDO.exec(linhas[0].trimEnd());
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
    linha,
  };
}

/** Um `:61:`, ainda sem o descritivo (vem no `:86:` a seguir). */
function lerMovimento({ linha, linhas }: Campo): MovimentoLido {
  const movimento = MOVIMENTO.exec(linhas[0]);
  if (!movimento) throw erroNaLinha(linha, `o :61: ${MAL_FORMADO_MOVIMENTO}`);
  const [, aammdd = '', mmdd, marca, letraDaMoeda, montante = ''] = movimento;
  const letraEsperada = LEITURA_MT940.moeda.at(-1);
  if (letraDaMoeda !== undefined && letraDaMoeda !== letraEsperada) {
    throw erroNaLinha(
      linha,
      `a letra da moeda do :61: (${letraDaMoeda}) não é a do ${LEITURA_MT940.moeda} (${letraEsperada}).`,
    );
  }
  const valor = lerMontante(montante, linha, ':61:');
  if (valor <= 0) throw erroNaLinha(linha, 'o montante do :61: tem de ser maior do que zero.');
  const dataValor = lerData(aammdd, linha, 'a data-valor do :61:');
  return {
    dataLancamento: mmdd === undefined ? dataValor : dataDeLancamento(mmdd, dataValor, linha),
    dataValor,
    valor,
    // Pela norma SWIFT (decisão do dono, #86): RC (estorno de crédito) é um débito e RD (estorno
    // de débito) é um crédito.
    lado: marca === 'C' || marca === 'RD' ? 'C' : 'D',
    descritivo: '',
    confianca: 1,
    estado: 'ok',
    // ⚠️ Sem data de lançamento (a norma deixa-a opcional), usa-se a data-valor, a confirmar.
    dataPreenchida: mmdd === undefined,
  };
}

/**
 * O `:25:`: um IBAN (sem espaços, em maiúsculas, com o controlo conferido) ou um n.º de conta. ⚠️ Das
 * variantes comuns, o BIC antes (`BIC/IBAN`) sai sempre (só se for um BIC; outro prefixo fica, e o
 * campo sai como n.º de conta); a moeda depois (`IBAN EUR`) só sai se o
 * valor inteiro não passa no controlo e, sem ela, passa (um IBAN completo pode acabar em `EUR`).
 */
function lerConta({ linha, linhas }: Campo): MetadadosExtrato {
  const conta = linhas[0].trim();
  if (conta === '') throw erroNaLinha(linha, 'a conta (:25:) está vazia.');
  const barra = conta.indexOf('/');
  const prefixo = barra < 0 ? '' : conta.slice(0, barra).trim().toUpperCase();
  const semBic = BIC.test(prefixo) ? conta.slice(barra + 1) : conta;
  const compacta = semBic.replace(/\s/g, '').toUpperCase();
  const semMoeda = compacta.slice(0, -LEITURA_MT940.moeda.length);
  const iban =
    compacta.endsWith(LEITURA_MT940.moeda) && !validarIban(compacta) && validarIban(semMoeda)
      ? semMoeda
      : compacta;
  return IBAN.test(iban) ? { iban, ibanValido: validarIban(iban) } : { numeroConta: conta };
}

/**
 * R4: o saldo inicial mais os movimentos, com o sinal do R5 dado pelo `paraMovimento` do domínio,
 * tem de dar o saldo final. Soma-se linha a linha, como o `verificarExtrato` faz a cadeia de saldos:
 * um saldo intermédio fora do limite exato dá erro na linha do movimento, mesmo que o total caiba.
 */
function conferirSaldos(
  inicial: SaldoLido,
  movimentos: readonly MovimentoLido[],
  linhas: readonly number[],
  final: SaldoLido,
): void {
  let calculado = inicial.valor;
  movimentos.forEach((movimento, i) => {
    try {
      calculado = somar([calculado, paraMovimento(movimento).valor]);
    } catch {
      // Os movimentos lidos aqui são todos válidos: a única falha possível é a da soma exata.
      throw erroNaLinha(
        linhas[i] ?? final.linha,
        'o saldo depois deste movimento sai do limite exato dos inteiros.',
      );
    }
  });
  if (calculado !== final.valor) {
    throw erroNaLinha(
      final.linha,
      `o saldo inicial mais os movimentos (${formatar(calculado)}) não dá o saldo final (${formatar(final.valor)}).`,
    );
  }
}

/** O que se vai lendo dos campos. */
interface Leitura {
  metadados: MetadadosExtrato;
  inicial?: SaldoLido;
  final?: SaldoLido;
  readonly movimentos: MovimentoLido[];
  /** A linha do `:61:` de cada movimento, pela mesma ordem. */
  readonly linhasDosMovimentos: number[];
  /** A etiqueta do campo anterior: um `:86:` só é de um movimento logo a seguir ao `:61:`. */
  anterior?: string;
}

/**
 * O que cada campo lido faz. Os outros (`:20:`, `:64:`, `:65:`…) não se leem (#86, fora de âmbito);
 * os que só podem aparecer uma vez confere-os `lerMt940`.
 */
const LEITORES: Readonly<Record<string, (campo: Campo, leitura: Leitura) => void>> = Object.freeze({
  '25': (campo, leitura) => {
    leitura.metadados = { ...leitura.metadados, ...lerConta(campo) };
  },
  '28C': ({ linha, linhas }, leitura) => {
    const numero = linhas[0].trim();
    if (numero === '') throw erroNaLinha(linha, 'o n.º do extrato (:28C:) está vazio.');
    if (!NUMERO_DO_EXTRATO.test(numero)) {
      throw erroNaLinha(
        linha,
        'o n.º do extrato (:28C:) está mal formado (algarismos, com a sequência depois de «/» se vier, como 12/1).',
      );
    }
    leitura.metadados = { ...leitura.metadados, numeroExtrato: numero };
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
    leitura.linhasDosMovimentos.push(campo.linha);
  },
  '86': ({ linhas }, { anterior, movimentos }) => {
    const ultimo = movimentos.at(-1);
    if (anterior !== '61' || ultimo === undefined) return;
    movimentos[movimentos.length - 1] = { ...ultimo, descritivo: linhas.join('').trim() };
  },
  '62F': (campo, leitura) => {
    leitura.final = lerSaldo(campo);
  },
});

function lerCampo(campo: Campo, leitura: Leitura): void {
  LEITORES[campo.etiqueta]?.(campo, leitura);
  leitura.anterior = campo.etiqueta;
}

/** O período: do dia a seguir ao saldo inicial até ao dia do saldo final (ou só esse, se é o mesmo). */
function periodo(inicial: SaldoLido, final: SaldoLido) {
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
 * Um aviso por movimento com a data de lançamento depois do saldo final (`:62F:`), pela ordem do
 * ficheiro. Conta para o saldo final (R4), mas fica fora do período do extrato, e um saldo pedido
 * a essa data não o inclui (decisão do dono no #154, 2026-12-12: lê-se na mesma, com aviso).
 */
function avisosDeLancamentosDepois(
  movimentos: readonly MovimentoLido[],
  linhas: readonly number[],
  final: SaldoLido,
): string[] {
  const avisos: string[] = [];
  movimentos.forEach((movimento, i) => {
    if (compararDatas(movimento.dataLancamento, final.data) > 0) {
      avisos.push(
        `O movimento da linha ${linhas[i] ?? final.linha} tem a data de lançamento ${formatarData(movimento.dataLancamento)}, depois do saldo final (:62F:, ${formatarData(final.data)}): conta para o saldo final, mas fica fora do período do extrato.`,
      );
    }
  });
  return avisos;
}

/**
 * ⚠️ Provisório: lê um MT940 de um só extrato, na forma que o escritor da app Gabinete produz e nas
 * variantes comuns (LF, blocos SWIFT, RC e RD). Dá a conta do `:25:`, o n.º do `:28C:`, os saldos do
 * `:60F:` e do `:62F:`, os movimentos dos `:61:` com o descritivo do `:86:` a seguir (as linhas
 * juntas sem separador, porque a app as corta a cada 65 caracteres) e o período (do dia a seguir ao
 * `:60F:` até ao dia do `:62F:`). RC (estorno de crédito) é um débito e RD (estorno de débito) é um
 * crédito, pela norma SWIFT. Dá `ErroMt940`, em português, se um campo falta, está mal formado ou
 * fora de ordem, se há mais do que um extrato, se um saldo sai do limite exato, ou se o saldo inicial
 * mais os movimentos não dá o saldo final (R4); com o n.º da linha, menos quando o campo falta ou o
 * ficheiro está vazio. Um movimento com a data de lançamento depois
 * do saldo final lê-se na mesma, com um aviso.
 */
export function lerMt940(texto: string): ExtratoLido {
  const campos = partirEmCampos(texto);
  if (campos.length === 0) {
    throw new ErroMt940('O ficheiro está vazio: não tem nenhum campo do MT940.');
  }
  const leitura: Leitura = { metadados: {}, movimentos: [], linhasDosMovimentos: [] };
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
  const { metadados, inicial, final, movimentos, linhasDosMovimentos } = leitura;
  if (!vistos.has('25')) throw new ErroMt940('Falta a conta (:25:).');
  if (inicial === undefined) throw new ErroMt940('Falta o saldo inicial (:60F:).');
  if (final === undefined) throw new ErroMt940('Falta o saldo final (:62F:).');
  if (final.linha < inicial.linha) {
    throw erroNaLinha(final.linha, 'o saldo final (:62F:) vem antes do saldo inicial (:60F:).');
  }
  conferirSaldos(inicial, movimentos, linhasDosMovimentos, final);
  return {
    metadados,
    periodo: periodo(inicial, final),
    saldoInicial: { valor: inicial.valor, origem: 'lido' },
    saldoFinal: { valor: final.valor, origem: 'lido' },
    movimentos,
    avisos: avisosDeLancamentosDepois(movimentos, linhasDosMovimentos, final),
  };
}
