import type { BrowserContext, Page } from '@playwright/test';
import type { SaveEntryMessage } from '../../src/features/save/messages';
import {
  dialog,
  expect,
  login,
  mate,
  mockOrigin,
  stage,
  test,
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
const head = (page: Page) => stage(page).locator('[data-mate-head]');
const liner = (page: Page) => page.locator('.saved-liner[data-surface="mate"]');
const status = (page: Page) => page.locator('.saved-liner-description[role="status"]');

test.use({ trace: 'off' });

async function signIn(context: BrowserContext, extensionId: string) {
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.evaluate(() => chrome.runtime.sendMessage({ type: 'dev/auth-refresh' }));
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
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

test('keeps the page liner and briefly presses the mate on a saved page', async ({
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
  await expect(liner(page)).toHaveAttribute('data-shown', 'true');
  await expect(dialog(page)).toHaveCount(0);
  await expect(stage(page)).toHaveAttribute('data-state', 'archived_no_folder');
  await openCursorLink(page, '#same');
  await expect(stage(page)).toHaveAttribute('data-state', 'active');
  await expect(dialog(page)).toHaveCount(0);
  await openCursorLink(page);
  await expect(title(page)).toHaveValue(articleTitle);
  await openCursorLink(page, '#fragment');
  await expect(title(page)).toHaveValue(articleTitle);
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
  await expect(title(page)).toBeFocused();
  await expect(dialog(page)).toHaveAttribute('data-keyboard', 'true');
  const ring = await title(page).evaluate((element) => getComputedStyle(element).boxShadow);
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
  await expect(title(page)).toBeFocused();
  await expect(dialog(page)).toHaveAttribute('data-keyboard', 'false');
  await expect(title(page)).not.toHaveCSS('box-shadow', ring);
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
  await pageShortcut(page);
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

test('opens an indexed link form and announces one success with the edited title and folder', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [storedLink(fixture, 1), storedLink(article.href, 2)],
    folders: [{ id: 1, name: '캠핑', emoji: null, isShared: false }],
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
    await openCursorLink(page);
    await expect(title(page)).toHaveValue(articleTitle);
    await title(page).fill('Edited link title');
    await dialog(page)
      .getByRole('button', { name: /^폴더,/ })
      .click();
    await dialog(page).getByRole('option', { name: '캠핑' }).click();
    await save(page).click();
    await expect(stage(page)).toHaveAttribute('data-state', 'saving');
    await expect(head(page)).toHaveCSS('background-image', /saving-chain/);
    response.resolve();
    await expect(stage(page)).toHaveAttribute('data-state', 'archive_success');
    await expect(status(page)).toHaveText('링크 Edited link title 저장됨, 캠핑');
    await expect(dialog(page)).toHaveCount(0);
    await expect(outside(page)).toBeFocused();
    await expect(liner(page)).toHaveAttribute('data-shown', 'true');
    await expect(liner(page)).toContainText('미분류');
    await expect(mate(page)).toHaveAttribute('aria-describedby', description!);
    await expect(stage(page)).toHaveAttribute('data-state', 'archived_no_folder');
    await expect(head(page)).toHaveCSS('background-image', /check\.png/);
    await expect(status(page)).toHaveText('');
    await openCursorLink(page);
    await expect(title(page)).toHaveValue(articleTitle);
    await expect(status(page)).toHaveText('');
  } finally {
    response.resolve();
  }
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
    mockApi.saveBehavior.beforeResponse = (url) =>
      url.pathname === endpoint ? response.promise : Promise.resolve();
    try {
      await signIn(context, extensionId);
      const otherTab = await context.newPage();
      await otherTab.goto(article.href);
      await expect(head(otherTab)).toHaveCSS('background-image', /bookmark-plus/);
      await openFixture(page);
      await openCursorLink(page);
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
      expect(mockApi.saveRequests.filter(({ body }) => body)).toHaveLength(1);
      await expect(liner(otherTab)).toHaveAttribute('data-shown', 'true');
      await expect(status(otherTab)).toHaveText('');
      await expect(liner(page)).toHaveCount(0);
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
      (accent) => chrome.storage.sync.set({ 'settings.mate.character': `a-${accent}` }),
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
