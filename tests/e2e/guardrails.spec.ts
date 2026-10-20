import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';

test.use({ viewport: { width: 1280, height: 800 } });

test('building guardrails in the editor updates all three previews live', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');
  // Guardrails is the default/active tab.
  await expect(page.getByTestId('tab-panel-guardrails')).toHaveClass(/active/);

  await page.getByTestId('starter-cautious').click();

  await expect(page.getByTestId('preview-claude')).toContainText('Bash(npm run *)');
  await expect(page.getByTestId('preview-codex')).toContainText('prefix_rule(pattern=["npm", "run"]');
  await expect(page.getByTestId('preview-cursor')).toContainText('Shell(npm run *)');

  // Edit a rule and confirm all three previews react.
  const firstPatternInput = page.getByTestId('rule-table-commands').locator('input[type="text"]').first();
  await firstPatternInput.fill('pnpm run *');
  await expect(page.getByTestId('preview-claude')).toContainText('Bash(pnpm run *)');
  await expect(page.getByTestId('preview-cursor')).toContainText('Shell(pnpm run *)');

  expect(errors, `unexpected console/page errors: ${errors.join('; ')}`).toEqual([]);
});

test('importing a pasted settings.json fills the guardrails editor', async ({ page }) => {
  await page.goto('/');

  await page.getByTestId('import-format').selectOption('claude');
  await page.getByTestId('import-main-textarea').fill(
    JSON.stringify(
      {
        permissions: {
          allow: ['Bash(git commit *)'],
          deny: ['Read(./.env)'],
        },
        defaultMode: 'default',
      },
      null,
      2
    )
  );
  await page.getByTestId('import-btn').click();

  await expect(page.getByTestId('rule-table-commands').locator('input[type="text"]').first()).toHaveValue('git commit *');
  await expect(page.getByTestId('rule-table-fileRead').locator('input[type="text"]').first()).toHaveValue('./.env');
  await expect(page.getByTestId('preview-codex')).toContainText('prefix_rule(pattern=["git", "commit"], decision="allow")');
});

test('check sync shows a mismatch, then "make Codex match Claude" resolves it', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-sync').click();

  await page.getByTestId('sync-claude-input').fill(JSON.stringify({ permissions: { allow: ['Bash(git push *)'] } }));
  await page.getByTestId('sync-codex-toml-input').fill('approval_policy = "on-request"\nsandbox_mode = "workspace-write"\n');
  await page.getByTestId('compare-btn').click();

  const table = page.getByTestId('sync-table');
  await expect(table.locator('tr.mismatch')).not.toHaveCount(0);
  await expect(page.getByTestId('sync-mismatch-count')).toContainText(/mismatch/);

  await page.getByTestId('make-codex-match-claude').click();
  await page.getByTestId('compare-btn').click();

  const commandRow = table.locator('tr', { hasText: 'git push *' });
  await expect(commandRow).not.toHaveClass(/mismatch/);
});

test('downloading all guardrails files produces a zip with the expected paths', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('starter-cautious').click();

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-all-zip').click();
  const download = await downloadPromise;

  const path = await download.path();
  expect(path).toBeTruthy();
  const buffer = await readFile(path!);
  const zip = await JSZip.loadAsync(buffer);
  const names = Object.keys(zip.files);

  expect(names).toContain('.claude/settings.json');
  expect(names).toContain('config.toml');
  expect(names).toContain('.codex/rules/guardrails.rules');
  expect(names).toContain('.cursor/cli.json');
  expect(names).toContain('guardrails.json');
});

test('makes no requests to non-same-origin hosts while using the Guardrails tab', async ({ page, baseURL }) => {
  const appOrigin = new URL(baseURL || 'http://127.0.0.1:4173').origin;
  const foreignRequests: string[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    if (url.origin !== appOrigin && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
      foreignRequests.push(req.url());
    }
  });

  await page.goto('/');
  await page.getByTestId('starter-let-it-run-tests').click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-all-zip').click();
  await downloadPromise;

  expect(foreignRequests).toEqual([]);
});
