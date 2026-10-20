import { expect, test } from '@playwright/test';

test('submitting feedback shows the success copy on a mocked 200 response', async ({ page }) => {
  await page.goto('/');
  await page.route('**/', async (route) => {
    if (route.request().method() === 'POST') return route.fulfill({ status: 200, body: 'ok' });
    return route.continue();
  });

  await page.getByTestId('open-feedback-btn').click();
  await page.getByTestId('feedback-message').fill('Please add Windsurf support.');
  await page.getByTestId('feedback-submit').click();

  await expect(page.getByTestId('feedback-status')).toContainText('Thanks. I read every one of these.');
});

test('submitting feedback shows the error copy + Retry on a mocked failure, and Retry can recover', async ({ page }) => {
  await page.goto('/');
  let shouldFail = true;
  await page.route('**/', async (route) => {
    if (route.request().method() === 'POST') {
      return shouldFail ? route.fulfill({ status: 500, body: 'fail' }) : route.fulfill({ status: 200, body: 'ok' });
    }
    return route.continue();
  });

  await page.getByTestId('open-feedback-btn').click();
  await page.getByTestId('feedback-message').fill('Please add Windsurf support.');
  await page.getByTestId('feedback-submit').click();

  await expect(page.getByTestId('feedback-status')).toContainText("That didn't send. Try again in a minute.");
  await expect(page.getByTestId('feedback-retry')).toBeVisible();

  shouldFail = false;
  await page.getByTestId('feedback-retry').click();
  await expect(page.getByTestId('feedback-status')).toContainText('Thanks. I read every one of these.');
});

test('an empty message is rejected client-side without any network request', async ({ page }) => {
  let posted = false;
  await page.route('**/', async (route) => {
    if (route.request().method() === 'POST') posted = true;
    return route.continue();
  });

  await page.goto('/');
  await page.getByTestId('open-feedback-btn').click();
  await page.getByTestId('feedback-submit').click();

  await expect(page.getByTestId('feedback-status')).toContainText("can’t be empty");
  expect(posted).toBe(false);
});

test('a filled honeypot is treated as spam: shows success but sends nothing', async ({ page }) => {
  let posted = false;
  await page.route('**/', async (route) => {
    if (route.request().method() === 'POST') posted = true;
    return route.continue();
  });

  await page.goto('/');
  await page.getByTestId('open-feedback-btn').click();
  await page.getByTestId('feedback-message').fill('Buy my product');
  await page.locator('[data-testid="feedback-honeypot"]').evaluate((el: HTMLInputElement) => (el.value = 'http://spam.example'));
  await page.getByTestId('feedback-submit').click();

  await expect(page.getByTestId('feedback-status')).toContainText('Thanks. I read every one of these.');
  expect(posted).toBe(false);
});

test('network: using the app end to end makes zero requests, submitting feedback makes exactly one same-origin POST', async ({
  page,
  baseURL,
}) => {
  const appOrigin = new URL(baseURL || 'http://127.0.0.1:4173').origin;
  const foreignRequests: string[] = [];
  const posts: { url: string; origin: string; contentType: string | undefined }[] = [];

  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    if (url.origin !== appOrigin && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
      foreignRequests.push(req.url());
    }
    if (req.method() === 'POST') {
      posts.push({ url: req.url(), origin: url.origin, contentType: req.headers()['content-type'] });
    }
  });
  await page.route('**/', async (route) => {
    if (route.request().method() === 'POST') return route.fulfill({ status: 200, body: 'ok' });
    return route.continue();
  });

  await page.goto('/');
  await page.getByTestId('starter-cautious').click();
  await page.getByTestId('tab-rules').click();
  await page.getByTestId('example-btn-claude').click();
  await page.getByTestId('tab-sync').click();

  // Up to this point: zero POSTs, no foreign requests — matches the "nothing leaves your browser" promise.
  expect(foreignRequests).toEqual([]);
  expect(posts).toEqual([]);

  await page.getByTestId('open-feedback-btn').click();
  await page.getByTestId('feedback-message').fill('Please add Windsurf support.');
  await page.getByTestId('feedback-submit').click();
  await expect(page.getByTestId('feedback-status')).toContainText('Thanks.');

  expect(foreignRequests).toEqual([]);
  expect(posts).toHaveLength(1);
  expect(posts[0].origin).toBe(appOrigin);
  expect(posts[0].contentType).toContain('application/x-www-form-urlencoded');
});
