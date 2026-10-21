import { expect, test, type Page } from '@playwright/test';
import crypto from 'node:crypto';

/**
 * These tests click like a person: real mouse clicks at the element's on-screen position (no evaluate()-driven
 * clicks, no auto-scroll-to-hidden-result), and they assert that something VISIBLE happens in the viewport within
 * ~1s. The original "buttons don't work" report came from clicks whose results rendered off-screen or silently.
 */

const IS_LIVE = /netlify\.app/.test(process.env.BASE_URL ?? '');

/** Real mouse click at the centre of the element as it currently sits on screen. */
async function humanClick(page: Page, testId: string): Promise<void> {
  const el = page.getByTestId(testId);
  await el.scrollIntoViewIfNeeded();
  // Wait for any smooth scroll to settle, like a person whose eyes follow the page.
  let box = await el.boundingBox();
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(60);
    const next = await el.boundingBox();
    if (next && box && next.y === box.y && next.x === box.x) break;
    box = next;
  }
  await el.scrollIntoViewIfNeeded();
  box = await el.boundingBox();
  expect(box, `${testId} should be on screen`).toBeTruthy();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
}

async function expectToast(page: Page, text: RegExp | string): Promise<void> {
  const t = page.getByTestId('toast').filter({ hasText: text }).last();
  await expect(t).toBeVisible({ timeout: 1000 });
  await expect(t).toBeInViewport();
}

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport, permissions: ['clipboard-read', 'clipboard-write'] });

    test('REGRESSION (Mark): the first buttons on the landing page show their result on screen', async ({ page }) => {
      await page.goto('/');
      // A first-time visitor sees a clear first step without scrolling.
      await expect(page.getByTestId('start-example')).toBeInViewport();

      await humanClick(page, 'start-example');
      await expectToast(page, /example/i);
      await expect(page.getByTestId('preview-section')).toBeInViewport({ timeout: 1500 });
      await expect(page.getByTestId('preview-codex')).toContainText('prefix_rule');

      // Starters used to change only content 1–2 screens below the fold, so the click looked dead.
      await page.evaluate(() => window.scrollTo(0, 0));
      await humanClick(page, 'starter-cautious');
      await expectToast(page, /cautious/i);
      await expect(page.getByTestId('rules-section')).toBeInViewport({ timeout: 1500 });

      await page.evaluate(() => window.scrollTo(0, 0));
      await humanClick(page, 'start-scratch');
      await expectToast(page, /blank editor/i);
      await expect(page.getByTestId('add-commands-rule')).toBeInViewport({ timeout: 1500 });
      await expect(page.getByTestId('add-commands-rule')).toBeFocused();

      await page.evaluate(() => window.scrollTo(0, 0));
      await humanClick(page, 'start-import');
      await expect(page.getByTestId('import-main-textarea')).toBeInViewport({ timeout: 1500 });
      await expect(page.getByTestId('import-main-textarea')).toBeFocused();
    });

    test('REGRESSION (Mark, old-UI selectors): clicking a starter puts the editor it filled on screen', async ({ page }) => {
      await page.goto('/');
      await humanClick(page, 'starter-cautious');
      // On the old UI this table was filled ~1.5 screens below the fold — the click looked dead.
      await expect(page.getByTestId('rule-table-commands')).toBeInViewport({ timeout: 1500 });
    });

    test('every Copy button says Copied! and actually fills the clipboard', async ({ page }) => {
      await page.goto('/');
      await humanClick(page, 'start-example');
      for (const id of ['preview-claude-copy', 'preview-codex-copy', 'preview-cursor-copy', 'copy-sync-script']) {
        await humanClick(page, id);
        await expect(page.getByTestId(id)).toHaveText('Copied!', { timeout: 1000 });
        await expectToast(page, /copied/i);
      }
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      expect(clip).toContain('sync-guardrails');
    });

    test('every Download button downloads and says so on the page', async ({ page }) => {
      await page.goto('/');
      await humanClick(page, 'start-example');
      for (const [id, file] of [
        ['download-all-zip', 'guardrails.zip'],
        ['download-guardrails-json', 'guardrails.json'],
      ] as const) {
        const dl = page.waitForEvent('download');
        await humanClick(page, id);
        expect((await dl).suggestedFilename()).toBe(file);
        await expectToast(page, new RegExp(`Downloaded ${file.replace('.', '\\.')}`));
      }
    });

    test('import: empty box explains itself and keeps the editor; upload auto-detects the format', async ({ page }) => {
      await page.goto('/');
      await humanClick(page, 'starter-cautious');
      await humanClick(page, 'import-btn');
      await expectToast(page, /nothing to import/i);
      await expect(page.getByTestId('rule-table-commands').locator('input').first()).toHaveValue('npm run *');

      const chooser = page.waitForEvent('filechooser');
      await humanClick(page, 'import-upload-btn');
      await (await chooser).setFiles({
        name: 'config.toml',
        mimeType: 'text/plain',
        buffer: Buffer.from('approval_policy = "on-request"\nsandbox_mode = "workspace-write"\n'),
      });
      await expect(page.getByTestId('import-format')).toHaveValue('codex');
      await expectToast(page, /Imported config\.toml/);
      await expect(page.getByTestId('rules-section')).toBeInViewport({ timeout: 1500 });

      // Bad JSON gets a plain-words error, not a silent wipe.
      await page.getByTestId('import-format').selectOption('claude');
      await page.getByTestId('import-main-textarea').fill('{ "permissions": ');
      await humanClick(page, 'import-btn');
      await expectToast(page, /isn.t a valid Claude settings\.json/);
    });

    test('check sync: honest empty state, one-click example, no silent overwrite', async ({ page }) => {
      await page.goto('/');
      await humanClick(page, 'tab-sync');
      await expect(page.getByTestId('sync-empty')).toBeVisible();
      await expect(page.getByTestId('tab-panel-sync')).not.toContainText('agree on every rule');

      await page.getByTestId('sync-codex-toml-input').fill('approval_policy = "never"\n');
      await humanClick(page, 'make-codex-match-claude');
      await expectToast(page, /Paste your Claude settings\.json first/);
      await expect(page.getByTestId('sync-codex-toml-input')).toHaveValue('approval_policy = "never"\n');

      await humanClick(page, 'sync-example-btn');
      await expectToast(page, /mismatch/i);
      await expect(page.getByTestId('sync-table').locator('tr.mismatch')).not.toHaveCount(0);
      await humanClick(page, 'make-codex-match-claude');
      await expectToast(page, /now match Claude/);
      await humanClick(page, 'compare-btn');
      await expectToast(page, /Checked:/);
      await expect(page.getByTestId('sync-table').locator('tr', { hasText: 'git push *' })).not.toHaveClass(/mismatch/);
    });

    test('Rules & skills: example button shows the converted output on screen', async ({ page }) => {
      await page.goto('/');
      await humanClick(page, 'tab-rules');
      await humanClick(page, 'example-btn-claude');
      await expectToast(page, /Claude Code example/);
      await expect(page.getByTestId('output-tree')).toBeInViewport({ timeout: 1500 });
      const dl = page.waitForEvent('download');
      await humanClick(page, 'download-zip-btn');
      await dl;
      await expectToast(page, /Downloaded/);
    });

    test('footer links stay clickable (nothing covers them, incl. the Netlify badge)', async ({ page }) => {
      await page.goto('/');
      if (!IS_LIVE) {
        // Local preview has no Netlify badge; simulate its footprint (fixed, bottom-right, top z-index).
        await page.evaluate(() => {
          const f = document.createElement('div');
          f.style.cssText = 'position:fixed;right:0;bottom:0;width:216px;height:80px;z-index:2147483645';
          document.body.appendChild(f);
        });
      }
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.getByTestId('open-privacy-btn').click({ timeout: 2000 }); // fails if anything intercepts the click
      await expect(page.getByTestId('privacy-dialog')).toBeVisible();
      await page.getByTestId('privacy-open-feedback').click();
      await expect(page.getByTestId('feedback-dialog')).toBeVisible();
      await expect(page.getByTestId('privacy-dialog')).not.toBeVisible();
      await page.getByTestId('feedback-submit').click();
      await expect(page.getByTestId('feedback-status')).toContainText(/can.t be empty/);
    });

    test('every visible button in every tab does something visible within 1s', async ({ page }) => {
      test.setTimeout(120_000);
      await page.addInitScript(() => {
        (window as unknown as { __mut: number }).__mut = 0;
        new MutationObserver((m) => ((window as unknown as { __mut: number }).__mut += m.length)).observe(document, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
      });
      await page.goto('/');
      await humanClick(page, 'start-example'); // so preview/download buttons exist
      const dead: string[] = [];
      let choosers = 0;
      page.on('filechooser', () => choosers++); // a native file picker opening is a visible result
      for (const tab of ['tab-guardrails', 'tab-rules', 'tab-sync']) {
        await page.getByTestId(tab).click();
        const sel = '.tab-panel.active button:visible';
        const n = await page.locator(sel).count();
        for (let i = 0; i < n; i++) {
          await page.getByTestId(tab).click();
          const btn = page.locator(sel).nth(i);
          if (!(await btn.count())) break;
          const label = (await btn.innerText()).trim();
          if (/^Remove/.test(label)) continue;
          const before = await page.evaluate(() => (window as unknown as { __mut: number }).__mut);
          const choosersBefore = choosers;
          await btn.click({ timeout: 1000 });
          await page.waitForTimeout(250); // downloads, copies and file choosers all surface a toast/label change too
          const after = await page.evaluate(() => (window as unknown as { __mut: number }).__mut);
          if (after === before && choosers === choosersBefore) dead.push(`${tab}: "${label}"`);
          if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
        }
      }
      expect(dead, `buttons with no visible effect: ${dead.join(', ')}`).toEqual([]);
    });
  });
}

test.describe('live CSP headers', () => {
  test.skip(!IS_LIVE, 'only meaningful against the deployed Netlify site (set BASE_URL)');

  test('CSP allows the inline scripts of BOTH Netlify HUD variants (public badge and owner toolbar)', async ({ page, request }) => {
    const res = await request.get('/');
    const csp = res.headers()['content-security-policy'] ?? '';
    expect(csp).toContain("script-src 'self'");
    const hud = await (await request.get('/.netlify/scripts/hud?variant=public')).text();
    await page.setContent('<html><body></body></html>');
    for (const variant of ['public', 'owner-private']) {
      const srcdoc = await page.evaluate(
        ([src, v]) => {
          document.getElementById('nl-badge-frame')?.remove();
          document.getElementById('nl-hud-frame')?.remove();
          const s = document.createElement('script');
          s.dataset.nfVariant = v;
          s.dataset.netlifySiteId = 'f50b7ba2-ff9b-4662-819d-5e2ec9c900ba';
          s.dataset.appHost = 'app.netlify.com';
          s.dataset.accountTier = 'free';
          s.textContent = src.replace('document.currentScript ||', '');
          document.body.appendChild(s);
          return (document.getElementById('nl-badge-frame') ?? document.getElementById('nl-hud-frame'))?.getAttribute('srcdoc') ?? '';
        },
        [hud, variant] as const
      );
      for (const m of srcdoc.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
        const hash = `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`;
        expect(csp, `${variant} HUD inline script hash ${hash} missing from live CSP`).toContain(hash);
      }
    }
  });

  test('no CSP violations while clicking through the main flow on the live site', async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __csp: string[] }).__csp = [];
      document.addEventListener('securitypolicyviolation', (e) =>
        (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`)
      );
    });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.getByTestId('start-example').click();
    await page.getByTestId('preview-claude-copy').click();
    const dl = page.waitForEvent('download');
    await page.getByTestId('download-all-zip').click();
    await dl;
    await page.getByTestId('tab-sync').click();
    await page.getByTestId('sync-example-btn').click();
    await page.getByTestId('tab-rules').click();
    await page.getByTestId('example-btn-codex').click();
    const csp = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
    expect(csp).toEqual([]);
  });
});
