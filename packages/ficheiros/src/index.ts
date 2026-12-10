// Pacote `ficheiros` (ADR-001, secção 5): os leitores dos ficheiros que o gabinete carrega.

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
  type MoradaTerceiro,
  type SaftContabilidade,
  type TerceiroSaft,
} from './saft/ler-saft-contabilidade.ts';
export { abrirXmlDoZip } from './zip/abrir-xml-do-zip.ts';
