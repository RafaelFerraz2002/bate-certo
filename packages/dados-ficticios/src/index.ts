// Pacote `dados-ficticios` (ADR-005, secção 7; #63): o único gerador de dados fictícios dos testes.
// Só os ficheiros de teste o podem importar (eslint.config.mjs). Não importa o domínio nem os
// ficheiros: devolve objetos simples, que cada pacote converte para os seus tipos num helper de teste.

export type { Semente } from './aleatorio.ts';
export { compararDatas, data, diasEntre, somarDias, type DataFicticia } from './datas.ts';
export type {
  ExtratoFicticio,
  MovimentoFicticio,
  OpcoesExtrato,
  OpcoesExtratosSeguidos,
  TipoMovimento,
} from './extratos.ts';
export type {
  ContaBancariaFicticia,
  EmpresaFicticia,
  GabineteFicticio,
  OpcoesGabinetes,
} from './gabinetes.ts';
export { MAXIMO_EMPRESAS_POR_GABINETE } from './gabinetes.ts';
export { criarGerador, SEMENTE_DOS_TESTES, type Gerador } from './gerador.ts';
export { BANCOS, type Banco } from './identificadores.ts';
export type {
  DesvioAplicado,
  DesvioEspelho,
  EspelhoFicticio,
  LancamentoFicticio,
  LinhaLancamentoFicticia,
  OpcoesEspelho,
  OpcoesLancamentos,
} from './lancamentos.ts';
export {
  LARGURA_PAGINA,
  LAYOUTS_EXTRATO,
  MAXIMO_MONTANTE_NA_PAGINA,
  MAXIMO_MOVIMENTOS_POR_PAGINA,
  type Caixa,
  type LayoutExtrato,
  type OpcoesPaginas,
  type PaginaFicticia,
  type PalavraFicticia,
} from './paginas.ts';
export { DIGITALIZACAO, pdfComTexto, pdfDigitalizado, type OpcoesDigitalizacao } from './pdfs.ts';
export type { AlteracaoRuido, OpcoesRuido, PaginasComRuido, TipoRuido } from './ruido.ts';
