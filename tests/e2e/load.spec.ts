import type { Page } from '@playwright/test';
import { expect, test } from './extension';

function pageErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

test('registers the extension service worker and loads popup and options', async ({
  page,
  extensionId,
}) => {
  expect(extensionId).toMatch(/^[a-p]{32}$/);
  const errors = pageErrors(page);

  for (const path of ['popup.html', 'options.html']) {
    const response = await page.goto(`chrome-extension://${extensionId}/${path}`);
    expect(response?.ok()).toBe(true);
    await expect(page.locator('html')).toHaveAttribute(
      'data-accent',
      path === 'popup.html' ? 'pink' : 'gray',
    );
    if (path === 'options.html') await expect(page.locator('#root')).toBeEmpty();
    else await expect(page.locator('main')).toHaveCSS('width', '368px');
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    }
  }
  expect(errors).toEqual([]);
});

test.describe('store content script', () => {
  test.use({ build: 'production' });

  test('keeps a single closed host in the top frame without changing or fetching from the page', async ({
    page,
    context,
    extensionId,
  }) => {
    const fixture = 'http://127.0.0.1:41731';
    const permittedRequests = new Set([
      `${fixture}/one`,
      `${fixture}/two`,
      `${fixture}/frame`,
      `${fixture}/favicon.ico`,
    ]);
    const unexpected: string[] = [];
    page.on('request', (request) => {
      if (/^https?:/.test(request.url()) && !permittedRequests.has(request.url())) {
        unexpected.push(request.url());
      }
    });
    await context.route(`${fixture}/**`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: route.request().url().endsWith('/frame')
          ? '<p>Frame</p>'
          : '<style>* { position: static !important } #target { width: 120px; height: 80px; color: red }</style><div id="target"></div><iframe src="/frame"></iframe>',
      }),
    );

    const host = page.locator('html > alink-mate');
    for (const navigate of [
      () => page.goto(`${fixture}/one`),
      () => page.reload(),
      () => page.goto(`${fixture}/two`),
      () => page.goBack(),
      () => page.goForward(),
    ]) {
      await navigate();
      await expect(host).toHaveCount(1);
      await expect(host).toHaveCSS('position', 'fixed');
      expect(await host.evaluate((element) => element.shadowRoot)).toBeNull();
      await expect(page.frameLocator('iframe').locator('p')).toHaveText('Frame');
      await expect(page.frameLocator('iframe').locator('alink-mate')).toHaveCount(0);
      const target = page.locator('#target');
      await expect(target).toHaveCSS('width', '120px');
      await expect(target).toHaveCSS('height', '80px');
      await expect(target).toHaveCSS('color', 'rgb(255, 0, 0)');
      expect(await target.boundingBox()).toEqual({ x: 8, y: 8, width: 120, height: 80 });
      expect(await page.locator('style').count()).toBe(1);
    }
    expect(extensionId).toMatch(/^[a-p]{32}$/);
    expect(unexpected).toEqual([]);
  });
});

test.describe('standalone development build', () => {
  test.use({ build: 'development' });

  test('loads the extension popup without a development server or console errors', async ({
    page,
    extensionId,
  }) => {
    expect(extensionId).toMatch(/^[a-p]{32}$/);
    const errors = pageErrors(page);
    const response = await page.goto(`chrome-extension://${extensionId}/popup.html`);
    expect(response?.ok()).toBe(true);
    await expect(page.locator('html')).toHaveAttribute('data-accent', 'pink');
    await expect(page.locator('main')).toHaveCSS('width', '368px');
    expect(errors).toEqual([]);
  });
});

test.describe('store build', () => {
  test.use({ build: 'production' });

  test('does not serve development pages', async ({ page, extensionId }) => {
    for (const path of ['dev-preview.html', 'dev-isolation.html']) {
      await expect(page.goto(`chrome-extension://${extensionId}/${path}`)).rejects.toThrow(
        /net::ERR_/,
      );
    }
  });
});
