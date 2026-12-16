// Portado da app Gabinete 1.10.30: app/parser.js (parse, parse0). Mudanças: composição das funções
// puras portadas nos tickets anteriores (#74–#80), pela mesma ordem (limpar as linhas, metadados,
// geometria por página, percorrer as linhas, datas, saldos e reconciliação), sem lógica nova; sem a
// global LEDGER (o modo vem nas opções); o ano por omissão vem de quem chama (do relógio injetado), em
// vez do ano atual; sem movimentos dá o erro da app (app/template.html, processQueue) aqui, em vez de
// mais tarde, na interface; sem coluna de saldo (uma só coluna de números, fora do título «Saldo»),
// o mesmo erro, como pede o #81 (a app lia essa coluna como a do saldo); com Débito e Crédito sem
// Saldo, como a app; quando todas as linhas se largam (1A), o mesmo erro; devolve um `ExtratoLido`
// (#73), sem alterar a entrada.
// Decisões do dono (2026-12-12, #81): o `saldoLido` é o saldo reconciliado (o lido ou o corrigido);
// Débito e Crédito sem Saldo ficam como na app, a validar num ticket à parte. Na passagem de cada
// linha reconciliada a `MovimentoLido`, que exige um valor maior do que zero (ganha o modelo; a app
// deixava passar o zero):
// - 1A: uma linha com o valor 0 (fica `rever` na reconciliação) leva o montante lido, se for maior
//   do que 0, e o lado lido (sem ele, o da reconciliação, como a app), em `rever`, com o saldo
//   reconciliado (que não muda): a cadeia (R4) parte-se de propósito nessa linha, e a verificação
//   (#84) mostra-a como erro, para uma pessoa a corrigir. Sem montante lido, ou com ele a 0,
//   larga-se, com um aviso; como o saldo não muda com ela, a cadeia continua certa. A qualidade é a
//   da reconciliação, como na app, que contava a linha a 0 (já `rever`).
// - 2A: a `confianca` de cada movimento é a mais baixa das duas confianças lidas, a do montante e a
//   do saldo (0 se faltar uma delas); a app não tinha uma confiança por linha.
//
// O leitor completo de extratos em PDF (#81): das páginas (as palavras com a sua posição, do texto do
// PDF ou do OCR) ao extrato lido.

import { formatarData, type ExtratoLido, type MovimentoLido } from '@bate-certo/dominio';

import { resolverDatas, type DatasDaLinha, type OpcoesDatas } from './datas.ts';
import { geometriasDoExtrato, tipoDaColuna, type GeometriaDaPagina } from './geometria.ts';
import { limparLinhas, textoDasPaginas, type PaginaLida } from './linhas.ts';
import { lerMetadadosExtrato, type MetadadosLidos } from './metadados.ts';
import { lerLinhasDoExtrato, type MovimentoBruto } from './movimentos.ts';
import {
  reconciliarLeitura,
  type MovimentoReconciliado,
  type OpcoesReconciliacao,
} from './reconciliacao.ts';

/** ⚠️ Os textos do leitor para a pessoa (o erro é o da app Gabinete 1.10.30). */
export const LEITURA_EXTRATO = Object.freeze({
  erroSemMovimentos:
    'Não encontrei movimentos neste PDF (é preciso um extrato com coluna de saldo).',
  /** 1A: uma linha com o valor 0 e sem montante lido (decisão do dono, 2026-12-12, #81). */
  avisoLinhaSemMontante: (data: string, descritivo: string): string =>
    `Linha sem montante ignorada: ${data} ${descritivo}`.trimEnd(),
});

/** O extrato não tem movimentos que se leiam ou não tem coluna de saldo. */
export class ErroExtratoSemMovimentos extends Error {
  override readonly name = 'ErroExtratoSemMovimentos';
}

const semMovimentos = (): ErroExtratoSemMovimentos =>
  new ErroExtratoSemMovimentos(LEITURA_EXTRATO.erroSemMovimentos);

/** O ano por omissão, o modo (por omissão, `banco`) e os pesos da reconciliação. */
export interface OpcoesLeituraExtrato extends OpcoesDatas, Partial<OpcoesReconciliacao> {}

/** O extrato lido de um PDF, com o que diz da própria leitura (para escolher o texto ou o OCR, #82). */
export interface ExtratoLidoDoPdf extends ExtratoLido {
  /** De 0 a 1: as linhas `ok` e se o saldo final calculado bate com o do extrato. */
  readonly qualidade: number;
  /** O texto do PDF perdeu-se em parte: convém rever o original (ou ler com OCR). */
  readonly textoComPerdas: boolean;
}

/** 2A: a mais baixa das confianças lidas do montante e do saldo; 0 se faltar uma delas. */
const confiancaDe = ({ montante, saldo }: MovimentoBruto): number =>
  montante && saldo ? Math.min(montante.confianca, saldo.confianca) : 0;

type ValorDaLinha = Pick<MovimentoLido, 'valor' | 'lado' | 'estado'>;

/**
 * 1A: o valor, o lado e o estado da linha; com o valor 0, o montante e o lado lidos (sem lado lido,
 * o da reconciliação), sempre em `rever`; `null` se não houver montante lido maior do que 0.
 */
function valorDaLinha({ lido, valor, lado, estado }: MovimentoReconciliado): ValorDaLinha | null {
  if (valor > 0) return { valor, lado, estado };
  const montante = lido.montante?.valor;
  return montante !== undefined && montante > 0
    ? { valor: montante, lado: lido.lado ?? lado, estado: 'rever' }
    : null;
}

/**
 * Cada linha reconciliada passa a `MovimentoLido`, com as suas datas resolvidas (pela mesma ordem):
 * o valor, o lado e o saldo pela reconciliação, e a confiança pela regra 2A. Uma linha com o valor 0
 * segue a regra 1A: fica com o montante e o lado lidos ou larga-se, com um aviso.
 */
export function movimentosLidos(
  reconciliados: readonly MovimentoReconciliado[],
  datas: readonly DatasDaLinha[],
): { movimentos: MovimentoLido[]; avisos: string[] } {
  const movimentos: MovimentoLido[] = [];
  const avisos: string[] = [];
  for (const [i, reconciliado] of reconciliados.entries()) {
    const datasDaLinha = datas[i];
    if (!datasDaLinha) throw new RangeError(`Faltam as datas da linha ${i + 1}.`);
    const { lido } = reconciliado;
    const doValor = valorDaLinha(reconciliado);
    if (!doValor) {
      const data = formatarData(datasDaLinha.dataLancamento);
      avisos.push(LEITURA_EXTRATO.avisoLinhaSemMontante(data, lido.descritivo));
      continue;
    }
    movimentos.push({
      dataLancamento: datasDaLinha.dataLancamento,
      dataValor: datasDaLinha.dataValor,
      valor: doValor.valor,
      lado: doValor.lado,
      descritivo: lido.descritivo,
      saldoLido: reconciliado.saldo,
      confianca: confiancaDe(lido),
      estado: doValor.estado,
      posicao: lido.posicao,
      dataPreenchida: datasDaLinha.dataPreenchida,
    });
  }
  return { movimentos, avisos };
}

/**
 * O #81 pede o erro sem coluna de saldo. A geometria toma sempre a coluna mais à direita pelo saldo.
 * Com duas colunas de números ou mais, há saldo (com Débito e Crédito sem Saldo, a do crédito passa
 * por saldo, como na app; decisão do dono, 2026-12-12, #81). Com uma só, é o saldo se ficar debaixo
 * do título «Saldo» do cabeçalho (os montantes lidos com dúvidas não fazem coluna, e a reconciliação
 * tira-os dos saldos, como na app); sem esse título, é a dos montantes, e não há saldo.
 */
function temColunaDeSaldo(
  geometrias: readonly (GeometriaDaPagina | null)[],
  paginas: readonly PaginaLida[],
): boolean {
  return geometrias.some((g, i) => {
    if (!g) return false;
    if (g.colunas.length >= 2) return true;
    const [unica] = g.colunas;
    const largura = paginas[i]?.largura ?? 0;
    return unica !== undefined && tipoDaColuna(unica.x, g.montantesDoCabecalho, largura) === 'S';
  });
}

/**
 * ⚠️ Os metadados das páginas, com os que faltam vindos dos da `reserva`: cada campo só se faltar,
 * e o período só se faltar todo (num PDF misto, o texto das páginas lidas pelo OCR; PR #188).
 */
function metadadosComReserva(
  limpas: readonly PaginaLida[],
  reserva: readonly PaginaLida[] = [],
): MetadadosLidos {
  const lidos = lerMetadadosExtrato(textoDasPaginas(limpas));
  if (reserva.length === 0) return lidos;
  const daReserva = lerMetadadosExtrato(textoDasPaginas(reserva.map(limparLinhas)));
  const { inicio, fim } = lidos.periodo;
  return {
    metadados: { ...daReserva.metadados, ...lidos.metadados },
    periodo: inicio || fim ? lidos.periodo : daReserva.periodo,
  };
}

/**
 * ⚠️ Lê um extrato em PDF a partir das páginas (as linhas do `agruparEmLinhas`), pelas regras da app:
 * limpa as linhas; lê os metadados e o período do texto todo; encontra a tabela de cada página;
 * percorre as linhas e monta os movimentos; resolve as datas; escolhe os saldos e reconcilia. Cada
 * passo é provisório como na sua função. Não altera a entrada.
 *
 * Os metadados (e o período, que dá o ano às datas) que faltem nas páginas leem-se, se as houver, nas
 * páginas da `reserva`, que só servem para isso (num PDF misto, o texto das páginas lidas pelo OCR).
 *
 * Dá `ErroExtratoSemMovimentos` se não houver movimentos (também quando todas as linhas se largam
 * por não terem montante) ou coluna de saldo, e `ErroDatasExtrato` se precisar do ano e o extrato
 * não o disser nem houver `anoPorOmissao`.
 */
export function lerExtratoDePaginas(
  paginas: readonly PaginaLida[],
  opcoes: OpcoesLeituraExtrato = {},
  reserva?: readonly PaginaLida[],
): ExtratoLidoDoPdf {
  const modo = opcoes.modo ?? 'banco';
  const limpas = paginas.map(limparLinhas);
  const { metadados, periodo: doCabecalho } = metadadosComReserva(limpas, reserva);
  const geometrias = geometriasDoExtrato(limpas);
  const linhas = lerLinhasDoExtrato(limpas, geometrias, { modo });
  if (linhas.movimentos.length === 0 || !temColunaDeSaldo(geometrias, limpas)) {
    throw semMovimentos();
  }
  const datas = resolverDatas(linhas.movimentos, doCabecalho, opcoes);
  const leitura = reconciliarLeitura({ paginas: limpas, linhas }, { ...opcoes, modo });
  const { movimentos, avisos } = movimentosLidos(leitura.movimentos, datas.linhas);
  // Com todas as linhas largadas por não terem montante (1A), também não há movimentos.
  if (movimentos.length === 0) throw semMovimentos();
  const { inicio, fim } = datas.periodo;
  return {
    metadados,
    ...(inicio && fim && { periodo: { inicio, fim } }),
    ...(leitura.saldoInicial && { saldoInicial: leitura.saldoInicial }),
    ...(leitura.saldoFinal && { saldoFinal: leitura.saldoFinal }),
    movimentos,
    avisos: [...leitura.avisos, ...avisos],
    qualidade: leitura.qualidade,
    textoComPerdas: leitura.textoComPerdas,
  };
}

/**
 * `lerExtratoDePaginas` sem o erro de não haver movimentos: dá `null` (para quem passa então ao OCR,
 * #82 e #83). Os outros erros passam.
 */
export function lerExtratoOuNull(
  paginas: readonly PaginaLida[],
  opcoes: OpcoesLeituraExtrato = {},
  reserva?: readonly PaginaLida[],
): ExtratoLidoDoPdf | null {
  try {
    return lerExtratoDePaginas(paginas, opcoes, reserva);
  } catch (erro) {
    if (erro instanceof ErroExtratoSemMovimentos) return null;
    throw erro;
  }
}
