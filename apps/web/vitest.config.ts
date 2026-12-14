import { defineConfig, mergeConfig } from 'vitest/config';
import vite from './vite.config.ts';

// Testes dos componentes (#164; ADR-001, secção 6: Testing Library), num DOM simulado (jsdom). Os
// testes ponta a ponta (e2e/, Playwright) correm à parte, com `pnpm --filter @bate-certo/web e2e`.
export default mergeConfig(
  vite,
  defineConfig({
    test: {
      name: '@bate-certo/web',
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
      setupFiles: ['./testes/preparar.ts'],
    },
  }),
);
