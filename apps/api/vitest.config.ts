import { defineConfig, mergeConfig } from 'vitest/config';
import vite from './vite.config.ts';

// Projeto do Vitest da API. O arranque global cria uma base de dados nova por corrida
// (src/database/preparar-base.ts) e passa as ligações aos testes por `inject`.
// Do vite.config.ts vêm as opções do compilador para os decorators do NestJS (#163).
export default mergeConfig(
  { oxc: vite.oxc },
  defineConfig({
    test: {
      name: '@bate-certo/api',
      globalSetup: ['./testes/arranque-global.ts'],
      // Para os beforeAll/afterAll dos testes (dados de partida no PostgreSQL). Não vale para o
      // globalSetup: o arranque global (base nova e migrações) não tem limite de tempo do Vitest.
      hookTimeout: 60_000,
    },
  }),
);
