export {
  ePicavel,
  ETIQUETAS_TIPO_DE_CONTA,
  ladoNormalDaConta,
  PREFIXOS_PICAVEIS,
  TIPOS_DE_CONTA_POR_PREFIXO,
  tipoDeConta,
  type Lado,
  type TipoDeConta,
  type TotaisDebitoCredito,
} from './contas-snc.ts';
export {
  compararDatas,
  criarDataCivil,
  diaAnterior,
  diasEntre,
  diaSeguinte,
  fimDoMes,
  formatarData,
  somarDias,
  type DataCivil,
} from './data-civil.ts';
export { DATAS_PRIMAVERA, lerDataPrimavera, type DataPrimavera } from './data-primavera.ts';
export {
  afinidade,
  numerosDoDescritivo,
  palavrasDoDescritivo,
  PALAVRAS_DE_PARAGEM,
  PESOS_AFINIDADE,
  termosDoDescritivo,
} from './descritivos.ts';
export { FORMATO_BBAN_POR_PAIS, validarIban } from './iban.ts';
export {
  verificarSaft,
  VERIFICACOES_SAFT,
  type CodigoVerificacaoSaft,
  type ContaDoPlano,
  type FichaDeTerceiro,
  type LancamentoParaVerificar,
  type LinhaParaVerificar,
  type RegistosSaft,
  type ResultadoVerificacao,
  type VerificacaoSaft,
} from './integridade-saft.ts';
export {
  compararLinhasDeLancamento,
  lerInteiro,
  type LancamentoContabilistico,
  type LinhaComLancamento,
  type LinhaDeLancamento,
} from './lancamentos.ts';
export { eConsumidorFinal, NIF_CONSUMIDOR_FINAL, nifValido, PREFIXOS_NIF } from './nif.ts';
export {
  numeroCompletoDoDocumento,
  numerosCoincidem,
  numerosDeDocumento,
  numerosReferidos,
  todosOsNumeros,
} from './numeros-de-documento.ts';
export {
  completarLimites,
  LIMITES_SOMA_POR_OMISSAO,
  procurarSoma,
  type ItemSoma,
  type LimitesSoma,
  type PreferenciaSoma,
  type ResultadoSoma,
} from './procurar-soma.ts';
export { normalizarTexto } from './texto.ts';
