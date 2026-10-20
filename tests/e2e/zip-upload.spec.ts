import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = path.join(__dirname, '../../fixtures/codex-example');

async function collectFiles(dir: string, base = ''): Promise<{ relPath: string; content: Buffer }[]> {
  const entries = await readdir(dir);
  const results: { relPath: string; content: Buffer }[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry);
    const rel = base ? `${base}/${entry}` : entry;
    const s = await stat(full);
    if (s.isDirectory()) {
      results.push(...(await collectFiles(full, rel)));
    } else {
      results.push({ relPath: rel, content: await readFile(full) });
    }
  }
  return results;
}

async function buildFixtureZip(): Promise<Buffer> {
  const zip = new JSZip();
  const files = await collectFiles(FIXTURE_DIR);
  for (const f of files) zip.file(f.relPath, f.content);
  return zip.generateAsync({ type: 'nodebuffer' });
}

test('uploading a fixture zip via the file input auto-detects Codex', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-rules').click();

  const buffer = await buildFixtureZip();
  await page.getByTestId('file-picker-input').setInputFiles({
    name: 'codex-example.zip',
    mimeType: 'application/zip',
    buffer,
  });

  await expect(page.getByTestId('detected-source-label')).toContainText('OpenAI Codex');
  await expect(page.getByTestId('input-tree')).toContainText('AGENTS.md');
});
