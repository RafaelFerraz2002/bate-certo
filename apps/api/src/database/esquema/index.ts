// O esquema do Drizzle (a fonte das migrações geradas). A RLS e as permissões estão na migração
// escrita à mão `rls-e-permissoes`.
export { contaBancaria, type ContaBancaria, type NovaContaBancaria } from './conta-bancaria.ts';
export { empresa } from './empresa.ts';
export { gabinete } from './gabinete.ts';
