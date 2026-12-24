// O esquema do Drizzle (a fonte das migrações geradas). A RLS e as permissões estão nas migrações
// escritas à mão (`rls-e-permissoes`, `permissoes-utilizadores-sessoes-registo`).
export { acesso, type Acesso } from './acesso.ts';
export { contaBancaria, type ContaBancaria, type NovaContaBancaria } from './conta-bancaria.ts';
export { empresa } from './empresa.ts';
export { gabinete } from './gabinete.ts';
export {
  ACOES_DO_REGISTO_GABINETE,
  type AcaoDoRegistoGabinete,
  type NovoRegistoGabinete,
  registoGabinete,
  type RegistoGabinete,
} from './registo-gabinete.ts';
export { type NovaSessao, sessao, type Sessao } from './sessao.ts';
export {
  type NovoUtilizador,
  PAPEIS,
  type Papel,
  utilizador,
  type Utilizador,
} from './utilizador.ts';
