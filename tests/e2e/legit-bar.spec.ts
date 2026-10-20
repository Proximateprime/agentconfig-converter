import { expect, test } from '@playwright/test';

const TABS = ['tab-guardrails', 'tab-rules', 'tab-sync'];

function listenForViolations(page: import('@playwright/test').Page) {
  const consoleErrors: string[] = [];
  const cspViolations: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(err.message));
  page.exposeFunction?.('__noop', () => {});
  return { consoleErrors, cspViolations };
}

test('zero console errors and zero CSP violations across every tab and both modals', async ({ page }) => {
  const { consoleErrors, cspViolations } = listenForViolations(page);

  await page.goto('/');
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { __csp: string[] }).__csp ??= [];
      (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective}: ${e.blockedURI}`);
    });
  });
  // addInitScript only applies to future navigations; re-navigate so the listener is live.
  await page.goto('/');

  for (const tabId of TABS) {
    await page.getByTestId(tabId).click();
    await page.waitForTimeout(150);
  }

  await page.getByTestId('open-feedback-btn').click();
  await page.waitForTimeout(150);
  await page.getByTestId('feedback-dialog').locator('.modal-close').click();

  await page.getByTestId('open-privacy-btn').click();
  await page.waitForTimeout(150);
  await page.getByTestId('privacy-open-feedback').click();
  await page.waitForTimeout(150);

  const cspFromPage = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []);

  expect(consoleErrors, `console/page errors: ${consoleErrors.join('; ')}`).toEqual([]);
  expect(cspFromPage, `CSP violations: ${cspFromPage.join('; ')}`).toEqual([]);
  expect(cspViolations).toEqual([]);
});

test('every internal link resolves and external links are https', async ({ page, baseURL }) => {
  const appOrigin = new URL(baseURL || 'http://127.0.0.1:4173').origin;
  await page.goto('/');

  // Open every tab + modal so their markup (and any <a> inside) is in the DOM.
  for (const tabId of TABS) await page.getByTestId(tabId).click();
  await page.getByTestId('open-feedback-btn').click();
  await page.getByTestId('feedback-dialog').locator('.modal-close').click();
  await page.getByTestId('open-privacy-btn').click();

  const hrefs = await page.evaluate(() => Array.from(document.querySelectorAll('a[href]')).map((a) => a.getAttribute('href')));
  const nonEmpty = hrefs.filter((h): h is string => Boolean(h && h.trim()));

  for (const href of nonEmpty) {
    expect(href, `link should not be a bare "#" or javascript: placeholder`).not.toBe('#');
    expect(href.startsWith('javascript:')).toBe(false);

    if (href.startsWith('http://') || href.startsWith('https://')) {
      const url = new URL(href);
      if (url.origin !== appOrigin) {
        expect(href.startsWith('https://'), `external link must be https: ${href}`).toBe(true);
      }
    } else {
      // Internal relative/absolute-path link — resolve it against the app and confirm it's not a 404.
      const res = await page.request.get(new URL(href, appOrigin).toString());
      expect(res.status(), `internal link ${href} should resolve`).toBeLessThan(400);
    }
  }
});

test('Open Graph and Twitter card meta tags are present with absolute URLs', async ({ page }) => {
  await page.goto('/');
  const meta = await page.evaluate(() => {
    const get = (sel: string) => document.querySelector(sel)?.getAttribute('content') ?? null;
    return {
      ogTitle: get('meta[property="og:title"]'),
      ogDescription: get('meta[property="og:description"]'),
      ogImage: get('meta[property="og:image"]'),
      ogUrl: get('meta[property="og:url"]'),
      ogType: get('meta[property="og:type"]'),
      twitterCard: get('meta[name="twitter:card"]'),
      twitterImage: get('meta[name="twitter:image"]'),
    };
  });

  expect(meta.ogTitle).toBeTruthy();
  expect(meta.ogDescription).toBeTruthy();
  expect(meta.ogUrl).toMatch(/^https:\/\//);
  expect(meta.ogImage).toMatch(/^https:\/\/.+\.png$/);
  expect(meta.ogType).toBe('website');
  expect(meta.twitterCard).toBe('summary_large_image');
  expect(meta.twitterImage).toMatch(/^https:\/\//);

  // The image URL itself should actually resolve (same-origin path, absolute URL points at it).
  const imagePath = new URL(meta.ogImage!).pathname;
  const res = await page.request.get(imagePath);
  expect(res.status()).toBe(200);
});

test('favicon and apple-touch-icon are served', async ({ page }) => {
  await page.goto('/');
  const svg = await page.request.get('/favicon.svg');
  const png32 = await page.request.get('/favicon-32.png');
  const touchIcon = await page.request.get('/apple-touch-icon.png');
  expect(svg.status()).toBe(200);
  expect(png32.status()).toBe(200);
  expect(touchIcon.status()).toBe(200);
});

test('visible text uses first-person singular voice, never "we"/"our"/"our team"', async ({ page }) => {
  await page.goto('/');
  for (const tabId of TABS) await page.getByTestId(tabId).click();
  await page.getByTestId('open-feedback-btn').click();
  await page.waitForTimeout(100);

  const bodyText = await page.evaluate(() => document.body.innerText);
  const matches = bodyText.match(/\bwe\b|\bwe'|\bour\b|our team/gi) ?? [];
  expect(matches, `found first-person-plural language: ${matches.join(', ')}`).toEqual([]);

  await page.getByTestId('feedback-dialog').locator('.modal-close').click();
  await page.getByTestId('open-privacy-btn').click();
  const privacyText = await page.evaluate(() => document.querySelector('[data-testid="privacy-dialog"]')?.textContent ?? '');
  const privacyMatches = privacyText.match(/\bwe\b|\bwe'|\bour\b|our team/gi) ?? [];
  expect(privacyMatches).toEqual([]);
});
