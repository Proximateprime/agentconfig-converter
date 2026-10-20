import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

test('Guardrails tab works on a 390x844 mobile viewport with no overflow or console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');
  await page.getByTestId('starter-cautious').click();
  await expect(page.getByTestId('preview-claude')).toContainText('Bash(npm run *)');

  const guardrailsOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(guardrailsOverflow.scrollWidth).toBeLessThanOrEqual(guardrailsOverflow.clientWidth + 1);

  await page.getByTestId('tab-sync').click();
  await page.getByTestId('sync-claude-input').fill('{"permissions":{"allow":["Bash(git push *)"]}}');
  await page.getByTestId('sync-codex-toml-input').fill('approval_policy = "never"\nsandbox_mode = "workspace-write"\n');
  await page.getByTestId('compare-btn').click();
  await expect(page.getByTestId('sync-table')).toBeVisible();

  const syncOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(syncOverflow.scrollWidth).toBeLessThanOrEqual(syncOverflow.clientWidth + 1);

  expect(errors, `unexpected console/page errors: ${errors.join('; ')}`).toEqual([]);
});
