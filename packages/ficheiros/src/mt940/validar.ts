// Portado da app Gabinete 1.10.30: app/parser.js (validateMT940). Mudanças: dinheiro em Cents, com a
// soma exata (uma soma fora do limite dá um erro, em vez de um número errado); um montante mal formado
// dá um erro próprio, em vez de NaN; as mensagens de uma linha dizem o seu n.º e não a citam (a app
// citava a linha, inteira ou até 40 caracteres); as do ficheiro todo (o fim, o :20: e o :25:, os
// saldos) não têm n.º de linha, e a dos saldos que não batem diz o saldo calculado e o saldo final,
// como a app; RC (estorno de crédito) subtrai e RD (estorno de débito) soma, pela norma SWIFT (a app
// fazia ao contrário: erro da app, decisão do dono no PR #148, 2026-12-12); a regra fica igual no resto,
// incluindo o dia e o mês só por intervalo e as linhas a mais do :86: depois do último movimento.

import { cents, formatar, lerValor, somar, type Cents } from '@bate-certo/dinheiro';

import { MT940 } from './regras.ts';

/** O resultado de reler um MT940. */
export interface ValidacaoMt940 {
  readonly ok: boolean;
  /** Em português, pela ordem das linhas e, no fim, as do ficheiro todo. */
  readonly erros: readonly string[];
  /** O n.º de linhas `:61:`. */
  readonly movimentos: number;
}

const SALDO = /^:(60F|62F):([CD])\d{6}EUR([\d,]+)$/;
const MOVIMENTO = /^:61:\d{2}(\d{2})(\d{2})(?:\d{4})?(C|D|RC|RD)([\d,]+)N[A-Z0-9]{3}/;
const MONTANTE = /^\d+,\d{2}$/;
const OUTROS_CAMPOS = /^:(20|25|28C|64):/;
/** Pela norma SWIFT: D e RC (o estorno de um crédito) tiram ao saldo; C e RD (o de um débito) somam. */
const DEBITOS: ReadonlySet<string> = new Set(['D', 'RC']);

function montante(texto: string | undefined): Cents | undefined {
  if (texto === undefined || !MONTANTE.test(texto)) return undefined;
  const lido = lerValor(texto);
  return lido.ok ? lido.valor : undefined;
}

/** Como a app: o mês de 1 a 12 e o dia de 1 a 31, sem ver o calendário. */
function dataValida(mes: string | undefined, dia: string | undefined): boolean {
  const [m, d] = [Number.parseInt(mes ?? '', 10), Number.parseInt(dia ?? '', 10)];
  return m >= 1 && m <= 12 && d >= 1 && d <= 31;
}

/** O que se vai juntando ao reler as linhas. */
interface Leitura {
  readonly erros: string[];
  readonly saldos: Map<string, Cents>;
  readonly montantes: Cents[];
  movimentos: number;
  /** A linha do :86: em que se vai: 0 antes do primeiro :86: e logo a seguir a um :61:. */
  linhaDoDescritivo: number;
}

function conferirMovimento(linha: string, n: number, leitura: Leitura): void {
  leitura.movimentos++;
  leitura.linhaDoDescritivo = 0;
  const movimento = MOVIMENTO.exec(linha);
  if (!movimento) {
    leitura.erros.push(`Linha ${n}: :61: mal formado.`);
    return;
  }
  const [, mes, dia, lado, texto] = movimento;
  const valor = montante(texto);
  if (valor === undefined || valor <= 0) {
    leitura.erros.push(`Linha ${n}: o montante do movimento tem de ser maior do que zero.`);
  } else {
    leitura.montantes.push(DEBITOS.has(lado ?? '') ? cents(0 - valor) : valor);
  }
  if (!dataValida(mes, dia)) leitura.erros.push(`Linha ${n}: data inválida no :61:.`);
}

function conferirSaldo(saldo: RegExpExecArray, n: number, leitura: Leitura): void {
  const [, campo, lado, texto] = saldo;
  const valor = montante(texto);
  if (valor === undefined) leitura.erros.push(`Linha ${n}: o montante do saldo está mal formado.`);
  else leitura.saldos.set(campo ?? '', lado === 'D' ? cents(0 - valor) : valor);
}

/** O conjunto SWIFT e o comprimento, em todas as linhas. */
function conferirForma(linha: string, n: number, { erros }: Leitura): void {
  const { larguraDaLinha } = MT940;
  if (MT940.foraDoConjuntoSwift.test(linha)) {
    erros.push(`Linha ${n}: caracteres fora do conjunto SWIFT.`);
  }
  if (linha.length > larguraDaLinha && !/^:(61|86):/.test(linha)) {
    erros.push(`Linha ${n}: mais de ${larguraDaLinha} caracteres.`);
  }
}

/** Uma linha do :86: depois da primeira (ou uma linha a mais, depois do último). */
function conferirContinuacao(linha: string, n: number, leitura: Leitura): void {
  const { larguraDaLinha, linhasDoDescritivo } = MT940;
  leitura.linhaDoDescritivo++;
  if (linha.length > larguraDaLinha || leitura.linhaDoDescritivo > linhasDoDescritivo) {
    leitura.erros.push(
      `Linha ${n}: o :86: tem mais de ${linhasDoDescritivo} linhas ou uma linha comprida.`,
    );
  }
}

function conferirLinha(linha: string, n: number, leitura: Leitura): void {
  conferirForma(linha, n, leitura);
  const saldo = SALDO.exec(linha);
  if (saldo) {
    conferirSaldo(saldo, n, leitura);
  } else if (linha.startsWith(':61:')) {
    conferirMovimento(linha, n, leitura);
  } else if (linha.startsWith(':86:')) {
    leitura.linhaDoDescritivo = 1;
    if (linha.length > MT940.larguraDaLinha + ':86:'.length) {
      leitura.erros.push(`Linha ${n}: o :86: tem mais de ${MT940.larguraDaLinha} caracteres.`);
    }
  } else if (OUTROS_CAMPOS.test(linha)) {
    // :20:, :25:, :28C: e :64: só se confere que existem (no fim).
  } else if (leitura.linhaDoDescritivo > 0) {
    conferirContinuacao(linha, n, leitura);
  } else {
    leitura.erros.push(`Linha ${n} não se reconhece.`);
  }
}

/** R4: o saldo inicial mais os movimentos tem de dar o saldo final. */
function conferirSaldos({ erros, saldos, montantes }: Leitura): void {
  const inicial = saldos.get('60F');
  const final = saldos.get('62F');
  if (inicial === undefined || final === undefined) {
    erros.push('Falta o saldo inicial (:60F:) ou o final (:62F:).');
    return;
  }
  let calculado: Cents;
  try {
    calculado = somar([inicial, ...montantes]);
  } catch {
    erros.push('A soma dos movimentos sai do limite exato dos inteiros.');
    return;
  }
  if (calculado !== final) {
    erros.push(
      `O saldo inicial mais os movimentos (${formatar(calculado)}) não dá o saldo final (${formatar(final)}).`,
    );
  }
}

/**
 * ⚠️ Provisório (como a app): relê um MT940 escrito pelo Bate Certo e confirma a forma de cada campo,
 * o conjunto SWIFT, o comprimento das linhas, os `:61:` com montante maior do que zero e datas
 * válidas, e que o saldo inicial mais os `:61:` dá o saldo final (R4). Pela norma SWIFT, RC (estorno
 * de crédito) subtrai e RD (estorno de débito) soma; a app fazia ao contrário (decisão do dono no PR
 * #148). O escritor nunca os usa.
 */
export function validarMt940(texto: string): ValidacaoMt940 {
  const { fimDeLinha, fimDoExtrato } = MT940;
  const leitura: Leitura = {
    erros: [],
    saldos: new Map(),
    montantes: [],
    movimentos: 0,
    linhaDoDescritivo: 0,
  };
  const linhas = texto.split(fimDeLinha);
  if (linhas.at(-1) !== '' || linhas.at(-2) !== fimDoExtrato) {
    leitura.erros.push(`O ficheiro não termina com «${fimDoExtrato}».`);
  }
  linhas.forEach((linha, i) => {
    if (linha !== '' && linha !== fimDoExtrato) conferirLinha(linha, i + 1, leitura);
  });
  if (!/^:20:/m.test(texto) || !/^:25:\S/m.test(texto)) {
    leitura.erros.push('Falta a referência (:20:) ou o IBAN ou a conta (:25:).');
  }
  conferirSaldos(leitura);
  const { erros, movimentos } = leitura;
  return { ok: erros.length === 0, erros, movimentos };
}
