// A página inicial servida pela API (#164): fala com a API pela rota de saúde e passa na
// verificação de acessibilidade (ADR-005, secção 5: falha com erros graves).
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('a página inicial mostra que o servidor está a responder', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1, name: 'Bate Certo' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('O servidor está a responder.');
});

test('um endereço da aplicação abre a web, e não um erro da API', async ({ page }) => {
  await page.goto('/empresas/1');

  await expect(page.getByRole('heading', { name: 'Página não encontrada' })).toBeVisible();
  await page.getByRole('link', { name: 'Voltar ao início' }).click();
  await expect(page).toHaveURL('/');
});

test('a página inicial não tem erros de acessibilidade graves', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveText('O servidor está a responder.');

  const resultado = await new AxeBuilder({ page }).analyze();
  const graves = resultado.violations.filter(
    (falha) => falha.impact === 'serious' || falha.impact === 'critical',
  );
  expect(graves).toEqual([]);
});
