import { expect, test } from '@playwright/test';

test('privacy notice is visible on load', async ({ page }) => {
  await page.goto('/');
  const banner = page.getByTestId('privacy-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(/never leave this page/i);
});

test('page title and header are present', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/AgentConfig Converter/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('AgentConfig Converter');
});
