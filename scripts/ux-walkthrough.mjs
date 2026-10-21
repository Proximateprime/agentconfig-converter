// Human-style walkthrough: real clicks, records whether each control did something visible within 1s.
// Usage: BASE_URL=https://agentconfig-converter.netlify.app OUT=screenshots/ux-audit-before node scripts/ux-walkthrough.mjs
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const base = process.env.BASE_URL || 'http://127.0.0.1:4173';
const out = process.env.OUT || 'screenshots/ux-audit-before';
const sendFeedback = process.env.SEND_FEEDBACK === '1';
fs.mkdirSync(out, { recursive: true });
const results = [];
const browser = await chromium.launch();

async function setupPage(viewport, tag) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
  page.on('requestfailed', (r) => errors.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`));
  await page.addInitScript(() => {
    window.__mut = 0; window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`));
    new MutationObserver((m) => (window.__mut += m.length)).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  await page.goto(base);
  await page.waitForLoadState('networkidle');
  return { ctx, page, errors, tag };
}

async function act(env, name, fn) {
  const { page, errors, tag } = env;
  const before = await page.evaluate(() => ({ m: window.__mut, csp: window.__csp.length, text: document.body.innerText.length, url: location.href }));
  const errBefore = errors.length;
  let download = null;
  const dlP = page.waitForEvent('download', { timeout: 1000 }).then((d) => (download = d.suggestedFilename())).catch(() => {});
  let err = '';
  try { await fn(page); } catch (e) { err = String(e.message).split('\n')[0]; }
  await dlP;
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({ m: window.__mut, csp: window.__csp.slice(), text: document.body.innerText.length, url: location.href }));
  const r = {
    view: tag, control: name, mutations: after.m - before.m, download, error: err,
    newCsp: after.csp.slice(before.csp), newConsole: errors.slice(errBefore),
  };
  r.visible = !err && (r.mutations > 0 || !!download || after.url !== before.url);
  results.push(r);
  console.log(`${r.visible ? 'OK  ' : 'DEAD'} [${tag}] ${name}${download ? ' (download ' + download + ')' : ''} mut=${r.mutations}${err ? ' ERR ' + err : ''}${r.newCsp.length ? ' CSP ' + r.newCsp.join('|') : ''}${r.newConsole.length ? ' CONSOLE ' + r.newConsole.join('|') : ''}`);
  return r;
}

const SAMPLE_SETTINGS = JSON.stringify({ permissions: { allow: ['Bash(npm run test:*)', 'Read(./src/**)'], deny: ['Bash(rm -rf:*)', 'Read(./.env)'], ask: ['Bash(git push:*)'] } }, null, 2);

async function walk(viewport, tag) {
  const env = await setupPage(viewport, tag);
  const { page } = env;
  await page.screenshot({ path: `${out}/${tag}-01-landing.png` });

  // Sweep every visible button/label/select/link per tab
  const tabs = await page.locator('[role=tab]').all();
  const tabNames = [];
  for (const t of tabs) tabNames.push((await t.innerText()).trim());
  for (const tn of tabNames) {
    await act(env, `tab "${tn}"`, (p) => p.getByRole('tab', { name: tn }).click());
    await page.screenshot({ path: `${out}/${tag}-tab-${tn.replace(/\W+/g, '_')}.png`, fullPage: true });
    const sel = '.tab-panel.active button:visible, .tab-panel.active label.btn:visible, .tab-panel.active a:visible';
    const total = await page.locator(sel).count();
    const seenLabels = new Map();
    for (let i = 0; i < total; i++) {
      await page.getByRole('tab', { name: tn }).click();
      const c = page.locator(sel).nth(i);
      if (!(await c.count())) break;
      let label = '';
      try { label = ((await c.innerText({ timeout: 500 })) || (await c.getAttribute('aria-label')) || '').trim().slice(0, 50); } catch { continue; }
      const k = seenLabels.get(label) || 0; seenLabels.set(label, k + 1);
      if (k >= 2) continue; // don't click 15 identical "+ Add rule" buttons
      if (/^Remove/.test(label)) continue;
      const isFileLabel = await c.evaluate((el) => el.tagName === 'LABEL');
      if (isFileLabel) {
        await act(env, `[${tn}] "${label}" (file chooser)`, async (p) => {
          const fc = p.waitForEvent('filechooser', { timeout: 1000 });
          await c.click({ timeout: 1000 });
          await fc;
        });
        continue;
      }
      await act(env, `[${tn}] "${label}"`, () => c.click({ timeout: 1000 }));
      if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
    }
  }

  // ---- Realistic newbie paths ----
  await page.getByRole('tab').first().click();
  await page.evaluate(() => window.scrollTo(0, 0));
  // paste a sample settings.json
  const ta = page.locator('textarea').first();
  await act(env, 'paste sample settings.json into first textarea + click import', async (p) => {
    await ta.click(); await ta.fill(SAMPLE_SETTINGS);
    await p.getByRole('button', { name: /import/i }).first().click({ timeout: 1000 });
  });
  await page.screenshot({ path: `${out}/${tag}-02-after-import.png`, fullPage: true });
  // edit a guardrail
  await act(env, 'edit first rule pattern', async (p) => {
    const inp = p.locator('.rule-table input[type=text]').first();
    await inp.click(); await inp.fill('npm run lint');
  });
  // copy actions
  const copyBtns = page.getByRole('button', { name: /^copy/i });
  const n = await copyBtns.count();
  for (let i = 0; i < Math.min(n, 2); i++) {
    const r = await act(env, `copy button #${i + 1} ("${(await copyBtns.nth(i).innerText()).trim()}")`, () => copyBtns.nth(i).click({ timeout: 1000 }));
    const clip = await page.evaluate(() => navigator.clipboard.readText().catch((e) => 'ERR ' + e.message));
    r.clipboard = clip.slice(0, 40);
    console.log('     clipboard ->', JSON.stringify(r.clipboard), ' visible feedback?', r.visible);
  }

  // upload a settings.json the way a human would (file chooser from the first visible upload control)
  fs.writeFileSync('/tmp/settings.json', SAMPLE_SETTINGS);
  await page.getByRole('tab').first().click();
  const uploadCtl = page.locator('.tab-panel.active').getByRole('button', { name: /^upload a file/i }).or(page.locator('.tab-panel.active label.btn')).first();
  if (await uploadCtl.count()) {
    await act(env, 'upload settings.json on first tab', async (p) => {
      const fc = p.waitForEvent('filechooser', { timeout: 1500 });
      await uploadCtl.click({ timeout: 1000 });
      await (await fc).setFiles('/tmp/settings.json');
    });
  } else {
    results.push({ view: tag, control: 'upload settings.json on first tab', visible: false, error: 'no upload control on landing tab' });
    console.log(`DEAD [${tag}] upload settings.json on first tab: no upload control on landing tab`);
  }
  await page.getByRole('tab', { name: /rules/i }).click();
  await act(env, 'Rules tab: upload settings.json via Choose files', async (p) => {
    const fc = p.waitForEvent('filechooser', { timeout: 1500 });
    await p.locator('.tab-panel.active').getByText('Choose files', { exact: true }).click({ timeout: 1000 });
    await (await fc).setFiles('/tmp/settings.json');
  });
  await page.screenshot({ path: `${out}/${tag}-02b-rules-upload-settings.png`, fullPage: true });
  await act(env, 'Rules tab: load Claude example', (p) => p.locator('.tab-panel.active').getByRole('button', { name: /claude/i }).first().click({ timeout: 1000 }));
  const dl = page.locator('.tab-panel.active').getByRole('button', { name: /download/i });
  for (let i = 0; i < Math.min(await dl.count(), 2); i++) await act(env, `Rules tab: ${(await dl.nth(i).innerText()).trim()}`, () => dl.nth(i).click({ timeout: 1000 }));
  const vc = page.locator('.tab-panel.active .viewer-toolbar button');
  if (await vc.count()) await act(env, 'Rules tab: viewer Copy', () => vc.first().click({ timeout: 1000 }));
  await page.screenshot({ path: `${out}/${tag}-02c-rules-example.png`, fullPage: true });

  // check sync realistic
  await page.getByRole('tab', { name: /sync/i }).click();
  await act(env, 'check sync with pasted Claude only', async (p) => {
    await p.getByTestId('sync-claude-input').fill(SAMPLE_SETTINGS);
    await p.getByRole('button', { name: /^check sync$/i }).click();
  });
  await act(env, 'check sync with invalid JSON', async (p) => {
    await p.getByTestId('sync-claude-input').fill('{ not json');
    await p.getByRole('button', { name: /^check sync$/i }).click();
  });
  await page.screenshot({ path: `${out}/${tag}-03-sync.png`, fullPage: true });

  // feedback
  const fbBtn = page.getByRole('button', { name: /what else|feedback/i }).first();
  await act(env, 'open feedback', () => fbBtn.click({ timeout: 1000 }));
  await act(env, 'feedback Send empty', (p) => p.locator('dialog[open]').getByRole('button', { name: /send/i }).click({ timeout: 1000 }));
  await page.screenshot({ path: `${out}/${tag}-04-feedback-empty.png` });
  if (sendFeedback && tag === 'desktop') {
    await act(env, 'feedback Send real TEST message', async (p) => {
      await p.locator('dialog[open] textarea').fill('TEST from Jarvis — automated UX walkthrough, please ignore.');
      await p.locator('dialog[open]').getByRole('button', { name: /send/i }).click();
      await p.waitForTimeout(3000);
    });
    await page.screenshot({ path: `${out}/${tag}-05-feedback-sent.png` });
  }
  await page.keyboard.press('Escape');
  const privBtn = page.getByRole('button', { name: /privacy/i }).first();
  await act(env, 'open privacy', () => privBtn.click({ timeout: 1000 }));
  await act(env, 'privacy -> open feedback', (p) => p.locator('dialog[open]').getByRole('button', { name: /feedback/i }).click({ timeout: 1000 }));
  await page.screenshot({ path: `${out}/${tag}-06-privacy-feedback.png` });
  const csp = await page.evaluate(() => window.__csp);
  console.log(`[${tag}] total CSP violations: ${csp.length}`, csp.slice(0, 5));
  console.log(`[${tag}] console:`, env.errors.slice(0, 10));
  await env.ctx.close();
}

await walk({ width: 1280, height: 800 }, 'desktop');
await walk({ width: 390, height: 844 }, 'mobile');
await browser.close();
fs.writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2));
console.log('DEAD count:', results.filter((r) => !r.visible).length, '/', results.length);
