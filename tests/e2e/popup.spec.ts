import { resolve } from 'node:path';
import { chromium, type BrowserContext } from '@playwright/test';
import {
  checking,
  expect,
  failedTitle,
  login,
  mate,
  mockOrigin,
  mockWeb,
  openPage,
  popupUrl,
  test,
  title,
  webOrigin,
  worker,
} from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

test.use({ trace: 'off' });

async function openPopup(context: BrowserContext, extensionId: string) {
  const service = await worker(context);
  const opened = context.waitForEvent('page');
  await service.evaluate(
    (url) => chrome.tabs.create({ url, active: false }),
    popupUrl(extensionId),
  );
  const popup = await opened;
  await expect(popup.locator('main')).toHaveCSS('width', '320px');
  return popup;
}

test('opens the native toolbar popup and Chrome closes it when login opens', async ({
  page,
  context,
  extensionId,
}) => {
  await mockWeb(context);
  const service = await worker(context);
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  const restricted = await context.newPage();
  await restricted.goto('chrome://version/');
  await restricted.bringToFront();
  await service.evaluate(() => chrome.action.openPopup());
  await expect
    .poll(() =>
      page.evaluate(() => {
        const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
        return {
          width: popup?.document.querySelector('main')?.getBoundingClientRect().width,
          notice: popup?.document.querySelector('.popup-notice')?.textContent,
          heading: popup?.document.querySelector('h2')?.textContent,
        };
      }),
    )
    .toEqual({ width: 320, notice: '이 페이지에는 메이트를 띄울 수 없어요', heading: title });
  const opened = context.waitForEvent('page');
  await page.evaluate(() => {
    const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
    popup?.document.querySelector('button')?.click();
  });
  await expect(await opened).toHaveURL(`${webOrigin}/login`);
  await expect
    .poll(() => page.evaluate(() => chrome.extension.getViews({ type: 'popup' }).length))
    .toBe(0);
});

test('uses the selected portrait and theme and opens login via Tab and Enter', async ({
  page,
  context,
  extensionId,
}) => {
  await mockWeb(context);
  await openPage(page);
  const popup = await openPopup(context, extensionId);
  await expect(popup.locator('.popup-portrait')).toHaveCSS('background-image', /a-pink\/32\/atlas/);
  await expect(popup.getByRole('heading')).toHaveText(title);
  await expect(popup.locator('p')).toHaveCount(0);
  await expect(popup.locator('.popup-notice')).toHaveCount(0);
  const service = await worker(context);
  await mate(page).click();
  await expect(login(page)).toBeVisible();
  for (const [character, accent] of [
    ['a-pink', 'pink'],
    ['a-gray', 'gray'],
    ['a-blue', 'blue'],
    ['jun', 'blue'],
    ['min', 'blue'],
  ] as const) {
    await service.evaluate(
      (value) => chrome.storage.sync.set({ 'settings.mate.character': value }),
      character,
    );
    await expect(popup.locator('html')).toHaveAttribute('data-accent', accent);
    await expect(popup.locator('.popup-portrait')).toHaveCSS(
      'background-image',
      new RegExp(`${character}/32/atlas`),
    );
    await expect(
      page
        .locator('[data-accent]')
        .filter({ has: login(page) })
        .last(),
    ).toHaveAttribute('data-accent', accent);
    await expect
      .poll(async () => {
        const [bubbleColor, popupColor] = await Promise.all(
          [login(page), login(popup)].map((button) =>
            button.evaluate((element) => getComputedStyle(element).backgroundColor),
          ),
        );
        return bubbleColor === popupColor;
      })
      .toBe(true);
  }
  for (const colorScheme of ['dark', 'light'] as const) {
    await popup.emulateMedia({ colorScheme });
    await page.emulateMedia({ colorScheme });
    await expect(popup.locator('html')).toHaveAttribute('data-theme', colorScheme);
    await expect(
      page
        .locator('[data-theme]')
        .filter({ has: login(page) })
        .last(),
    ).toHaveAttribute('data-theme', colorScheme);
    const card = page.getByRole('dialog');
    await expect(card).toHaveCSS('border-top-width', '1px');
    await expect(card).not.toHaveCSS('border-top-color', /^(transparent|rgba\(.*[, ]0\))$/);
  }
  await popup.bringToFront();
  await popup.keyboard.press('Tab');
  await expect(login(popup)).toBeFocused();
  await expect(popup.locator('button:focus-visible')).toHaveCount(1);
  const opened = context.waitForEvent('page');
  await popup.keyboard.press('Enter');
  await expect(await opened).toHaveURL(`${webOrigin}/login`);
});

test('shows hidden and unsupported strips independently of the auth panel', async ({
  page,
  context,
  extensionId,
}) => {
  await openPage(page);
  const service = await worker(context);
  await service.evaluate(() => chrome.storage.sync.set({ 'settings.mate.visible': false }));
  await expect(mate(page)).toHaveCount(0);
  const hidden = await openPopup(context, extensionId);
  await expect(hidden.locator('.popup-notice')).toHaveText('메이트가 숨겨져 있어요');
  await expect(login(hidden)).toBeVisible();
  await hidden.close();
  await page.goto('chrome://version/');
  const unavailable = await openPopup(context, extensionId);
  await expect(unavailable.locator('.popup-notice')).toHaveText(
    '이 페이지에는 메이트를 띄울 수 없어요',
  );
  await expect(login(unavailable)).toBeVisible();
});

test('drops the unsupported strip after reloading a page that predates extension installation', async () => {
  const fresh = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: ['--enable-unsafe-extension-debugging'],
    ignoreDefaultArgs: ['--disable-extensions'],
  });
  try {
    const page = fresh.pages()[0]!;
    await page.goto(`${mockOrigin}/fixture/page/bubble`);
    const cdp = await fresh.browser()!.newBrowserCDPSession();
    const { id } = await cdp.send('Extensions.loadUnpacked', {
      path: resolve('.output/chrome-mv3-e2e'),
    });
    const inspector = await fresh.newPage();
    await inspector.goto(`chrome-extension://${id}/options.html`);
    await inspector.evaluate(() => chrome.runtime.sendMessage({ type: 'auth/get-state' }));
    await page.bringToFront();
    const oldTab = await openPopup(fresh, id);
    await expect(oldTab.locator('.popup-notice')).toHaveText(
      '이 페이지에는 메이트를 띄울 수 없어요',
    );
    await oldTab.close();
    await page.reload();
    await expect(mate(page)).toBeVisible();
    const refreshed = await openPopup(fresh, id);
    await expect(login(refreshed)).toBeVisible();
    await expect(refreshed.locator('.popup-notice')).toHaveCount(0);
  } finally {
    await fresh.close();
  }
});

test('updates the already-open popup on login and logout and has no signed-in action', async ({
  page,
  context,
  extensionId,
}) => {
  await openPage(page);
  const popup = await openPopup(context, extensionId);
  await expect(login(popup)).toBeVisible();
  const web = await context.newPage();
  await web.goto(`${mockOrigin}/fixture/login`);
  const check = await context.newPage();
  await check.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  const forceRefresh = () =>
    check.evaluate(() => chrome.runtime.sendMessage({ type: 'dev/auth-refresh' }));
  await forceRefresh();
  await expect(popup.getByRole('heading')).toHaveText('로그인되어 있어요');
  await expect(popup.locator('.auth-signed-in span')).toBeVisible();
  await expect(popup.getByRole('button')).toHaveCount(0);
  await expect(mate(page)).toHaveAttribute('aria-haspopup', 'dialog');
  await page.bringToFront();
  const reopened = await openPopup(context, extensionId);
  await expect(reopened.getByRole('heading')).toHaveText('로그인되어 있어요');
  await web.goto(`${mockOrigin}/fixture/logout`);
  await forceRefresh();
  await expect(login(popup)).toBeVisible();
  await expect(login(reopened)).toBeVisible();
  await expect(mate(page)).toHaveAttribute('aria-haspopup', 'dialog');
  await page.bringToFront();
  await mate(page).click();
  await expect(login(page)).toBeVisible();
});

test.describe('slow or failed refresh', () => {
  test.use({ initialRefresh: { delay: 1200, behavior: 'disconnect' } });

  test('shows the skeleton, spinner and popup-specific failure copy', async ({
    page,
    context,
    extensionId,
  }) => {
    await page.goto('about:blank');
    const popup = await openPopup(context, extensionId);
    await expect(popup.locator('.animate-pulse')).toBeVisible();
    const initial = await popup.locator('main').boundingBox();
    await expect(popup.getByRole('status')).toHaveText(checking);
    expect(await popup.locator('main').boundingBox()).toEqual(initial);
    await expect(popup.getByRole('alert')).toHaveText(
      `${failedTitle}잠시 뒤 다시 열어 확인해주세요`,
    );
    await expect(popup.getByRole('button')).toHaveText('ALink 열기');
    await expect(popup.getByRole('button')).toHaveClass(/bg-secondary/);
  });
});

test('leaves the notice blank for loading, missing artwork and an unanswered ping', async ({
  page,
  context,
  extensionId,
}) => {
  await openPage(page);
  await context.addInitScript((origin) => {
    if (location.origin !== origin || location.pathname !== '/popup.html') return;
    const mode = location.search.slice(1);
    const query = chrome.tabs.query.bind(chrome.tabs);
    const status = mode === 'loading' ? 'loading' : 'complete';
    chrome.tabs.query = async (queryInfo) => {
      const tabs = await query(queryInfo);
      return tabs.map((tab): typeof tab => ({ ...tab, status }));
    };
    chrome.tabs.sendMessage = async () => {
      if (mode === 'loading') throw new Error('No receiver');
      if (mode === 'atlas') return { mounted: false, reason: 'atlas' };
      return new Promise(() => undefined);
    };
  }, `chrome-extension://${extensionId}`);
  const popup = await context.newPage();
  await popup.clock.install();
  for (const mode of ['loading', 'atlas', 'timeout']) {
    await popup.goto(`${popupUrl(extensionId)}?${mode}`);
    await expect(login(popup)).toBeVisible();
    await expect(popup.locator('.popup-notice')).toHaveCount(0);
    if (mode === 'timeout') {
      await popup.clock.fastForward(1_001);
      await expect(popup.locator('.popup-notice')).toHaveCount(0);
    }
  }
});
