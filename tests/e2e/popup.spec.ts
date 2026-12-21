import { resolve } from 'node:path';
import { chromium, type BrowserContext, type Page } from '@playwright/test';
import {
  checking,
  dialog,
  expect,
  expectSaveInputFocus,
  failedTitle,
  login,
  mate,
  mockOrigin,
  mockWeb,
  openPage,
  popupUrl,
  test,
  themeColor,
  title,
  webOrigin,
  worker,
} from './support/bubble-fixture';
import { mockSaveProviders } from './support/mock-api';

declare const chrome: typeof import('wxt/browser').browser;

test.use({ trace: 'off' });

const fixture = `${mockOrigin}/fixture/page/popup-save`;
const folder = { id: 2, name: '레시피', emoji: '🍳', isShared: true, ownerId: 'A' };
const input = (popup: Page) => popup.getByRole('textbox', { name: '제목' });
const save = (popup: Page) => popup.getByRole('button', { name: '저장', exact: true });
const folderButton = (popup: Page) => popup.getByRole('button', { name: /^폴더,/ });
const newFolderButton = (popup: Page) => popup.getByRole('button', { name: '새 폴더' });
const folderNameInput = (popup: Page) => popup.getByRole('textbox', { name: '폴더 이름' });
const line = (popup: Page) => popup.locator('.saved-liner[data-surface="popup"]');
const manage = (popup: Page) => popup.locator('.manage-panel[data-surface="popup"]');

function savedLink(id: number, folderId: number | null = folder.id) {
  return {
    id,
    url: fixture,
    createdAt: new Date(Date.UTC(2026, 0, id)).toISOString(),
    folderId,
    folderName: folderId === null ? null : folder.name,
    folderEmoji: folderId === null ? null : folder.emoji,
    actionCounts: { open: 0 },
  };
}

async function openPopup(context: BrowserContext, extensionId: string) {
  const service = await worker(context);
  const opened = context.waitForEvent('page');
  await service.evaluate(
    (url) => chrome.tabs.create({ url, active: false }),
    popupUrl(extensionId),
  );
  const popup = await opened;
  await expect(popup.locator('main')).toHaveCSS('width', '368px');
  await expect(popup.locator('.popup-panel')).toHaveCSS('width', '320px');
  return popup;
}

async function signIn(context: BrowserContext, extensionId: string) {
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.getByRole('button', { name: '지금 갱신' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  await auth.close();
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
    .toEqual({ width: 368, notice: '이 페이지에는 메이트를 띄울 수 없어요', heading: title });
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
  await expect(popup.locator('.popup-portrait')).toHaveCSS('background-image', /mini\/32\/atlas/);
  await expect(popup.getByRole('heading')).toHaveText(title);
  await expect(popup.locator('p')).toHaveCount(0);
  await expect(popup.locator('.popup-notice')).toHaveCount(0);
  const service = await worker(context);
  await mate(page).click();
  await expect(login(page)).toBeVisible();
  for (const [character, accent] of [
    ['linky-pink', 'pink'],
    ['linky-gray', 'gray'],
    ['linky-blue', 'blue'],
    ['juni', 'blue'],
    ['mini', 'blue'],
  ] as const) {
    await service.evaluate(
      ({ character, accent }) =>
        chrome.storage.sync.set({
          'settings.mate.character': character,
          'settings.appearance.accent': accent,
        }),
      { character, accent },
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

test('restores a hidden site from the signed-out popup without access to the tab URL', async ({
  page,
  context,
  extensionId,
}) => {
  const url = 'https://www.hidden-site.test/popup-save';
  await page.route(url, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Hidden site</title>' }),
  );
  await page.goto(url);
  await expect(mate(page)).toBeVisible();
  const service = await worker(context);
  await service.evaluate(() =>
    chrome.storage.sync.set({ 'settings.mate.hiddenSites': ['hidden-site.test', 'example.com'] }),
  );
  await expect(mate(page)).toHaveCount(0);
  await page.bringToFront();
  const popup = await openPopup(context, extensionId);
  const tab = await popup.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return { id: tab?.id, url: tab?.url };
  });
  expect(tab.id).toEqual(expect.any(Number));
  expect(tab.url).toBeUndefined();
  await expect(login(popup)).toBeVisible();
  const notice = popup.locator('.popup-panel > .popup-hidden-site:first-child');
  await expect(notice).toHaveText('이 사이트에서 메이트가 숨겨져 있어요');
  await notice.getByRole('button', { name: '다시 보이기' }).click();
  await expect(notice).toHaveCount(0);
  await expect(login(popup)).toBeVisible();
  await expect(mate(page)).toBeVisible();
  expect(
    await service.evaluate(() => chrome.storage.sync.get('settings.mate.hiddenSites')),
  ).toEqual({
    'settings.mate.hiddenSites': ['example.com'],
  });
});

test('keeps the hidden-site notice on write failure and restores only the current site', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(context, extensionId);
  const key = 'settings.mate.hiddenSites';
  const service = await worker(context);
  await service.evaluate(
    (key) => chrome.storage.sync.set({ [key]: ['localhost', 'example.com'] }),
    key,
  );
  await context.addInitScript(
    ({ origin, key }) => {
      if (location.origin !== origin || location.pathname !== '/popup.html') return;
      const set = chrome.storage.sync.set.bind(chrome.storage.sync);
      chrome.storage.sync.set = async (values) => {
        if (key in values) {
          const root = document.documentElement.dataset;
          root.writeAttempts = String(Number(root.writeAttempts ?? 0) + 1);
          if (!root.allowWrite) throw new Error('Storage is unavailable');
        }
        await set(values);
      };
    },
    { origin: `chrome-extension://${extensionId}`, key },
  );
  const sameSite = await context.newPage();
  await sameSite.goto(`${fixture}-other`);
  await page.goto(fixture);
  await page.bringToFront();
  const popup = await openPopup(context, extensionId);
  const notice = popup.locator('.popup-hidden-site');
  const restore = notice.getByRole('button', { name: '다시 보이기' });
  await expect(notice).toHaveText('이 사이트에서 메이트가 숨겨져 있어요');
  await expect(restore).toHaveCSS('width', '28px');
  await expect(mate(page)).toHaveCount(0);
  await expect(mate(sameSite)).toHaveCount(0);
  await restore.click();
  await expect(popup.locator('html')).toHaveAttribute('data-write-attempts', '1');
  await expect(notice).toBeVisible();
  await expect(popup.getByRole('alert')).toHaveCount(0);
  await expect(mate(page)).toHaveCount(0);
  await popup.evaluate(() => {
    document.documentElement.dataset.allowWrite = 'true';
  });
  await restore.evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await expect(popup.locator('html')).toHaveAttribute('data-write-attempts', '2');
  await expect(notice).toHaveCount(0);
  await expect(mate(page)).toBeVisible();
  await expect(mate(sameSite)).toBeVisible();
  expect(await service.evaluate((key) => chrome.storage.sync.get(key), key)).toEqual({
    [key]: ['example.com'],
  });
});

test('waits to summon a mate on a restored site until the toolbar popup opens again', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(context, extensionId);
  const service = await worker(context);
  await service.evaluate(() =>
    chrome.storage.sync.set({
      'settings.mate.display': 'summoned',
      'settings.mate.hiddenSites': ['localhost'],
    }),
  );
  await page.goto(fixture);
  await page.bringToFront();
  const popup = await openPopup(context, extensionId);
  const restore = popup.getByRole('button', { name: '다시 보이기' });
  await expect(restore).toBeVisible();
  await expect(mate(page)).toHaveCount(0);
  await restore.click();
  await expect(restore).toHaveCount(0);
  await expect
    .poll(() =>
      service.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        return chrome.tabs.sendMessage(tab!.id!, { type: 'mate/ping' });
      }),
    )
    .toEqual({ mounted: false, reason: 'summoned' });
  await popup.close();
  await page.bringToFront();
  await openPopup(context, extensionId);
  await expect(mate(page)).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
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

test('updates the already-open popup on login and logout', async ({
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
  await expect(input(popup)).toHaveValue('Link fixture');
  await expect(save(popup)).toBeEnabled();
  await expect(mate(page)).toHaveAttribute('aria-haspopup', 'dialog');
  await page.bringToFront();
  const reopened = await openPopup(context, extensionId);
  await expect(input(reopened)).toBeFocused();
  await web.goto(`${mockOrigin}/fixture/logout`);
  await forceRefresh();
  await expect(login(popup)).toBeVisible();
  await expect(login(reopened)).toBeVisible();
  await expect(mate(page)).toHaveAttribute('aria-haspopup', 'dialog');
  await page.bringToFront();
  await mate(page).click();
  await expect(login(page)).toBeVisible();
});

test('saves below the hidden notice, keeps input through failure and focuses one line on success', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [], folders: [folder] });
  await signIn(context, extensionId);
  const service = await worker(context);
  await service.evaluate(() =>
    chrome.storage.sync.set({ 'settings.mate.hiddenSites': ['localhost'] }),
  );
  await page.route(fixture, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<title>Tab title</title><meta property="og:title" content=" OG  popup title ">',
    }),
  );
  await page.goto(fixture);
  await page.bringToFront();
  const popup = await openPopup(context, extensionId);
  await expect(popup.locator('.popup-notice + div .save-form-header')).toContainText('localhost');
  await expect(popup.locator('.popup-notice')).toHaveText('이 사이트에서 메이트가 숨겨져 있어요');
  await expect(popup.getByRole('button', { name: '다시 보이기' })).toBeVisible();
  await expect(popup.locator('.save-form-header .popup-portrait')).toHaveCSS('width', '32px');
  await expect(input(popup)).toHaveValue('Tab title');
  await expectSaveInputFocus(input(popup));
  const button = save(popup);
  await expect(button).toHaveCSS('background-color', await themeColor(button, '--primary'));
  await expect(button).toHaveCSS('color', await themeColor(button, '--primary-foreground'));
  expect(
    await input(popup).evaluate(
      (element: HTMLInputElement) => element.selectionStart === element.selectionEnd,
    ),
  ).toBe(true);
  await input(popup).press('Enter');
  await popup.keyboard.press('Tab');
  await expectSaveInputFocus(popup.getByRole('button', { name: '폴더, 미분류' }));
  await input(popup).fill('Edited popup title');
  await popup.getByRole('button', { name: '폴더, 미분류' }).click();
  await popup.getByRole('option', { name: folder.name }).click();
  await popup.getByRole('button', { name: /^메모·액션/ }).click();
  const memo = popup.getByRole('textbox', { name: '메모' });
  await memo.click();
  await expectSaveInputFocus(memo);
  const action = popup.getByRole('textbox', { name: '액션' });
  await action.fill('Read again');
  await expectSaveInputFocus(action);
  await action.press('Enter');
  expect(mockApi.saveRequests.filter(({ body }) => body)).toHaveLength(0);

  const response = Promise.withResolvers<number>();
  mockApi.saveBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links' ? response.promise : Promise.resolve();
  try {
    await save(popup).click();
    const busy = popup.getByRole('button', { name: '저장하는 중' });
    await expect(busy).toHaveAttribute('aria-busy', 'true');
    await expect(busy.locator('svg')).toHaveCSS('animation-name', 'save-spin');
    await expect(busy).toBeFocused();
    await busy.press('Tab');
    await expect(popup.getByRole('button', { name: '링크 검색' })).toBeFocused();
    await popup.keyboard.press('Shift+Tab');
    await expect(input(popup)).toBeDisabled();
    await expect(action).toBeDisabled();
    await expect.poll(() => mockApi.saveRequests.filter(({ body }) => body).length).toBe(1);
  } finally {
    response.resolve(500);
    mockApi.saveBehavior.beforeResponse = undefined;
  }

  await expect(popup.getByRole('alert')).toHaveText('저장에 실패했어요. 잠시 후 다시 시도해주세요');
  await expect(input(popup)).toHaveValue('Edited popup title');
  await expect(action).toHaveValue('Read again');
  await expect(save(popup)).toBeFocused();
  await save(popup).click();
  await expect(line(popup)).toBeFocused();
  await expect(line(popup)).toHaveAttribute('tabindex', '-1');
  await expect(line(popup).locator('.saved-liner-content')).toHaveText('저장됨·🍳레시피');
  await expect(line(popup)).toMatchAriaSnapshot(`- text: 저장됨, 레시피`);
  await expect(popup.getByRole('status')).toHaveCount(0);
  await expect(popup.locator('.option-rail').getByRole('button')).toHaveCount(2);
  await expect(popup.locator('.popup-saved').getByRole('button')).toHaveCount(0);
  const restore = popup.getByRole('button', { name: '다시 보이기' });
  await expect(restore).toBeVisible();
  await restore.click();
  await expect(restore).toHaveCount(0);
  await expect(line(popup)).toBeVisible();
  await expect(mate(page)).toBeVisible();
  expect(mockApi.saveRequests.filter(({ body }) => body).map(({ body }) => body)).toEqual([
    expect.objectContaining({ url: fixture, title: 'Edited popup title', folderId: folder.id }),
    expect.objectContaining({ url: fixture, title: 'Edited popup title', folderId: folder.id }),
  ]);
});

test('fits the provider picker in the 320px popup in both themes', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.providerModels.set('A', mockSaveProviders);
  mockApi.defaultProviderIds.set('A', 2);
  await signIn(context, extensionId);
  await page.goto(fixture);
  await page.bringToFront();
  const popup = await openPopup(context, extensionId);
  await popup.setViewportSize({ width: 368, height: 480 });
  const trigger = popup.getByRole('button', { name: /^AI 제공자,/ });
  await expect(trigger).toHaveText('OpenAI기본');
  await trigger.click();
  const panel = popup.locator('.save-provider-list');
  const list = panel.getByRole('listbox');
  await expect(list).toBeFocused();
  await expect(panel.locator('p')).toHaveText([
    '제공사 별 모델은 서비스의 사용량 제한에 따라 순차적으로 선택되어 사용됩니다.',
  ]);
  const openai = list.getByRole('option', { name: /OpenAI/ });
  await expect(list.getByRole('option')).toHaveText(['Claude', 'OpenAI기본', 'Gemini']);
  await expect(openai).toHaveAttribute('aria-selected', 'true');
  const lightLogo = openai.locator('[data-provider-logo="openai"] > svg').first();
  const darkLogo = openai.locator('[data-provider-logo="openai"] > svg').last();
  for (const theme of ['light', 'dark'] as const) {
    await popup.emulateMedia({ colorScheme: theme });
    await expect(popup.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(theme === 'light' ? lightLogo : darkLogo).toBeVisible();
    await expect(theme === 'light' ? darkLogo : lightLogo).toBeHidden();
    await expect(
      list.getByRole('option', { name: 'Gemini' }).locator('radialGradient'),
    ).toHaveCount(1);
    await expect(panel.locator('.save-provider-notice')).toBeInViewport();
    const bounds = (await panel.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(48);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(368);
    expect(bounds.y + bounds.height).toBeLessThan((await trigger.boundingBox())!.y);
  }
  await openai.click();
  await expect(trigger).toHaveText('OpenAI기본');
  await expect(trigger).toBeFocused();
  await expect(trigger.locator('[data-provider-logo="openai"] > svg').last()).toBeVisible();
});

test('shares a newly created folder across the same bubble, a second tab and the toolbar popup', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const pageUrl = `${mockOrigin}/fixture/links/entries`;
  const link = { ...savedLink(1), url: pageUrl };
  mockApi.indexDatasets.set('A', {
    folders: [folder],
    links: [{ ...link, detail: { ...link, title: '저장한 링크', isOwner: true, actions: [] } }],
  });
  await signIn(context, extensionId);
  await page.goto(pageUrl);
  await page.bringToFront();
  await expect(mate(page)).toHaveAccessibleDescription(`저장됨, 공유 폴더 ${folder.name}`);
  const service = await worker(context);
  const otherUrl = new URL('/fixture/links/article', mockOrigin);
  otherUrl.hostname = '127.0.0.1';
  await page.locator('#article').hover();
  await service.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.tabs.sendMessage(tab!.id!, { type: 'save/entry', entry: 'cursor-link' });
  });
  const bubble = dialog(page);
  await folderButton(page).click();
  await newFolderButton(page).click();
  const name = '화면 간 반영';
  await folderNameInput(page).fill(name);
  await folderNameInput(page).press('Enter');
  await expect(folderButton(page)).toHaveAccessibleName(`폴더, ${name}`);

  await page.locator('#same').hover();
  await service.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.tabs.sendMessage(tab!.id!, { type: 'save/entry', entry: 'cursor-link' });
  });
  await bubble.getByRole('button', { name: /^저장된 링크 정보/ }).click();
  await folderButton(page).click();
  await expect(bubble.getByRole('option', { name })).toBeVisible();

  const other = await context.newPage();
  await other.goto(otherUrl.href);
  await other.bringToFront();
  await mate(other).click();
  await folderButton(other).click();
  await expect(dialog(other).getByRole('option', { name, exact: true })).toBeVisible();
  const popup = await openPopup(context, extensionId);
  await folderButton(popup).click();
  await expect(popup.getByRole('option', { name, exact: true })).toBeVisible();
});

test('creates a folder by keyboard in the popup, saves into it and moves the saved link to another new folder', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  await signIn(context, extensionId);
  await page.goto(fixture);
  await page.bringToFront();
  const popup = await openPopup(context, extensionId);
  const trigger = folderButton(popup);
  const add = newFolderButton(popup);
  const nameInput = folderNameInput(popup);
  const firstName = '팝업에서 저장할 폴더';
  await trigger.press('ArrowDown');
  await popup.keyboard.press('ArrowUp');
  await expect(add).toBeFocused();
  const ring = await themeColor(add, '--ring');
  await expect
    .poll(() => add.evaluate((element) => getComputedStyle(element).boxShadow))
    .toContain(`${ring} 0px 0px 0px 3px`);
  await popup.keyboard.press('Space');
  await expectSaveInputFocus(nameInput);
  await nameInput.fill('취소할 이름');
  await nameInput.press('Escape');
  await expect(add).toBeFocused();
  await expect(popup.getByRole('listbox')).toBeVisible();
  await expect(nameInput).toHaveCount(0);
  await add.press('Enter');
  await expect(nameInput).toHaveValue('');
  await nameInput.press('Tab');
  await expect(popup.getByRole('listbox')).toHaveCount(0);
  await expect(popup.getByRole('button', { name: /^메모·액션/ })).toBeFocused();
  await trigger.click();
  await add.click();
  await nameInput.fill(firstName);
  await nameInput.press('Enter');
  await expect(trigger).toHaveAccessibleName(`폴더, ${firstName}`);
  await expect(trigger).toBeFocused();
  await save(popup).click();
  await expect(line(popup)).toContainText(firstName);
  await expect.poll(() => mockApi.indexDatasets.get('A')?.links[0]?.folderName).toBe(firstName);
  await popup.close();

  const reopened = await openPopup(context, extensionId);
  await reopened.getByRole('button', { name: /^저장된 링크 정보/ }).click();
  await folderButton(reopened).click();
  await newFolderButton(reopened).click();
  const secondName = '팝업에서 옮길 폴더';
  await folderNameInput(reopened).fill(secondName);
  await folderNameInput(reopened).press('Enter');
  await expect(folderButton(reopened)).toContainText(secondName);
  expect(mockApi.indexDatasets.get('A')?.links[0]?.folderName).toBe(firstName);
  await save(reopened).click();
  await expect(manage(reopened).locator('.manage-heading')).toContainText(secondName);
  await expect(mate(page)).toHaveAccessibleDescription(`저장됨, ${secondName}`);
  expect(mockApi.indexDatasets.get('A')?.links[0]?.folderName).toBe(secondName);
});

test('applies the live action default to both save forms and submits a form override', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.providerModels.set('A', mockSaveProviders);
  await signIn(context, extensionId);
  const other = await context.newPage();
  const otherUrl = `${fixture}-action-default`;
  await other.goto(otherUrl);
  await mate(other).click();
  const bubbleSwitch = dialog(other).getByRole('switch', { name: '액션 자동 추가' });
  await expect(bubbleSwitch).not.toBeChecked();
  const service = await worker(context);
  await service.evaluate(() => chrome.storage.sync.set({ 'settings.save.generateTodo': true }));
  await expect(bubbleSwitch).toBeChecked();

  await page.goto(fixture);
  await page.bringToFront();
  const popup = await openPopup(context, extensionId);
  const popupSwitch = popup.getByRole('switch', { name: '액션 자동 추가' });
  await expect(popupSwitch).toBeChecked();
  await popupSwitch.click();
  await expect(popupSwitch).not.toBeChecked();
  await service.evaluate(() => chrome.storage.sync.set({ 'settings.save.generateTodo': false }));
  await expect(bubbleSwitch).not.toBeChecked();
  await service.evaluate(() => chrome.storage.sync.set({ 'settings.save.generateTodo': true }));
  await expect(bubbleSwitch).toBeChecked();
  await expect(popupSwitch).not.toBeChecked();

  await popup.getByRole('button', { name: 'AI 정리', exact: true }).click();
  await expect(line(popup)).toBeVisible();
  await dialog(other).getByRole('button', { name: 'AI 정리', exact: true }).click();
  await expect(dialog(other)).toHaveCount(0);
  expect(mockApi.saveRequests.filter(({ path }) => path === '/api/links/ai')).toEqual([
    expect.objectContaining({
      body: expect.objectContaining({ url: fixture, generateAction: false }),
    }),
    expect.objectContaining({
      body: expect.objectContaining({ url: otherUrl, generateAction: true }),
    }),
  ]);
});

test('opens the saved link picker and shared management screens in the popup', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const link = savedLink(2);
  const indexReady = Promise.withResolvers<void>();
  mockApi.indexBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links' ? indexReady.promise : Promise.resolve();
  mockApi.indexDatasets.set('A', {
    folders: [folder],
    links: [
      savedLink(1, null),
      {
        ...link,
        detail: {
          ...link,
          isOwner: true,
          title: '파스타 레시피',
          memo: '다음에 만들어 보기',
          actions: Array.from({ length: 20 }, (_, index) => ({
            id: index + 1,
            title: `액션 ${index + 1}`,
          })),
        },
      },
    ],
  });
  const service = await worker(context);
  let popup: Page;
  try {
    await signIn(context, extensionId);
    await service.evaluate(() =>
      chrome.storage.sync.set({ 'settings.mate.hiddenSites': ['localhost'] }),
    );
    await page.goto(fixture);
    await page.bringToFront();
    popup = await openPopup(context, extensionId);
    await expect(popup.getByRole('status')).toHaveText('저장 여부를 확인하고 있어요');
  } finally {
    indexReady.resolve();
  }
  const panel = manage(popup);
  const heading = panel.getByRole('heading');
  const back = panel.getByRole('button', { name: '뒤로', exact: true });
  const picker = panel.getByRole('button', { name: /^레시피/ });
  await expect(heading).toHaveText('유사한 링크가 2개 있어요.');
  await expect(picker).toBeFocused();
  await expect(picker.locator('.manage-shared')).toBeVisible();
  await expect(panel.getByRole('button', { name: /^미분류/ })).toBeVisible();
  const notice = popup.locator('.popup-hidden-site');
  await expect(notice).toHaveText('이 사이트에서 메이트가 숨겨져 있어요');
  await expect(mate(page)).toHaveCount(0);
  await notice.getByRole('button', { name: '다시 보이기' }).click();
  await expect(popup.locator('.popup-notice')).toHaveCount(0);
  await expect(mate(page)).toBeVisible();
  await expect(heading).toHaveText('유사한 링크가 2개 있어요.');
  await expect(input(popup)).toHaveCount(0);
  await expect(line(popup)).toHaveCount(0);
  await expect(back).toHaveCount(0);
  expect(mockApi.manageRequests.filter(({ path }) => path === '/api/links/2')).toHaveLength(0);

  for (const accent of ['gray', 'pink', 'blue'] as const) {
    await service.evaluate(
      (value) =>
        chrome.storage.sync.set({
          'settings.mate.character': `linky-${value}`,
          'settings.appearance.accent': value,
        }),
      accent,
    );
    await expect(popup.locator('html')).toHaveAttribute('data-accent', accent);
    await expect(popup.locator('.popup-portrait')).toHaveCSS(
      'background-image',
      new RegExp(`linky-${accent}/32/atlas`),
    );
    for (const colorScheme of ['dark', 'light'] as const) {
      await popup.emulateMedia({ colorScheme });
      await expect(popup.locator('html')).toHaveAttribute('data-theme', colorScheme);
      await expect(panel).toHaveCSS('color-scheme', colorScheme);
      await expect(panel).toHaveCSS('box-shadow', 'none');
    }
  }

  await popup.bringToFront();
  await picker.click();
  await expect(heading).toHaveText('파스타 레시피');
  await expect(panel.locator('.popup-portrait')).toHaveCount(0);
  const info = panel.getByRole('button', { name: /^저장된 링크 정보/ });
  const actions = panel.getByRole('button', { name: /^액션/ });
  const memo = panel.getByRole('button', { name: /^메모/ });
  const remove = panel.getByRole('button', { name: '링크 삭제' });
  await expect(info).toBeFocused();
  await expect(info).toContainText('🍳 레시피');
  await expect(actions).toContainText('미완료 20개');
  await expect(memo).toContainText('다음에 만들어 보기');
  await info.click();
  await expect(heading).toHaveText('저장된 링크 정보');
  await expect(panel).toContainText('🍳 레시피 · 파스타 레시피');
  await popup.keyboard.press('Escape');
  await expect(info).toBeFocused();
  await actions.click();
  await expect(heading).toHaveText('액션');
  const scroll = popup.locator('.popup-manage-scroll');
  await expect(scroll).toHaveCSS('height', '480px');
  const header = (await back.boundingBox())!.y;
  await scroll.evaluate((area) => area.scrollTo(0, area.scrollHeight));
  await expect(panel.getByText('액션 20', { exact: true })).toBeInViewport();
  expect((await back.boundingBox())!.y).toBe(header);
  await popup.keyboard.press('Escape');
  await expect(actions).toBeFocused();
  await memo.click();
  await expect(heading).toHaveText('메모');
  await popup.keyboard.press('Escape');
  await expect(memo).toBeFocused();
  await remove.click();
  await expect(heading).toHaveText('링크를 삭제할까요?');
  await expect(panel).toContainText('삭제하면 이 링크 상세를 다시 되돌릴 수 없습니다.');
  await expect(panel.getByRole('button', { name: 'ArcaLinki에서 열기' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: '취소' })).toBeFocused();
  await popup.keyboard.press('Escape');
  await expect(remove).toBeFocused();
  await popup.keyboard.press('Escape');
  await expect(picker).toBeFocused();
  const rootHandledEscape = await picker.evaluate((row) => {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    row.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(rootHandledEscape).toBe(false);
  await expect(heading).toHaveText('유사한 링크가 2개 있어요.');
});

test('opens the selected popup link in a new tab beside the original tab', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [savedLink(1)], folders: [folder] });
  await signIn(context, extensionId);
  await mockWeb(context);
  await context.newPage();
  await page.goto(fixture);
  await page.bringToFront();
  const service = await worker(context);
  const source = await service.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) throw new Error('Missing source tab');
    return { id: tab.id, index: tab.index, windowId: tab.windowId };
  });
  const popup = await openPopup(context, extensionId);
  const panel = manage(popup);
  await expect(panel.getByRole('heading')).toHaveText('Link 1');
  await expect(panel.locator('.manage-header .popup-portrait')).toBeVisible();
  await expect(panel.getByRole('button', { name: '뒤로' })).toHaveCount(0);

  const opened = context.waitForEvent('page');
  await panel.getByRole('button', { name: 'ArcaLinki에서 열기' }).click();
  await expect(await opened).toHaveURL(`${webOrigin}/links/1`);
  const target = await service.evaluate(async (windowId) => {
    const [tab] = await chrome.tabs.query({ active: true, windowId });
    return { index: tab?.index, openerTabId: tab?.openerTabId };
  }, source.windowId);
  expect(target).toEqual({ index: source.index + 1, openerTabId: source.id });
});

test('retains management drafts within a popup and discards them on reopen', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const link = savedLink(1);
  const originalMemo = '저장된 메모';
  mockApi.indexDatasets.set('A', {
    links: [{ ...link, detail: { ...link, isOwner: true, memo: originalMemo, actions: [] } }],
    folders: [folder],
  });
  await signIn(context, extensionId);
  await page.goto(fixture);
  await page.bringToFront();
  const popup = await openPopup(context, extensionId);
  const memo = manage(popup).getByRole('button', { name: /^메모/ });
  await memo.click();
  const field = popup.getByRole('textbox', { name: '메모' });
  await expect(field).toHaveValue(originalMemo);
  await field.fill('저장하지 않은 메모');
  await field.press('Escape');
  await expect(memo).toContainText('저장 전');
  await memo.click();
  await expect(field).toHaveValue('저장하지 않은 메모');
  await popup.close();

  await page.bringToFront();
  const reopened = await openPopup(context, extensionId);
  const reopenedMemo = manage(reopened).getByRole('button', { name: /^메모/ });
  await expect(reopenedMemo).toContainText(originalMemo);
  await expect(reopenedMemo).not.toContainText('저장 전');
  await reopenedMemo.click();
  await expect(reopened.getByRole('textbox', { name: '메모' })).toHaveValue(originalMemo);
  expect(mockApi.manageRequests.filter(({ method }) => method === 'PATCH')).toHaveLength(0);
});

test('closes the native toolbar popup after deleting a saved link', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [savedLink(1)], folders: [folder] });
  await signIn(context, extensionId);
  const inspector = await context.newPage();
  await inspector.goto(`chrome-extension://${extensionId}/options.html`);
  await page.goto(fixture);
  await expect(page.locator('.saved-liner[data-surface="mate"], .saved-preview')).toBeVisible();
  await page.bringToFront();
  const service = await worker(context);
  await service.evaluate(() => chrome.action.openPopup());
  const heading = () =>
    inspector.evaluate(() => {
      const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
      return popup?.document.querySelector('h2')?.textContent;
    });
  await expect.poll(heading).toBe('Link 1');
  await inspector.evaluate(() => {
    const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
    popup?.document.querySelector<HTMLButtonElement>('[data-manage-opener="delete"]')?.click();
  });
  await expect.poll(heading).toBe('링크를 삭제할까요?');
  const deletion = Promise.withResolvers<void>();
  mockApi.manageBehavior.beforeResponse = (_, method) =>
    method === 'DELETE' ? deletion.promise : Promise.resolve();
  try {
    await inspector.evaluate(() => {
      const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
      const buttons = popup?.document.querySelectorAll<HTMLButtonElement>('.manage-footer button');
      if (buttons) [...buttons].find((button) => button.textContent === '삭제')?.click();
    });
    await expect
      .poll(() => mockApi.manageRequests.filter(({ method }) => method === 'DELETE'))
      .toHaveLength(1);
    await expect.poll(heading).toBe('링크를 삭제할까요?');
  } finally {
    deletion.resolve();
  }
  await expect
    .poll(() => inspector.evaluate(() => chrome.extension.getViews({ type: 'popup' }).length))
    .toBe(0);
});

test('shows only the cannot-save panel on restricted tabs', async ({ context, extensionId }) => {
  await signIn(context, extensionId);
  const store = 'https://chromewebstore.google.com/';
  const pdf = `${mockOrigin}/fixture/popup.pdf`;
  await context.route(store, (route) => route.abort('blockedbyclient'));
  await context.route(pdf, (route) =>
    route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF\n' }),
  );

  for (const url of [pdf, store, 'chrome://version/', 'chrome://newtab/']) {
    await test.step(url, async () => {
      const page = await context.newPage();
      const navigation = page.goto(url, { waitUntil: 'domcontentloaded' });
      if (url === store) await expect(navigation).rejects.toThrow('net::ERR_BLOCKED_BY_CLIENT');
      else await navigation;
      await page.bringToFront();
      const popup = await openPopup(context, extensionId);
      await expect(popup.getByRole('heading')).toHaveText('이 페이지는 저장할 수 없어요');
      await expect(popup.locator('.popup-portrait')).toBeVisible();
      await expect(popup.locator('.cannot-save-panel').getByRole('button')).toHaveCount(0);
      await expect(popup.locator('.option-rail').getByRole('button')).toHaveCount(2);
      await expect(popup.locator('.popup-notice')).toHaveCount(0);
      await expect(popup.locator('main')).toBeFocused();
      await popup.close();
      await page.close();
    });
  }
});

test('restores a hidden site from the cannot-save popup', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(context, extensionId);
  const key = 'settings.mate.hiddenSites';
  const service = await worker(context);
  await service.evaluate(
    (key) => chrome.storage.sync.set({ [key]: ['localhost', 'example.com'] }),
    key,
  );
  const pdf = `${mockOrigin}/fixture/popup.pdf`;
  await context.route(pdf, (route) =>
    route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF\n' }),
  );
  await page.goto(pdf, { waitUntil: 'domcontentloaded' });
  await page.bringToFront();
  const popup = await openPopup(context, extensionId);
  const heading = popup.getByRole('heading', { name: '이 페이지는 저장할 수 없어요' });
  await expect(heading).toBeVisible();
  const notice = popup.locator('.popup-panel > .popup-hidden-site:first-child');
  await expect(notice).toHaveText('이 사이트에서 메이트가 숨겨져 있어요');
  await notice.getByRole('button', { name: '다시 보이기' }).click();
  await expect(notice).toHaveCount(0);
  await expect(heading).toBeVisible();
  expect(await service.evaluate((key) => chrome.storage.sync.get(key), key)).toEqual({
    [key]: ['example.com'],
  });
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
    await expect(popup.getByRole('button', { name: 'ArcaLinki 열기' })).toHaveClass(/bg-secondary/);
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
