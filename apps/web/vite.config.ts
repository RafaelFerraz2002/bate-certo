import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// A aplicação web (#164; ADR-001, secção 4): React, com o Tailwind CSS e o atalho `@/` do
// tsconfig.json. O `build` escreve em dist/, que a API serve (BATE_CERTO_WEB_PASTA). No `dev`, os
// pedidos a /api/… seguem para a API a correr na porta 3000 (`pnpm --filter @bate-certo/api start`).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { tsconfigPaths: true },
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
  build: { outDir: 'dist', sourcemap: true },
});
