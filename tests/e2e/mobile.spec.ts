import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 375, height: 812 } });

test('mobile viewport (375x812) has no horizontal overflow', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('privacy-banner')).toBeVisible();

  await page.getByTestId('tab-rules').click();
  await page.getByTestId('example-btn-cursor').click();

  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1);
});
