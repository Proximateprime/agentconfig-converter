import { expect, test } from '@playwright/test';

test('pasting a CLAUDE.md + a .claude/rules file and targeting Cursor produces .mdc output with correct frontmatter', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('tab-rules').click();

  const filenameInputs = page.getByTestId('paste-filename-input');
  const contentInputs = page.getByTestId('paste-content-textarea');

  await filenameInputs.nth(0).fill('CLAUDE.md');
  await contentInputs.nth(0).fill('# Instructions\n\n@missing/shared.md\n\nAlways follow the style guide.');

  await page.getByRole('button', { name: '+ Add another pasted file' }).click();
  await filenameInputs.nth(1).fill('.claude/rules/react.md');
  await contentInputs.nth(1).fill('---\npaths: "src/**/*.tsx"\n---\n\nUse function components only.');

  await page.getByTestId('source-select').selectOption('claude');
  await page.getByTestId('target-select').selectOption('cursor');

  const outputTree = page.getByTestId('output-tree');
  await expect(outputTree.locator('button', { hasText: 'react.mdc' })).toBeVisible();
  await expect(outputTree.locator('button', { hasText: 'project-instructions.mdc' })).toBeVisible();

  await outputTree.locator('button', { hasText: 'react.mdc' }).click();
  const viewerContent = page.getByTestId('output-viewer').locator('pre.viewer-content');
  await expect(viewerContent).toContainText('globs: src/**/*.tsx');
  await expect(viewerContent).toContainText('alwaysApply: false');

  // The unresolved @import should surface as a warning.
  const warningsPanel = page.getByTestId('warnings-panel');
  await expect(warningsPanel).toContainText('missing/shared.md');
});
