// Usage: BASE_URL=https://... node scripts/screenshots.mjs
import { chromium } from '@playwright/test';
const base = process.env.BASE_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch();
for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 375, height: 812 }]]) {
  const page = await browser.newPage({ viewport });
  await page.goto(base);
  await page.screenshot({ path: `screenshots/${name}-landing.png` });
  await page.getByTestId('example-btn-cursor').click();
  await page.getByTestId('target-select').selectOption('claude');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `screenshots/${name}-converted-full.png`, fullPage: true });
  await page.close();
}
await browser.close();
console.log('done');
