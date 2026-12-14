import { defineConfig, devices } from '@playwright/test';

// Testes ponta a ponta da web (#164; ADR-005, secção 5): a API a servir a web compilada, como no
// gabinete, em Chromium, Firefox e WebKit. `pnpm --filter @bate-certo/web e2e`; antes, uma vez,
// `pnpm --filter @bate-certo/web exec playwright install chromium firefox webkit`.

const PORTA = 3100;

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['list']] : 'list',
  use: { baseURL: `http://127.0.0.1:${PORTA}`, locale: 'pt-PT' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    // Compila a web e arranca a API, que a serve a partir de apps/web/dist.
    command: 'pnpm build && pnpm --filter @bate-certo/api start',
    url: `http://127.0.0.1:${PORTA}/api/saude`,
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
    env: {
      BATE_CERTO_PORTA: String(PORTA),
      // A rota de saúde não usa a base de dados (o pool só liga no primeiro pedido que a usa): o URL
      // só tem de ser válido. Os ecrãs que leem dados (o login, #167) trazem o PostgreSQL.
      BATE_CERTO_PG_APP: 'postgres://bate_certo_app@127.0.0.1:5432/bate_certo_e2e',
      BATE_CERTO_LOG_NIVEL: 'warn',
    },
  },
});
