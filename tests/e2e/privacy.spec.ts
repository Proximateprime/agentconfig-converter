import { expect, test } from '@playwright/test';

test('privacy notice is visible on load', async ({ page }) => {
  await page.goto('/');
  const banner = page.getByTestId('privacy-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(/runs in your browser/i);
  await expect(banner).toContainText(/no uploads, no tracking/i);
});

test('page title and header are present', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/AgentConfig/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('guardrails for Claude Code, Codex and Cursor');
});

test('switching tabs updates the page title', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Guardrails/);
  await page.getByTestId('tab-rules').click();
  await expect(page).toHaveTitle(/Rules & skills/);
  await page.getByTestId('tab-sync').click();
  await expect(page).toHaveTitle(/Check sync/);
});
