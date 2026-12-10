import { defineConfig } from 'vitest/config';

// Projeto do Vitest da API. O arranque global cria uma base de dados nova por corrida
// (src/database/preparar-base.ts) e passa as ligações aos testes por `inject`.
export default defineConfig({
  test: {
    name: '@bate-certo/api',
    globalSetup: ['./testes/arranque-global.ts'],
    // Para os beforeAll/afterAll dos testes (dados de partida no PostgreSQL). Não vale para o
    // globalSetup: o arranque global (base nova e migrações) não tem limite de tempo do Vitest.
    hookTimeout: 60_000,
  },
});
