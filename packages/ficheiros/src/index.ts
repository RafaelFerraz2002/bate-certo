// Pacote `ficheiros` (ADR-001, secção 5): os leitores dos ficheiros que o gabinete carrega.

export {
  DATAS_EXTRATO,
  ErroDatasExtrato,
  lerDataExtrato,
  resolverDatas,
  type ContextoData,
  type DataLida,
  type DataNaLinha,
  type DatasDaLinha,
  type DatasResolvidas,
  type LinhaComDatas,
  type OpcoesDatas,
  type PeriodoDoCabecalho,
  type PeriodoResolvido,
} from './extratos/datas.ts';
export {
  encontrarCabecalhos,
  GEOMETRIA_EXTRATO,
  geometriaDaPagina,
  geometriasDoExtrato,
  type Cabecalho,
  type Coluna,
  type GeometriaDaPagina,
  type Margem,
  type PalavraDoCabecalho,
  type TipoDeColuna,
} from './extratos/geometria.ts';
export {
  juntarTextoEOcr,
  type LeituraDoPdf,
  type ModoDaLeitura,
} from './extratos/juntar-texto-e-ocr.ts';
export { lerExtratoDoPdf, type OpcoesLeituraDoPdf } from './extratos/ler-extrato-do-pdf.ts';
export {
  ErroExtratoSemMovimentos,
  LEITURA_EXTRATO,
  lerExtratoDePaginas,
  type ExtratoLidoDoPdf,
  type OpcoesLeituraExtrato,
} from './extratos/ler-extrato.ts';
export {
  agruparEmLinhas,
  limparLinhas,
  TOLERANCIAS_LINHAS,
  type Caixa,
  type ItemDeTexto,
  type Linha,
  type PaginaLida,
  type Palavra,
} from './extratos/linhas.ts';
export {
  BANCOS_POR_CODIGO,
  BANCOS_POR_PALAVRAS,
  lerMetadadosExtrato,
  METADADOS_EXTRATO,
  type MetadadosLidos,
  type PalavrasDoBanco,
} from './extratos/metadados.ts';
export {
  LEITURA_MONTANTES,
  lerMontanteExtrato,
  numerosDaLinha,
  pareceNumero,
  type ModoMontante,
  type MontanteExtrato,
  type NumeroDaLinha,
  type OpcoesMontante,
  type Sinal,
} from './extratos/montantes.ts';
export {
  LEITURA_MOVIMENTOS,
  lerLinhasDoExtrato,
  limparDescritivo,
  type EstatisticasDaLeitura,
  type LinhasDoExtrato,
  type MovimentoBruto,
  type RotuloDeSaldo,
  type TotaisDoExtrato,
  type ValorLido,
} from './extratos/movimentos.ts';
export {
  criarOcr,
  ErroModeloOcr,
  OCR_EXTRATOS,
  type ImagemDaPagina,
  type Ocr,
  type OpcoesOcr,
} from './extratos/ocr.ts';
export {
  parecido,
  PESOS_RECONCILIACAO,
  RECONCILIACAO_LEITURA,
  reconciliarLeitura,
  type EntradaReconciliacao,
  type LeituraReconciliada,
  type MovimentoReconciliado,
  type OpcoesReconciliacao,
  type PesosReconciliacao,
  type SugestaoSaldoFinal,
} from './extratos/reconciliacao.ts';
export { SALDOS_DO_EXTRATO, saldosDoExtrato, type SaldosDoExtrato } from './extratos/saldos.ts';
export {
  ESCOLHA_DO_MODO,
  escolherModo,
  extrairTextoDoPdf,
  type ModoDoPdf,
  type PaginaDoPdf,
} from './extratos/texto-do-pdf.ts';
export {
  CODIGOS_TRANSACAO,
  codigoTransacao,
  escreverMt940,
  nomeFicheiroMt940,
  nomesFicheirosMt940,
  type CodigoTransacao,
  type Mt940Escrito,
  type OpcoesMt940,
} from './mt940/escrever.ts';
export { LEITURA_MT940, lerMt940 } from './mt940/ler.ts';
export { ErroMt940, MT940 } from './mt940/regras.ts';
export { validarMt940, type ValidacaoMt940 } from './mt940/validar.ts';
export {
  compararLinhasDeLancamento,
  lerLancamentos,
  type Lancamento,
  type LinhaComLancamento,
  type LinhaLancamento,
  type OpcoesLancamentos,
} from './saft/ler-lancamentos.ts';
export {
  ErroSaft,
  lerSaftContabilidade,
  type CabecalhoSaft,
  type ContaSaft,
  type FichaSaft,
  type MoradaTerceiro,
  type SaftContabilidade,
  type TerceiroSaft,
  type TotaisSaft,
} from './saft/ler-saft-contabilidade.ts';
export { abrirXmlDoZip } from './zip/abrir-xml-do-zip.ts';
