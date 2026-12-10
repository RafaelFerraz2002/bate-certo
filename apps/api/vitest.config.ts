import { defineConfig } from 'vitest/config';

// Projeto do Vitest da API. O arranque global cria uma base de dados nova por corrida
// (src/database/preparar-base.ts) e passa as ligações aos testes por `inject`.
export default defineConfig({
  test: {
    name: '@bate-certo/api',
    globalSetup: ['./testes/arranque-global.ts'],
    // O arranque (e as migrações) podem demorar no primeiro uso.
    hookTimeout: 60_000,
  },
});
