import type { BrowserContext, CDPSession, Page } from '@playwright/test';
import type { SaveEntryMessage } from '../../src/features/save/messages';
import {
  dialog,
  expect,
  expectSaveInputFocus,
  login,
  mate,
  mockOrigin,
  mockWeb,
  stage,
  test,
  themeColor,
  webOrigin,
  worker,
} from './support/bubble-fixture';
import { mockSaveProviders } from './support/mock-api';

declare const chrome: typeof import('wxt/browser').browser;

const fixture = `${mockOrigin}/fixture/links/entries`;
const article = new URL('/fixture/links/article', mockOrigin);
article.hostname = '127.0.0.1';
const articleTitle = 'Winter camping checklist';
const title = (page: Page) => dialog(page).getByRole('textbox', { name: '제목' });
const outside = (page: Page) => page.getByRole('textbox', { name: 'Text' });
const save = (page: Page) => dialog(page).getByRole('button', { name: '저장', exact: true });
const confirmation = (page: Page) => page.getByRole('alertdialog');
const confirmSave = (page: Page) => confirmation(page).getByRole('button', { name: '저장' });
const head = (page: Page) => stage(page).locator('[data-mate-head]');
const liner = (page: Page) => page.locator('.saved-liner[data-surface="mate"], .saved-preview');
const linkLiner = (page: Page) => liner(page).and(page.locator('[data-link]'));
const pageLiner = (page: Page) => liner(page).and(page.locator(':not([data-link])'));
const status = (page: Page) => page.locator('.saved-liner-description[role="status"]');

test.use({ trace: 'off' });

async function signIn(context: BrowserContext, extensionId: string) {
  const auth = await context.newPage();
  const authUrl = `chrome-extension://${extensionId}/dev-auth.html`;
  await auth.goto(authUrl);
  await expect(auth.getByRole('status')).toHaveText('로그인 안 됨');
  await auth.goto(`${mockOrigin}/fixture/login`);
  await auth.goto(authUrl);
  await auth.evaluate(() => chrome.runtime.sendMessage({ type: 'dev/auth-refresh' }));
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  return auth;
}

async function openFixture(page: Page) {
  await page.goto(fixture);
  await page.bringToFront();
  await expect(mate(page)).toBeVisible();
}

async function sendEntry(page: Page, message: SaveEntryMessage) {
  await (
    await worker(page.context())
  ).evaluate(async (message) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) throw new Error('Missing active tab');
    await chrome.tabs.sendMessage(tab.id, message, { frameId: 0 });
  }, message);
}

async function openCursorLink(page: Page, selector = '#article') {
  await page.locator(selector).hover();
  await sendEntry(page, { type: 'save/entry', entry: 'cursor-link' });
}

function pageShortcut(page: Page) {
  return sendEntry(page, { type: 'save/entry', entry: 'page' });
}

function storedLink(url: string, id: number) {
  return {
    id,
    url,
    createdAt: '2026-01-01T00:00:00Z',
    folderId: null,
    folderName: null,
    folderEmoji: null,
    todoCounts: { open: 0 },
  };
}

test('opens the page form by shortcut, restores page focus and keeps mate focus for mate entry', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(context, extensionId);
  await openFixture(page);
  await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
  await outside(page).focus();
  await pageShortcut(page);
  await expect(dialog(page)).toHaveAccessibleName('localhost');
  await expect(dialog(page)).toHaveCSS('box-shadow', 'none');
  await expect(dialog(page)).toHaveAttribute('data-keyboard', 'true');
  await expect(title(page)).toHaveValue('Entry fixture');
  await expect(title(page)).toBeFocused();
  await pageShortcut(page);
  await expect(dialog(page)).toHaveCount(0);
  await expect(outside(page)).toBeFocused();
  await mate(page).focus();
  await expect(mate(page)).toBeFocused();
  await pageShortcut(page);
  await expect(title(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(mate(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(title(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(mate(page)).toBeFocused();
});

test('opens management for the saved page and keeps other link entries working', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [storedLink(fixture, 1)], folders: [] });
  await signIn(context, extensionId);
  await openFixture(page);
  await expect(liner(page)).toHaveAttribute('data-shown', 'true');
  await pageShortcut(page);
  await expect(stage(page)).toHaveAttribute('data-state', 'active');
  await expect(dialog(page).getByRole('button', { name: '저장된 링크 정보' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(liner(page)).toHaveAttribute('data-shown', 'true');
  await expect(stage(page)).toHaveAttribute('data-state', 'archived_no_folder');
  await openCursorLink(page, '#same');
  await expect(stage(page)).toHaveAttribute('data-state', 'active');
  await expect(dialog(page).getByRole('button', { name: '저장된 링크 정보' })).toBeVisible();
  await page.keyboard.press('Escape');
  await openCursorLink(page);
  await expect(title(page)).toHaveValue(articleTitle);
  await openCursorLink(page, '#fragment');
  await expect(dialog(page).getByRole('button', { name: '저장된 링크 정보' })).toBeVisible();
});

test('uses the hovered text, image URL and the matched context menu text with entry focus', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(context, extensionId);
  await openFixture(page);
  await outside(page).focus();
  await openCursorLink(page);
  await expect(dialog(page)).toHaveAccessibleName('링크, 127.0.0.1');
  const icon = dialog(page).locator('.save-form-link-header svg');
  await expect(icon).toHaveAttribute('aria-hidden', 'true');
  await expect(icon).toHaveCSS('width', '12px');
  await expect(title(page)).toHaveValue(articleTitle);
  await expectSaveInputFocus(title(page));
  await expect(dialog(page)).toHaveAttribute('data-keyboard', 'true');
  await page.keyboard.press('Escape');
  await expect(outside(page)).toBeFocused();
  await openCursorLink(page, '#image img');
  await expect(title(page)).toHaveValue(`${mockOrigin}/fixture/links/image-target`);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);

  await page.locator('#article span').click({ button: 'right' });
  await expect(page.locator('body')).toHaveAttribute('data-contextmenu', 'false');
  await outside(page).focus();
  await sendEntry(page, { type: 'save/entry', entry: 'menu-link', url: article.href });
  await expect(title(page)).toHaveValue(articleTitle);
  await expect(dialog(page)).toHaveAttribute('data-keyboard', 'false');
  await expectSaveInputFocus(title(page));
  await page.locator('#section').click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(outside(page)).toBeFocused();
  await page.keyboard.press('k');
  await expect(page.locator('body')).toHaveAttribute('data-keydown', 'k:false');
});

test('ignores invalid or departed links and falls back to the URL for a frame menu', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(context, extensionId);
  await openFixture(page);
  await openCursorLink(page, '#section');
  await expect(dialog(page)).toHaveCount(0);
  await openCursorLink(page);
  await expect(title(page)).toHaveValue(articleTitle);
  await page.keyboard.press('Escape');
  await page.locator('#section').hover();
  await sendEntry(page, { type: 'save/entry', entry: 'cursor-link' });
  await expect(dialog(page)).toHaveCount(0);
  for (const invalid of ['#empty', '#hash', '#javascript', '#mailto', '#tel']) {
    await openCursorLink(page, invalid);
    await expect(dialog(page)).toHaveCount(0);
  }
  const frame = page.frameLocator('iframe').getByRole('link');
  await frame.hover();
  await sendEntry(page, { type: 'save/entry', entry: 'cursor-link' });
  await expect(dialog(page)).toHaveCount(0);
  await frame.click({ button: 'right' });
  const url = `${mockOrigin}/fixture/links/frame-target`;
  await sendEntry(page, { type: 'save/entry', entry: 'menu-link', url });
  await expect(title(page)).toHaveValue(url);
});

test('preserves both drafts, switches the same card and clears the drafts on navigation', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(context, extensionId);
  await openFixture(page);
  await expect(mate(page)).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
  await pageShortcut(page);
  await expect(title(page)).toHaveValue('Entry fixture');
  await title(page).fill('Page draft');
  const card = await dialog(page).elementHandle();
  await openCursorLink(page);
  await expect(title(page)).toHaveValue(articleTitle);
  expect(await card?.evaluate((element) => element.isConnected)).toBe(true);
  await title(page).fill('Link draft');
  await page.keyboard.press('Escape');
  await mate(page).click();
  await expect(title(page)).toHaveValue('Page draft');
  await openCursorLink(page);
  await expect(title(page)).toHaveValue('Link draft');
  await save(page).focus();
  await openCursorLink(page);
  await expect(title(page)).toHaveValue('Link draft');
  await expect(title(page)).toBeFocused();
  await openCursorLink(page, '#same');
  await expect(title(page)).toHaveValue('Page draft');
  await expect(dialog(page)).toHaveAccessibleName('localhost');
  await openCursorLink(page, '#other');
  await expect(title(page)).toHaveValue('긴 글자 '.repeat(60));
  await openCursorLink(page);
  await expect(title(page)).toHaveValue(articleTitle);
  await openCursorLink(page, '#fragment');
  await expect(title(page)).toHaveValue('Page draft');
  await openCursorLink(page);
  await title(page).fill('Old link draft');
  await page.evaluate(() => history.pushState({}, '', '?next=1'));
  await expect(dialog(page)).toHaveCount(0);
  await openCursorLink(page);
  await expect(title(page)).toHaveValue(articleTitle);
  await page.keyboard.press('Escape');
  await pageShortcut(page);
  await expect(title(page)).toHaveValue('Entry fixture');
});

test('drops a signed-out link entry on login and shows the login panel for the page shortcut', async ({
  page,
  context,
  extensionId,
}) => {
  await openFixture(page);
  await pageShortcut(page);
  await expect(login(page)).toBeVisible();
  await pageShortcut(page);
  await expect(dialog(page)).toHaveCount(0);
  await openCursorLink(page);
  await expect(login(page)).toBeVisible();
  await signIn(context, extensionId);
  await page.bringToFront();
  await expect(dialog(page)).toHaveCount(0);
  await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
  await openCursorLink(page);
  await expect(title(page)).toHaveValue(articleTitle);
});

test.describe('auth check failure', () => {
  test.use({ initialRefresh: { delay: 1_500, behavior: 'server' } });

  test('opens the checking or failed login panel for both shortcuts', async ({ page }) => {
    await openFixture(page);
    await openCursorLink(page);
    await expect(dialog(page)).toHaveAccessibleName('ALink 메이트');
    await expect(dialog(page)).toHaveAccessibleName('로그인 상태를 확인하지 못했어요');
    await pageShortcut(page);
    await expect(dialog(page)).toHaveCount(0);
    await pageShortcut(page);
    await expect(dialog(page)).toHaveAccessibleName('로그인 상태를 확인하지 못했어요');
    await pageShortcut(page);
    await expect(dialog(page)).toHaveCount(0);
    await openCursorLink(page);
    await expect(dialog(page)).toHaveAccessibleName('로그인 상태를 확인하지 못했어요');
  });
});

test('submits an unknown link during indexing without a status row or an earlier URL request', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const index = Promise.withResolvers<void>();
  mockApi.indexBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links' ? index.promise : Promise.resolve();
  const requestsWithTarget: string[] = [];
  context.on('request', (request) => {
    if (!new URL(request.url()).pathname.startsWith('/api/')) return;
    const values = [request.url(), request.postData() ?? ''];
    if (
      [fixture, article.href, articleTitle].some((value) =>
        values.some((part) => part.includes(value) || part.includes(encodeURIComponent(value))),
      )
    )
      requestsWithTarget.push(request.method());
  });
  try {
    await signIn(context, extensionId);
    await openFixture(page);
    await expect(head(page)).toBeHidden();
    await openCursorLink(page);
    await expect(title(page)).toHaveValue(articleTitle);
    await expect(dialog(page).locator('.save-index-status')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.locator('#article').click({ button: 'right' });
    await sendEntry(page, { type: 'save/entry', entry: 'menu-link', url: article.href });
    await expect(save(page)).toBeEnabled();
    expect(requestsWithTarget).toEqual([]);
    await save(page).click();
    await expect(dialog(page)).toHaveCount(0);
    const writes = mockApi.saveRequests.filter(({ body }) => body);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.body).toMatchObject({ url: article.href, title: articleTitle });
    expect(requestsWithTarget).toEqual(['POST']);
  } finally {
    index.resolve();
  }
});

test('confirms an indexed link without sending its URL until the form saves it again', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [storedLink(fixture, 1), storedLink(article.href, 2)],
    folders: [{ id: 1, name: '캠핑', emoji: null, isShared: false }],
  });
  const targetRequests: string[] = [];
  context.on('request', (request) => {
    if (!new URL(request.url()).pathname.startsWith('/api/')) return;
    const payload = `${request.url()} ${request.postData() ?? ''}`;
    if (
      [fixture, article.href, articleTitle].some(
        (value) => payload.includes(value) || payload.includes(encodeURIComponent(value)),
      )
    ) {
      targetRequests.push(request.method());
    }
  });
  const response = Promise.withResolvers<void>();
  mockApi.saveBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links' ? response.promise : Promise.resolve();
  try {
    await signIn(context, extensionId);
    await openFixture(page);
    await expect(liner(page)).toHaveAttribute('data-shown', 'true');
    const description = await mate(page).getAttribute('aria-describedby');
    await outside(page).focus();
    await page.locator('#article').hover();
    await page.locator('#article').click({ button: 'right' });
    await outside(page).focus();
    await sendEntry(page, { type: 'save/entry', entry: 'menu-link', url: article.href });
    await expect(confirmation(page)).toHaveAccessibleDescription(
      '이미 미분류에 저장된 링크가 있어요. 그래도 저장할까요?',
    );
    const card = await confirmation(page).elementHandle();
    await confirmSave(page).click();
    await expect(title(page)).toHaveValue(articleTitle);
    await expect(title(page)).toBeFocused();
    await expect(dialog(page)).toHaveAttribute('data-keyboard', 'false');
    expect(await card?.evaluate((element) => element.isConnected)).toBe(true);
    await title(page).fill('Edited link title');
    await dialog(page)
      .getByRole('button', { name: /^폴더,/ })
      .click();
    await dialog(page).getByRole('option', { name: '캠핑' }).click();
    expect(targetRequests).toEqual([]);
    await save(page).click();
    await expect(stage(page)).toHaveAttribute('data-state', 'saving');
    await expect(head(page)).toHaveCSS('background-image', /saving-chain/);
    const savedAt = performance.now();
    response.resolve();
    await expect(stage(page)).toHaveAttribute('data-state', 'archive_success');
    await expect(status(page)).toHaveText('링크 Edited link title 저장됨, 캠핑');
    await expect(dialog(page)).toHaveCount(0);
    await expect(outside(page)).toBeFocused();
    await expect(page.locator('.archived-pill')).toHaveCount(0);
    await expect(linkLiner(page)).toBeVisible();
    await expect(linkLiner(page)).toHaveText('Edited lin...📁캠핑');
    await expect(linkLiner(page)).toHaveAccessibleName('링크 Edited link title 저장됨, 캠핑');
    await expect(liner(page)).toHaveCount(1);
    await expect(mate(page)).toHaveAttribute('aria-describedby', description!);
    await expect(mate(page)).toHaveAccessibleDescription('저장됨, 미분류');
    await expect(stage(page)).toHaveAttribute('data-state', 'archived_no_folder');
    await expect(head(page)).toHaveCSS('background-image', /check\.png/);
    await expect(status(page)).toHaveText('');
    await expect(linkLiner(page)).toHaveCount(0, { timeout: 6500 });
    expect(performance.now() - savedAt).toBeGreaterThanOrEqual(5000);
    await expect(liner(page)).toBeVisible();
    await expect(liner(page)).toHaveText('Link 1🗂️미분류');
    expect(targetRequests).toEqual(['POST']);
    expect(
      mockApi.indexDatasets.get('A')?.links.filter(({ url }) => url === article.href),
    ).toHaveLength(2);
    await openCursorLink(page);
    await confirmSave(page).click();
    await expect(title(page)).toHaveValue(articleTitle);
    await expect(status(page)).toHaveText('');
  } finally {
    response.resolve();
  }
});

test.describe('saved link confirmation', () => {
  const folderName = '캠핑';
  const longFolderName = '캠핑 장비를 정리한 긴 폴더 이름 '.repeat(5).trim();

  test.beforeEach(async ({ page, context, extensionId, mockApi }) => {
    mockApi.indexDatasets.set('A', {
      links: [
        storedLink(article.href, 1),
        { ...storedLink(article.href, 2), folderId: 2, folderName: '레시피' },
        { ...storedLink(article.href, 3), folderId: 1, folderName },
        {
          ...storedLink(`${mockOrigin}/fixture/links/other`, 4),
          folderId: 3,
          folderName: longFolderName,
        },
      ],
      folders: [
        { id: 1, name: folderName, emoji: '⛺', isShared: true },
        { id: 2, name: '레시피', emoji: null, isShared: false },
        { id: 3, name: longFolderName, emoji: null, isShared: false },
      ],
    });
    await signIn(context, extensionId);
    await openFixture(page);
    await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
  });

  test('puts focus on the card, tabs from Save to the option rail and opens the same card by keyboard', async ({
    page,
  }) => {
    for (const key of ['Enter', 'Space']) {
      await openCursorLink(page);
      const card = confirmation(page);
      await expect(card).toHaveAccessibleName(`링크, 127.0.0.1 ${articleTitle}`);
      await expect(card).toHaveAccessibleDescription(
        '이미 캠핑 외 2개에 저장된 링크가 있어요. 그래도 저장할까요?',
      );
      await expect(card.locator('strong')).toHaveText(folderName);
      await expect(card.locator('.mate-bubble-scroll').getByRole('button')).toHaveCount(1);
      await expect(card).toBeFocused();
      await expect(card).toHaveCSS('outline-style', 'none');
      await expect(card).toHaveCSS('box-shadow', 'none');
      const element = await card.elementHandle();
      await page.keyboard.press(key);
      await expect(title(page)).toHaveValue(articleTitle);
      await expect(title(page)).toBeFocused();
      await expect(dialog(page)).toHaveAttribute('data-keyboard', 'true');
      expect(await element?.evaluate((card) => card.isConnected)).toBe(true);
      await openCursorLink(page);
      await expect(title(page)).toBeFocused();
      await page.keyboard.press('Escape');
    }

    await openCursorLink(page);
    const button = confirmSave(page);
    const ring = await themeColor(button, '--ring');
    const search = confirmation(page).getByRole('button', { name: '링크 검색' });
    for (const [key, target] of [
      ['Tab', button],
      ['Tab', search],
      ['Shift+Tab', button],
    ] as const) {
      await page.keyboard.press(key);
      await expect(target).toBeFocused();
      if (target !== button) continue;
      await expect
        .poll(() => button.evaluate((element) => getComputedStyle(element).boxShadow))
        .toContain(`${ring} 0px 0px 0px 3px`);
    }
    await page.keyboard.press('Space');
    await expect(title(page)).toBeFocused();
  });

  test('restarts the five-second timer for the same link and returns focus on expiry', async ({
    page,
  }) => {
    await outside(page).focus();
    await openCursorLink(page);
    await expect(confirmation(page)).toBeFocused();
    await page.waitForTimeout(2500);
    await openCursorLink(page);
    const started = performance.now();
    await expect(confirmation(page)).toBeFocused();
    await expect(confirmation(page)).toHaveCount(0, { timeout: 6500 });
    expect(performance.now() - started).toBeGreaterThanOrEqual(4500);
    await expect(outside(page)).toBeFocused();
  });

  test('waits for both hover and control focus to leave before starting a full timer', async ({
    page,
  }) => {
    await openCursorLink(page);
    await confirmation(page).hover();
    await page.waitForTimeout(5200);
    await expect(confirmation(page)).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(confirmSave(page)).toBeFocused();
    await page.locator('#article').hover();
    await page.waitForTimeout(5200);
    await expect(confirmation(page)).toBeVisible();
    await confirmation(page).focus();
    const started = performance.now();
    await expect(confirmation(page)).toHaveCount(0, { timeout: 6500 });
    expect(performance.now() - started).toBeGreaterThanOrEqual(4500);
  });

  test('waits in a hidden tab and starts a full timer after returning', async ({
    page,
    context,
    extensionId,
  }) => {
    const cdp = await context.newCDPSession(page);
    let extensionWorld: number | undefined;
    cdp.on('Runtime.executionContextCreated', ({ context }) => {
      if (context.origin === `chrome-extension://${extensionId}`) extensionWorld = context.id;
    });
    await cdp.send('Runtime.enable');
    expect(extensionWorld).toBeDefined();
    async function setHidden(hidden: boolean) {
      await cdp.send('Runtime.evaluate', {
        contextId: extensionWorld,
        expression: `Object.defineProperty(document, 'hidden', { value: ${hidden}, configurable: true }); document.dispatchEvent(new Event('visibilitychange'));`,
      });
    }
    const other = await context.newPage();
    await page.bringToFront();
    await openCursorLink(page);
    await expect(confirmation(page)).toBeVisible();
    await other.bringToFront();
    await setHidden(true);
    await page.waitForTimeout(5200);
    await expect(confirmation(page)).toBeVisible();
    await page.bringToFront();
    await setHidden(false);
    const started = performance.now();
    await expect(confirmation(page)).toHaveCount(0, { timeout: 6500 });
    expect(performance.now() - started).toBeGreaterThanOrEqual(4500);
  });

  test('closes on Escape, outside press, mate press, the page shortcut and page navigation', async ({
    page,
  }) => {
    for (const dismiss of [
      () => page.keyboard.press('Escape'),
      () => page.locator('#section').click(),
      () => mate(page).click(),
      () => pageShortcut(page),
      () => page.evaluate(() => history.pushState({}, '', '?next=1')),
    ]) {
      await openCursorLink(page);
      await expect(confirmation(page)).toBeVisible();
      await dismiss();
      await expect(page.locator('.mate-bubble')).toHaveCount(0);
    }
  });

  test('updates the existing card for a different saved link and for an unsaved link', async ({
    page,
  }) => {
    await openCursorLink(page);
    await confirmSave(page).click();
    await title(page).fill('Saved link draft');
    await page.keyboard.press('Escape');
    await openCursorLink(page);
    await expect(confirmation(page)).toHaveAccessibleName('링크, 127.0.0.1 Saved link draft');
    const card = await confirmation(page).elementHandle();
    await confirmSave(page).click();
    await expect(title(page)).toHaveValue('Saved link draft');
    await openCursorLink(page, '#other');
    await expect(confirmation(page)).toHaveAccessibleDescription(
      `이미 ${longFolderName}에 저장된 링크가 있어요. 그래도 저장할까요?`,
    );
    await expect(confirmation(page)).toBeFocused();
    await openCursorLink(page);
    await confirmSave(page).click();
    await expect(title(page)).toHaveValue(articleTitle);
    await openCursorLink(page, '#other');
    await expect(confirmation(page)).toBeFocused();
    await openCursorLink(page, '#image img');
    await expect(title(page)).toHaveValue(`${mockOrigin}/fixture/links/image-target`);
    await expect(title(page)).toBeFocused();
    expect(await card?.evaluate((element) => element.isConnected)).toBe(true);
  });

  test('wraps folder text and fits both sizes, all edges and each theme and accent', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 1000, height: 640 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openCursorLink(page, '#other');
    const card = confirmation(page);
    await card.hover();
    const background = await worker(context);
    for (const size of [32, 64]) {
      await background.evaluate(
        (size) => chrome.storage.sync.set({ 'settings.mate.size': size }),
        size,
      );
      await expect(mate(page)).toHaveCSS('width', `${size}px`);
      for (const edge of ['left', 'right', 'top', 'bottom']) {
        await background.evaluate(
          (edge) =>
            chrome.storage.local.set({ 'mate.position': { edge, anchor: 'start', px: 240, v: 1 } }),
          edge,
        );
        await expect(card).toHaveAttribute('data-side', edge);
        const { x, y, width, height } = (await card.boundingBox())!;
        const body = (await mate(page).boundingBox())!;
        expect(x).toBeGreaterThanOrEqual(8);
        expect(y).toBeGreaterThanOrEqual(8);
        expect(x + width).toBeLessThanOrEqual(992);
        expect(y + height).toBeLessThanOrEqual(632);
        expect(
          x >= body.x + body.width ||
            x + width <= body.x ||
            y >= body.y + body.height ||
            y + height <= body.y,
        ).toBe(true);
      }
    }

    const description = card.locator('.link-confirm-description');
    expect((await description.boundingBox())!.height).toBeGreaterThan(40);
    const linkTitle = card.locator('.link-confirm-title');
    await expect(linkTitle).toHaveCSS('text-overflow', 'ellipsis');
    expect(await linkTitle.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
      true,
    );
    await expect(card).toHaveCSS('animation-name', 'none');
    for (const accent of ['gray', 'pink', 'blue']) {
      await background.evaluate(
        (accent) => chrome.storage.sync.set({ 'settings.mate.character': `linky-${accent}` }),
        accent,
      );
      for (const theme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: theme });
        const root = page.locator(`[data-accent="${accent}"][data-theme="${theme}"]`);
        await expect(root.getByRole('alertdialog')).toBeVisible();
        await expect(card.locator('.save-form-link-header svg')).toHaveCSS('width', '12px');
        await expect(card).toHaveCSS('border-top-width', '1px');
        await expect(card).toHaveCSS('box-shadow', 'none');
        await expect(confirmSave(page)).toHaveCSS('box-shadow', 'none');
        const button = confirmSave(page);
        await expect(button).toHaveCSS('background-color', await themeColor(button, '--primary'));
        await expect(button).toHaveCSS('color', await themeColor(button, '--primary-foreground'));
      }
    }
    await page.keyboard.press('Escape');
    await expect(page.locator('.mate-bubble')).toHaveCount(0);
  });
});

test('keeps link input through failed options and saving, then opens login on expiry', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const options = Promise.withResolvers<number>();
  mockApi.saveBehavior.beforeResponse = () => options.promise;
  try {
    await signIn(context, extensionId);
    await openFixture(page);
    await openCursorLink(page);
    await expect(dialog(page).locator('.save-folder-skeleton')).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await title(page).fill('Edited link');
    options.resolve(500);
    await expect(dialog(page).getByText('폴더를 불러오지 못했어요')).toBeVisible();
    mockApi.saveBehavior.beforeResponse = undefined;
    await dialog(page).getByRole('button', { name: '다시 시도' }).click();
    await expect(save(page)).toBeEnabled();
    await expect(title(page)).toHaveValue('Edited link');
    await title(page).fill('');
    await expect(dialog(page).getByText('제목을 입력해주세요')).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await title(page).fill('Edited link');
    mockApi.saveBehavior.beforeResponse = async (url) =>
      url.pathname === '/api/links' ? 500 : undefined;
    await save(page).click();
    await expect(dialog(page).getByRole('alert')).toHaveText(
      '저장에 실패했어요. 잠시 후 다시 시도해주세요',
    );
    await expect(title(page)).toHaveValue('Edited link');
    await expect(save(page)).toBeFocused();
    mockApi.behavior.refresh = 'expired';
    mockApi.saveBehavior.beforeResponse = async (url) =>
      url.pathname === '/api/links' ? 401 : undefined;
    await save(page).click();
    await expect(login(page)).toBeVisible();
    expect(mockApi.saveRequests.filter(({ body }) => body)).toHaveLength(2);
  } finally {
    options.resolve(500);
  }
});

for (const [button, endpoint] of [
  ['저장', '/api/links'],
  ['AI 정리', '/api/links/ai'],
] as const) {
  test(`keeps the locked link draft and submits once for ${button}`, async ({
    page,
    context,
    extensionId,
    mockApi,
  }) => {
    const response = Promise.withResolvers<void>();
    mockApi.providerModels.set('A', mockSaveProviders);
    mockApi.defaultProviderIds.set('A', 2);
    mockApi.saveBehavior.beforeResponse = (url) =>
      url.pathname === endpoint ? response.promise : Promise.resolve();
    try {
      await signIn(context, extensionId);
      const otherTab = await context.newPage();
      await otherTab.goto(article.href);
      await expect(head(otherTab)).toHaveCSS('background-image', /bookmark-plus/);
      await openFixture(page);
      await openCursorLink(page);
      await expect(dialog(page).getByRole('button', { name: /^AI 제공자,/ })).toHaveText(
        'OpenAI기본',
      );
      const submit = dialog(page).getByRole('button', { name: button, exact: true });
      await expect(submit).toBeEnabled();
      await submit.evaluate((element: HTMLButtonElement) => {
        element.click();
        element.click();
      });
      const busy = dialog(page).locator('[aria-busy="true"]');
      await expect(busy).toBeVisible();
      await openCursorLink(page, '#other');
      await expect(title(page)).toHaveValue(articleTitle);
      await expect(title(page)).toBeDisabled();
      await pageShortcut(page);
      await expect(dialog(page)).toHaveCount(0);
      await openCursorLink(page, '#other');
      await expect(title(page)).toHaveValue(articleTitle);
      await expect(busy).toBeFocused();
      response.resolve();
      await expect(dialog(page)).toHaveCount(0);
      const writes = mockApi.saveRequests.filter(({ body }) => body);
      expect(writes).toHaveLength(1);
      if (endpoint === '/api/links/ai') {
        expect(writes).toMatchObject([{ body: { userProviderId: 11, modelId: 6 } }]);
      }
      await expect(liner(otherTab)).toHaveAttribute('data-shown', 'true');
      await expect(linkLiner(otherTab)).toHaveCount(0);
      await expect(status(otherTab)).toHaveText('');
      await expect(page.locator('.archived-pill')).toHaveCount(0);
      await expect(linkLiner(page)).toBeVisible();
    } finally {
      response.resolve();
    }
  });
}

test('ignores keyboard and menu entry during drag, fullscreen and hidden settings', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(context, extensionId);
  await openFixture(page);
  await page.locator('#article').click({ button: 'right' });
  const menu = { type: 'save/entry', entry: 'menu-link', url: article.href } as const;
  const box = (await mate(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 50, box.y, { steps: 4 });
  await expect(stage(page)).toHaveAttribute('data-state', 'dragging');
  await pageShortcut(page);
  await sendEntry(page, menu);
  await expect(dialog(page)).toHaveCount(0);
  await page.mouse.up();
  await page.locator('main').evaluate((element) => element.requestFullscreen());
  await expect(mate(page)).toBeHidden();
  await openCursorLink(page);
  await pageShortcut(page);
  await sendEntry(page, menu);
  await expect(dialog(page)).toHaveCount(0);
  await page.evaluate(() => document.exitFullscreen());
  await expect(mate(page)).toBeVisible();
  await (
    await worker(context)
  ).evaluate(() => chrome.storage.sync.set({ 'settings.mate.visible': false }));
  await expect(mate(page)).toHaveCount(0);
  await openCursorLink(page);
  await pageShortcut(page);
  await sendEntry(page, menu);
  await expect(dialog(page)).toHaveCount(0);
});

test('renders the link header in each theme and accent without a card shadow', async ({
  page,
  context,
  extensionId,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(context, extensionId);
  await openFixture(page);
  await openCursorLink(page);
  for (const accent of ['gray', 'pink', 'blue']) {
    await (
      await worker(context)
    ).evaluate(
      (accent) => chrome.storage.sync.set({ 'settings.mate.character': `linky-${accent}` }),
      accent,
    );
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      const root = page.locator(`[data-accent="${accent}"][data-theme="${theme}"]`);
      const header = root.locator('.save-form-link-header');
      await expect(header).toBeVisible();
      await expect(header.locator('svg')).toBeVisible();
      await expect(dialog(page)).toHaveAccessibleName('링크, 127.0.0.1');
      await expect(dialog(page)).toHaveCSS('border-top-width', '1px');
      await expect(dialog(page)).toHaveCSS('box-shadow', 'none');
    }
  }
  await save(page).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(stage(page)).toHaveAttribute('data-state', 'standing');
});

test('fits the link liner at both sizes and all edges in each theme and accent', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const folder = {
    id: 1,
    name: '주말 여행 준비와 일정 및 캠핑 장비 모음',
    emoji: '🧭',
    isShared: true,
  };
  mockApi.indexDatasets.set('A', { links: [], folders: [folder] });
  await page.setViewportSize({ width: 1000, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(context, extensionId);
  await openFixture(page);
  await openCursorLink(page);
  await title(page).fill('겨울 캠핑👩‍👩‍👦 장비 체크리스트');
  await dialog(page)
    .getByRole('button', { name: /^폴더,/ })
    .click();
  await dialog(page).getByRole('option', { name: folder.name }).click();
  await save(page).click();
  const line = linkLiner(page);
  const folderName = line.locator('.saved-liner-name');
  await expect(line).toHaveAttribute('data-shown', 'true');
  await expect(line).toBeVisible();
  await expect(line).toHaveText(`겨울 캠핑👩‍👩‍👦 장비 ...🧭${folder.name}`);
  await expect(line.locator('svg')).toHaveCount(0);
  await expect(line.locator('.saved-liner-dot')).toHaveCSS('width', '6px');
  await expect(line).toHaveCSS('height', '24px');
  await expect(line).toHaveCSS('transition-property', 'none');
  await expect(line).toHaveCSS('pointer-events', 'auto');
  await expect(folderName).toHaveCSS('text-overflow', 'ellipsis');
  const folderWidth = await folderName.evaluate((element) => ({
    width: element.clientWidth,
    fullWidth: element.scrollWidth,
  }));
  expect(folderWidth.width).toBeGreaterThanOrEqual(72);
  expect(folderWidth.width).toBeLessThan(folderWidth.fullWidth);

  const background = await worker(context);
  for (const size of [32, 64]) {
    await background.evaluate(
      (size) => chrome.storage.sync.set({ 'settings.mate.size': size }),
      size,
    );
    await expect(mate(page)).toHaveCSS('width', `${size}px`);
    for (const edge of ['left', 'right', 'top', 'bottom']) {
      await background.evaluate(
        (edge) =>
          chrome.storage.local.set({ 'mate.position': { edge, anchor: 'start', px: 240, v: 1 } }),
        edge,
      );
      const vertical = edge === 'left' || edge === 'right';
      const far = edge === 'right' || edge === 'bottom';
      const dock = far ? (vertical ? 1000 : 640) - size * 1.5 - 8 : 8;
      await expect(stage(page)).toHaveCSS(vertical ? 'left' : 'top', `${dock}px`);
      await expect(line).toHaveAttribute('data-side', edge === 'top' ? 'below' : 'above');
      const { x, y, width, height } = (await line.boundingBox())!;
      const body = (await mate(page).boundingBox())!;
      expect(x).toBeGreaterThanOrEqual(8);
      expect(y).toBeGreaterThanOrEqual(8);
      expect(width).toBeLessThanOrEqual(300);
      expect(x + width).toBeLessThanOrEqual(992);
      expect(y + height).toBeLessThanOrEqual(632);
      expect(edge === 'top' ? y - body.y - body.height : body.y - y - height).toBeGreaterThan(0);
    }
  }

  for (const accent of ['gray', 'pink', 'blue']) {
    await background.evaluate(
      (accent) => chrome.storage.sync.set({ 'settings.mate.character': `linky-${accent}` }),
      accent,
    );
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      const root = page.locator(`[data-accent="${accent}"][data-theme="${theme}"]`);
      const themed = root.locator('.saved-liner[data-link]');
      await expect(themed).toBeVisible();
      await expect(themed).toHaveCSS('border-top-width', '1px');
      await expect(themed).toHaveCSS('box-shadow', 'none');
      const dot = themed.locator('.saved-liner-dot');
      await expect(dot).toHaveCSS('background-color', await themeColor(themed, '--success-text'));
      await themed.hover();
      await expect(themed).toHaveCSS('cursor', 'pointer');
      const colors = await themed.evaluate((element) => {
        const { color, backgroundColor } = getComputedStyle(element);
        const dotColor = getComputedStyle(
          element.querySelector('.saved-liner-dot')!,
        ).backgroundColor;
        const layer = getComputedStyle(element, '::before');
        const channels = (value: string): [number, number, number, number] => {
          const [r = 0, g = 0, b = 0, a = 1] = value.match(/[\d.]+/g)!.map(Number);
          return [r, g, b, a];
        };
        const background = channels(backgroundColor);
        const gradient = layer.backgroundImage.match(/rgba?\([^)]+\)/)?.[0];
        if (gradient) {
          const [r, g, b, a] = channels(gradient);
          background[0] = r * a + background[0] * (1 - a);
          background[1] = g * a + background[1] * (1 - a);
          background[2] = b * a + background[2] * (1 - a);
        }
        const luminance = ([r, g, b]: ReturnType<typeof channels>) => {
          const linear = (channel: number) => {
            const srgb = channel / 255;
            return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
        };
        const contrast = (foreground: string) => {
          const values = [luminance(channels(foreground)), luminance(background)];
          return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
        };
        return {
          alpha: background[3],
          text: contrast(color),
          dot: contrast(dotColor),
        };
      });
      expect(colors.alpha).toBe(1);
      expect(colors.text).toBeGreaterThanOrEqual(4.5);
      expect(colors.dot).toBeGreaterThanOrEqual(3);
    }
  }
});

async function advanceLinerClock(clock: CDPSession, budget: number) {
  const elapsed = new Promise<void>((resolve) =>
    clock.once('Emulation.virtualTimeBudgetExpired', resolve),
  );
  await clock.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget });
  await elapsed;
}

for (const ending of ['same folder', 'different folder', 'unsaved', 'reduced motion'] as const) {
  test(`finishes the link liner on the clock with ${ending}`, async ({
    page,
    context,
    extensionId,
    mockApi,
  }) => {
    const sameFolder = ending === 'same folder';
    const reducedMotion = ending === 'reduced motion';
    const saved = ending !== 'unsaved';
    mockApi.indexDatasets.set('A', {
      links: saved ? [storedLink(fixture, 1)] : [],
      folders: [
        { id: 2, name: '주말 여행 준비와 일정 및 캠핑 장비 모음', emoji: '⛺', isShared: false },
      ],
    });
    await page.emulateMedia({ reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
    await signIn(context, extensionId);
    await openFixture(page);
    await openCursorLink(page);
    await title(page).fill('겨울 캠핑 장비 체크리스트');
    if (!sameFolder) {
      await dialog(page)
        .getByRole('button', { name: /^폴더,/ })
        .click();
      await dialog(page)
        .getByRole('option', { name: /주말 여행 준비/ })
        .click();
    }
    await save(page).click();
    const line = linkLiner(page);
    await expect(line).toHaveAttribute('data-shown', 'true');
    await expect(line).toBeVisible();
    await line.hover();
    await line.focus();
    const clock = await context.newCDPSession(page);
    try {
      await advanceLinerClock(clock, 6000);
      await expect(line).not.toHaveAttribute('data-collapsing');
      await outside(page).hover();
      await advanceLinerClock(clock, 6000);
      await expect(line).not.toHaveAttribute('data-collapsing');
      await line.hover();
      await outside(page).focus();
      await advanceLinerClock(clock, 6000);
      await expect(line).not.toHaveAttribute('data-collapsing');
      await outside(page).hover();
      await advanceLinerClock(clock, 4950);
      await expect(line).not.toHaveAttribute('data-collapsing');
      const collapse =
        !reducedMotion &&
        (await line.evaluateHandle((element) => {
          const title = element.querySelector('.saved-liner-link-title')!;
          void title.getBoundingClientRect().width;
          const sample = { widths: [] as number[] };
          const observer = new MutationObserver(() => {
            if (!element.hasAttribute('data-collapsing')) return;
            observer.disconnect();
            const transition = title
              .getAnimations()
              .find(
                (animation) =>
                  'transitionProperty' in animation && animation.transitionProperty === 'max-width',
              );
            if (!transition) return;
            transition.pause();
            sample.widths = [0, 60, 120].map((time) => {
              transition.currentTime = time;
              return title.getBoundingClientRect().width;
            });
            transition.finish();
          });
          observer.observe(element, { attributeFilter: ['data-collapsing'] });
          return sample;
        }));
      await advanceLinerClock(clock, 80);
      if (collapse) {
        await expect(line).toHaveAttribute('data-collapsing', 'true');
        await expect(liner(page)).toHaveCount(1);
        await expect(line.locator('.saved-liner-link-title')).toHaveCSS(
          'transition-duration',
          '0.12s, 0.12s, 0.12s',
        );
        const widths = await collapse.evaluate(({ widths }) => widths);
        expect(widths).toHaveLength(3);
        expect(widths[1]).toBeLessThan(widths[0]!);
        expect(widths[1]).toBeGreaterThan(0);
        expect(widths[2]).toBe(0);
        if (ending === 'unsaved') await expect(line).toHaveAttribute('data-leaving', 'true');
        else await expect(line).not.toHaveAttribute('data-leaving');
        await advanceLinerClock(clock, 120);
        if (saved) {
          await expect(line).toHaveAttribute('data-leaving', 'true');
          await expect(pageLiner(page)).toHaveText('Link 1🗂️미분류');
          await expect(line).not.toHaveAttribute('href', `${webOrigin}/links/1`);
          await expect(pageLiner(page).locator('button')).toHaveAttribute('tabindex', '-1');
          await advanceLinerClock(clock, 120);
        }
      }
      await expect(line).toHaveCount(0);
      if (saved) {
        await expect(pageLiner(page)).toHaveText('Link 1🗂️미분류');
        await expect(pageLiner(page).locator('button')).not.toHaveAttribute('tabindex');
      } else {
        await expect(liner(page)).toHaveCount(0);
      }
    } finally {
      await clock.detach();
    }
  });
}

for (const target of ['link', 'page', 'optimistic page'] as const) {
  test(`opens saved ${target} details from the liner or preview`, async ({
    page,
    context,
    extensionId,
    mockApi,
  }) => {
    await mockWeb(context);
    const pageSaved = target !== 'optimistic page';
    mockApi.indexDatasets.set('A', {
      links: pageSaved ? [storedLink(fixture, 1)] : [],
      folders: [],
    });
    const detail = Promise.withResolvers<void>();
    let heldIndexRefresh = false;
    if (!pageSaved) {
      mockApi.indexBehavior.beforeResponse = (url) => {
        if (url.pathname !== '/api/links/1' || heldIndexRefresh) return Promise.resolve();
        heldIndexRefresh = true;
        return detail.promise;
      };
    }
    try {
      await signIn(context, extensionId);
      const trailingTab = await context.newPage();
      await openFixture(page);
      const tabCount = context.pages().length;
      const background = await worker(context);
      const openMessages: string[] = [];
      background.on('console', (message) => {
        if (message.text() === 'save/open-link') openMessages.push(message.text());
      });
      const source = await background.evaluate(async () => {
        chrome.runtime.onMessage.addListener((message: unknown) => {
          if (
            message &&
            typeof message === 'object' &&
            'type' in message &&
            message.type === 'save/open-link'
          ) {
            console.debug('save/open-link');
          }
        });
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) throw new Error('Missing source tab');
        return { index: tab.index, id: tab.id, windowId: tab.windowId };
      });
      if (target === 'link') {
        await openCursorLink(page);
        await save(page).click();
      } else if (!pageSaved) {
        await mate(page).click();
        await save(page).click();
      }
      const line = target === 'link' ? linkLiner(page) : pageLiner(page);
      const control = target === 'link' ? line : line.getByRole('button');
      const savedUrl = target === 'link' ? article.href : fixture;
      await expect(line).toHaveAttribute('data-shown', 'true');
      await expect(line).toBeVisible();
      const linkId = mockApi.indexDatasets.get('A')?.links.find(({ url }) => url === savedUrl)?.id;
      const url = `${webOrigin}/links/${linkId}`;
      await expect(line).not.toHaveAttribute('aria-live');
      if (target === 'link') {
        await expect(control).toHaveAttribute('href', url);
        await expect(control).toHaveRole('link');
        await expect(control).toHaveAccessibleName(`링크 ${articleTitle} 저장됨, 미분류`);
      } else {
        const savedTitle = pageSaved ? 'Link 1' : 'Entry fixture';
        await expect(control).toHaveAccessibleName(`저장됨, ${savedTitle}, 미분류`);
      }
      await mate(page).focus();
      await page.keyboard.press('Tab');
      await expect(control).toBeFocused();
      await expect(control).toHaveCSS('outline-width', '3px');
      await expect(control).toHaveCSS('outline-color', await themeColor(control, '--ring'));
      expect(context.pages()).toHaveLength(tabCount);
      expect(openMessages).toEqual([]);
      await page.evaluate(() =>
        document.addEventListener('click', (event) => event.preventDefault(), { capture: true }),
      );
      const sentPageUrls: string[] = [];
      context.on('request', (request) => {
        if (!new URL(request.url()).pathname.startsWith('/api/')) return;
        const payload = `${request.url()} ${request.postData() ?? ''}`;
        if (
          [fixture, article.href].some(
            (url) => payload.includes(url) || payload.includes(encodeURIComponent(url)),
          )
        ) {
          sentPageUrls.push(request.method());
        }
      });
      if (target !== 'link') {
        if (!pageSaved) expect(heldIndexRefresh).toBe(true);
        await page.keyboard.press('Enter');
        await expect(dialog(page)).toHaveAccessibleName('저장된 링크 정보');
        await expect(dialog(page).getByRole('textbox', { name: '제목' })).toHaveValue(
          pageSaved ? 'Link 1' : 'Entry fixture',
        );
        await expect(line).toBeHidden();
        expect(context.pages()).toHaveLength(tabCount);
        expect(openMessages).toEqual([]);
        expect(sentPageUrls).toEqual([]);
        return;
      }
      const opened = context.waitForEvent('page');
      await line.click();
      const tab = await opened;
      await tab.waitForURL(url);
      const { index, openerTabId } = await background.evaluate(async (windowId) => {
        const [active] = await chrome.tabs.query({ windowId, active: true });
        if (!active) throw new Error('Missing opened tab');
        return { index: active.index, openerTabId: active.openerTabId };
      }, source.windowId);
      expect(index).toBe(source.index + 1);
      expect(openerTabId).toBe(source.id);
      expect(page.url()).toBe(fixture);
      expect(trailingTab.url()).toBe('about:blank');
      await expect(line).toBeVisible();
      expect(openMessages).toEqual(['save/open-link']);
      expect(sentPageUrls).toEqual([]);
      const clock = await context.newCDPSession(page);
      let extensionWorld: number | undefined;
      clock.on('Runtime.executionContextCreated', ({ context }) => {
        if (context.origin === `chrome-extension://${extensionId}`) extensionWorld = context.id;
      });
      try {
        await clock.send('Runtime.enable');
        expect(extensionWorld).toBeDefined();
        await clock.send('Runtime.evaluate', {
          contextId: extensionWorld,
          expression:
            "Object.defineProperty(document, 'hidden', { value: true }); document.dispatchEvent(new Event('visibilitychange'));",
        });
        await advanceLinerClock(clock, 5300);
        await expect(line).toHaveCount(0);
      } finally {
        await clock.detach();
      }
    } finally {
      detail.resolve();
    }
  });
}

test('hides a link liner while unavailable and dismisses it on opening, navigation or logout', async ({
  page,
  context,
  extensionId,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const auth = await signIn(context, extensionId);
  await openFixture(page);
  await openCursorLink(page);
  await title(page).fill('겨울 캠핑');
  await save(page).click();
  const line = linkLiner(page);
  await expect(line).toHaveAttribute('data-shown', 'true');
  await expect(line).toBeVisible();
  await expect(line).toHaveText('겨울 캠핑🗂️미분류');
  await expect(stage(page)).toHaveAttribute('data-state', 'standing');
  await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
  await expect(mate(page)).not.toHaveAttribute('aria-describedby');
  const linerCenter = await line.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    const button = document.createElement('button');
    button.id = 'under-liner';
    Object.assign(button.style, {
      position: 'fixed',
      left: `${x}px`,
      top: `${y}px`,
      width: `${width}px`,
      height: `${height}px`,
    });
    button.addEventListener('click', () => {
      button.dataset.clicked = 'true';
    });
    document.querySelector('main')!.append(button);
    return { x: x + width / 2, y: y + height / 2 };
  });
  await expect(line).toHaveCSS('pointer-events', 'auto');

  const box = (await mate(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 50, box.y, { steps: 4 });
  await expect(stage(page)).toHaveAttribute('data-state', 'dragging');
  await expect(line).toBeHidden();
  await expect(line).toHaveCSS('pointer-events', 'none');
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id, linerCenter)).toBe(
    'under-liner',
  );
  await page.mouse.up();
  await expect(line).toBeVisible();

  await page.locator('main').evaluate((element) => element.requestFullscreen());
  await expect(mate(page)).toBeHidden();
  await expect(line).toBeHidden();
  await page.mouse.click(linerCenter.x, linerCenter.y);
  await expect(page.locator('#under-liner')).toHaveAttribute('data-clicked', 'true');
  await expect(line).toHaveCount(0, { timeout: 6500 });
  await page.evaluate(() => document.exitFullscreen());
  await expect(mate(page)).toBeVisible();
  await expect(line).toHaveCount(0);

  await openCursorLink(page, '#other');
  await save(page).click();
  await expect(line).toHaveAttribute('data-shown', 'true');
  await expect(line).toBeVisible();
  await pageShortcut(page);
  await expect(dialog(page)).toBeVisible();
  await expect(line).toHaveCount(0);
  await page.keyboard.press('Escape');

  await openCursorLink(page, '#image');
  await save(page).click();
  await expect(line).toHaveAttribute('data-shown', 'true');
  await expect(line).toBeVisible();
  await page.evaluate(() => history.pushState({}, '', '?next=1'));
  await expect(line).toHaveCount(0);

  await openCursorLink(page);
  await confirmSave(page).click();
  await save(page).click();
  await expect(line).toHaveAttribute('data-shown', 'true');
  await expect(line).toBeVisible();
  await auth.getByRole('button', { name: '로그아웃' }).click();
  await expect(line).toHaveCount(0);
});
