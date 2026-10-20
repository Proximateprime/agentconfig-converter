import { expect, test } from '@playwright/test';

test('makes no requests to non-same-origin hosts during a full convert + download flow', async ({ page }) => {
  const foreignRequests: string[] = [];

  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    if (url.origin !== new URL(page.url() || 'http://127.0.0.1:4173').origin && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
      foreignRequests.push(req.url());
    }
  });

  await page.goto('/');
  await page.getByTestId('example-btn-claude').click();
  await page.getByTestId('target-select').selectOption('codex');

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-zip-btn').click();
  await downloadPromise;

  expect(foreignRequests).toEqual([]);
});
