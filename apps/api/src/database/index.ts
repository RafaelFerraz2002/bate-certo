// A única porta do resto da API para a base de dados (desenho do #49, 4.1): a entrada com o
// contexto das empresas, a do gabinete com as suas consultas (#51, #52) e os tipos das tabelas. Não
// se exporta a `Pool`, a ligação, nem nada do utilizador de administração.
export { BASE_DE_DADOS, BaseDeDadosModule } from './base-de-dados.module.ts';
export { criarBaseDeDados, type BaseDeDados, type Transacao } from './base-de-dados.ts';
export type { EmpresaGuardada, PessoaDoGabinete, QuemPede } from './consultas-de-gestao.ts';
export type {
  ConsultasDoGabinete,
  SessaoGuardada,
  UtilizadorParaEntrar,
} from './consultas-do-gabinete.ts';
export type { ContaBancaria, NovaContaBancaria, Papel } from './esquema/index.ts';
