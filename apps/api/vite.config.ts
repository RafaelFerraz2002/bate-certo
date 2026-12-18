import { defineConfig } from 'vite';

// Build do servidor (#163): `vite build` junta os pontos de entrada e os nossos pacotes em dist/,
// com as bibliotecas de node_modules de fora: dist/main.js (o servidor), dist/criar-admin.js (o
// primeiro administrador, #166) e dist/gerar-api-client.js (o gerador do @bate-certo/api-client,
// que também precisa de montar a app). O compilador do Vite (oxc) emite os
// decorators antigos do TypeScript e os metadados de tipos de que a injeção de dependências do
// NestJS precisa; o Vitest (vitest.config.ts) usa as mesmas opções.
export default defineConfig({
  oxc: { decorator: { legacy: true, emitDecoratorMetadata: true } },
  build: {
    ssr: true,
    rolldownOptions: {
      input: {
        main: 'src/main.ts',
        'criar-admin': 'src/database/criar-admin-cli.ts',
        'gerar-api-client': 'src/openapi/gerar-api-client-cli.ts',
      },
    },
    outDir: 'dist',
    target: 'node24',
    sourcemap: true,
  },
});
