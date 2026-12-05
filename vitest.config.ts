import { defineConfig } from 'vitest/config';

// Um só Vitest para o monorepo: cada pacote é um projeto, e a cobertura sai num único relatório
// (coverage/lcov.info), que o job `Cobertura` do CI compara com o main (ADR-005, secção 6; #55).
// Um pacote só: pnpm --filter @bate-certo/<pacote> test.
export default defineConfig({
  test: {
    projects: ['apps/*', 'packages/*', 'scripts'],
    passWithNoTests: true,
    coverage: {
      provider: 'v8',
      reporter: ['lcov', 'text-summary'],
      reportsDirectory: 'coverage',
      // Só o código das pastas src/. Ficam de fora só as exclusões do ADR-005: testes, código
      // gerado, migrações e ficheiros de configuração. Os pontos de entrada (*-cli.ts) também contam:
      // exportam uma função testável e só correm sozinhos com `import.meta.main`.
      // Os ecrãs só visuais (ADR-005) ganham o seu padrão com o primeiro ecrã da web (#53).
      include: ['{apps,packages}/*/src/**/*.{ts,tsx}', 'scripts/src/**/*.ts'],
      exclude: [
        '**/*.test.{ts,tsx}',
        '**/*.d.ts',
        '**/*.gen.ts',
        '**/*.config.ts',
        '**/migrations/**',
      ],
    },
  },
});
