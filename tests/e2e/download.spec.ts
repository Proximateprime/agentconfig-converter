import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';

test('downloading the output triggers a .zip with the expected file paths inside', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-rules').click();

  await page.getByTestId('example-btn-claude').click();
  await page.getByTestId('target-select').selectOption('cursor');

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-zip-btn').click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toMatch(/\.zip$/);

  const path = await download.path();
  expect(path).toBeTruthy();
  const buffer = await readFile(path!);
  const zip = await JSZip.loadAsync(buffer);
  const names = Object.keys(zip.files);

  expect(names.some((n) => n.startsWith('.cursor/rules/') && n.endsWith('.mdc'))).toBe(true);
  expect(names.some((n) => n.startsWith('.cursor/skills/'))).toBe(true);
});
