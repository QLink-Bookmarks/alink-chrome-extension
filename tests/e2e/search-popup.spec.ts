import type { BrowserContext, Page } from '@playwright/test';
import {
  checking,
  expect,
  login,
  mockOrigin,
  popupUrl,
  test,
  themeColor,
  worker,
} from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

test.use({ trace: 'off' });

const popupEntryKey = 'search.popupEntry';
const fixture = `${mockOrigin}/fixture/page/popup-search`;
const savedUrl = `${mockOrigin}/fixture/links/design?source=saved#result`;
const opener = (popup: Page) => popup.getByRole('button', { name: '링크 검색' });
const input = (popup: Page) => popup.getByRole('combobox', { name: '링크 검색' });
const option = (popup: Page) => popup.getByRole('option', { name: '디자인 참고 자료' });
const result = {
  id: 1,
  title: '디자인 참고 자료',
  url: savedUrl,
  folderName: '작업',
  folderEmoji: '📁',
};

async function signIn(context: BrowserContext, extensionId: string) {
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.getByRole('button', { name: '지금 갱신' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  await auth.close();
}

async function openPopup(context: BrowserContext, extensionId: string) {
  const service = await worker(context);
  const opened = context.waitForEvent('page');
  await service.evaluate(
    (url) => chrome.tabs.create({ url, active: false }),
    popupUrl(extensionId),
  );
  return opened;
}

test('restores the popup save draft and search opener with Escape and Back', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  const folder = { id: 2, name: '작업', emoji: '📁', isShared: false, ownerId: 'A' };
  mockApi.indexDatasets.set('A', { links: [], folders: [folder] });
  await page.goto(fixture);
  const signedOut = await openPopup(context, extensionId);
  await expect(login(signedOut)).toBeVisible();
  await expect(opener(signedOut)).toHaveCount(0);
  await expect(signedOut.locator('.option-rail').getByRole('button')).toHaveAccessibleName(
    '메이트 설정',
  );
  await signedOut.close();

  await signIn(context, extensionId);
  await page.bringToFront();
  const popup = await openPopup(context, extensionId);
  const title = popup.getByRole('textbox', { name: '제목' });
  const memo = popup.getByRole('textbox', { name: '메모' });
  const action = popup.getByRole('textbox', { name: '액션' });
  await expect(opener(popup)).toBeVisible();
  await expect(opener(popup)).toHaveAttribute('aria-keyshortcuts', 'Alt+Shift+F');
  await expect(popup.locator('.save-form-header').getByRole('button')).toHaveCount(0);
  await title.fill('수정한 제목');
  await popup.getByRole('button', { name: '폴더, 미분류' }).click();
  await popup.getByRole('option', { name: folder.name }).click();
  await popup.getByRole('button', { name: /^메모·액션/ }).click();
  await memo.fill('작성 중인 메모');
  await action.fill('작성 중인 액션');

  for (const exit of ['Escape', 'Back', 'Toggle']) {
    await opener(popup).click();
    await expect(opener(popup)).toHaveAttribute('aria-pressed', 'true');
    await expect(input(popup)).toBeFocused();
    await expect(input(popup)).toHaveValue('');
    await expect(title).toBeHidden();
    await expect(popup.getByRole('listbox')).toBeEmpty();
    expect(mockApi.searchRequests).toEqual([]);
    if (exit === 'Escape') await input(popup).press('Escape');
    else if (exit === 'Back') await popup.getByRole('button', { name: '뒤로' }).click();
    else await opener(popup).click();
    await expect(opener(popup)).toHaveAttribute('aria-pressed', 'false');
    await expect(opener(popup)).toBeFocused();
    await expect(title).toHaveValue('수정한 제목');
    await expect(popup.getByRole('button', { name: '폴더, 작업' })).toBeVisible();
    await expect(memo).toHaveValue('작성 중인 메모');
    await expect(action).toHaveValue('작성 중인 액션');
  }

  await popup.getByRole('button', { name: '저장', exact: true }).click();
  await expect(popup.locator('.saved-liner')).toBeVisible();
  await expect(opener(popup)).toBeVisible();
  await opener(popup).click();
  await expect(input(popup)).toBeFocused();
  await input(popup).press('Escape');
  await expect(popup.locator('.saved-liner')).toBeVisible();
});

test.describe('while checking the session', () => {
  test.use({ initialRefresh: { delay: 1200 } });

  test('keeps the search opener out of the loading popup', async ({ context, extensionId }) => {
    const popup = await openPopup(context, extensionId);
    await expect(popup.getByRole('status')).toHaveText(checking);
    await expect(opener(popup)).toHaveCount(0);
    await expect(popup.locator('.option-rail').getByRole('button')).toHaveAccessibleName(
      '메이트 설정',
    );
  });
});

test('shows the search opener in the capsule and returns to the same management menu', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  const link = {
    id: 2,
    url: fixture,
    createdAt: '2026-01-02T00:00:00Z',
    folderId: null,
    folderName: null,
    folderEmoji: null,
    todoCounts: { open: 0 },
  };
  const indexReady = Promise.withResolvers<void>();
  mockApi.indexBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links' ? indexReady.promise : Promise.resolve();
  mockApi.indexDatasets.set('A', {
    folders: [],
    links: [{ ...link, detail: { ...link, isOwner: true, title: '저장한 링크', todos: [] } }],
  });
  await signIn(context, extensionId);
  await page.goto(fixture);
  await page.bringToFront();
  let popup: Page;
  try {
    popup = await openPopup(context, extensionId);
    await expect(popup.getByRole('status')).toHaveText('저장 여부를 확인하고 있어요');
  } finally {
    indexReady.resolve();
  }
  const menu = popup.locator('.manage-panel');
  await expect(menu.getByRole('heading')).toHaveText('저장한 링크');
  await expect(menu.locator('.manage-header').getByRole('button')).toHaveAccessibleName(
    'ALink에서 열기',
  );
  await expect(popup.locator('.option-rail').getByRole('button').first()).toHaveAccessibleName(
    '링크 검색',
  );
  await opener(popup).click();
  await expect(menu).toBeHidden();
  await input(popup).press('Escape');
  await expect(menu.getByRole('heading')).toHaveText('저장한 링크');
  await expect(opener(popup)).toBeFocused();
});

test('keeps the popup search field in place through results, Korean composition and an empty search', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  mockApi.searchPages.set('디자인', [{ contents: [result], hasNext: false, nextCursor: null }]);
  await signIn(context, extensionId);
  await page.goto(fixture);
  const popup = await openPopup(context, extensionId);
  await opener(popup).click();
  const field = input(popup);
  const initial = await field.boundingBox();
  expect(initial).not.toBeNull();
  await expect(field).toBeFocused();
  await field.fill('  디자인  ');
  await expect(option(popup)).toBeVisible();
  await expect(popup.locator('.popup-search')).toHaveCSS('height', '480px');
  expect(await field.boundingBox()).toEqual(initial);
  expect(mockApi.searchRequests.map(({ query }) => query)).toEqual([
    { query: '디자인', orderKey: 'similarity', size: '10' },
  ]);

  await field.dispatchEvent('compositionstart');
  await field.fill('없');
  expect(await field.boundingBox()).toEqual(initial);
  await field.dispatchEvent('compositionend', { data: '없음' });
  await field.fill('없음');
  await expect(popup.getByRole('status')).toHaveText("'없음'에 맞는 링크가 없어요");
  await expect(popup.locator('.popup-search')).toHaveCSS('height', '480px');
  expect(await field.boundingBox()).toEqual(initial);
});

for (const accent of ['gray', 'pink', 'blue'] as const) {
  test(`uses the ${accent} popup accent for search controls, selected results and status in both themes`, async ({
    context,
    extensionId,
    mockApi,
    page,
  }) => {
    mockApi.searchPages.set('디자인', [{ contents: [result], hasNext: false, nextCursor: null }]);
    await signIn(context, extensionId);
    const service = await worker(context);
    await service.evaluate(
      (value) => chrome.storage.sync.set({ 'settings.mate.character': `linky-${value}` }),
      accent,
    );
    await page.goto(fixture);
    await page.bringToFront();
    const popup = await openPopup(context, extensionId);
    const title = popup.getByRole('textbox', { name: '제목' });
    await expect(title).toBeVisible();
    await popup.bringToFront();
    await expect(popup.locator('html')).toHaveAttribute('data-accent', accent);
    for (const colorScheme of ['dark', 'light'] as const) {
      await popup.emulateMedia({ colorScheme });
      await expect(popup.locator('html')).toHaveAttribute('data-theme', colorScheme);
      await opener(popup).hover();
      await expect(opener(popup)).toHaveCSS(
        'background-color',
        await themeColor(opener(popup), '--accent'),
      );
      const capsule = popup.locator('.option-rail');
      const settings = capsule.getByRole('button', { name: '메이트 설정' });
      const label = opener(popup).locator('.option-rail-label');
      await expect(capsule).toHaveCSS('box-shadow', 'none');
      await expect(label).toBeVisible();
      await expect(label).toHaveText('링크 검색');
      await expect(label).toHaveCSS('box-shadow', 'none');
      await expect
        .poll(async () => {
          const railBounds = (await capsule.boundingBox())!;
          const tagBounds = (await label.boundingBox())!;
          return [tagBounds.x, tagBounds.y - railBounds.y - railBounds.height, tagBounds.width];
        })
        .toEqual([8, 6, 40]);
      await title.press('Shift+Tab');
      await expect(settings).toBeFocused();
      await settings.press('Shift+Tab');
      await expect(opener(popup)).toBeFocused();
      await expect(opener(popup)).toHaveCSS('outline-style', 'solid');
      await opener(popup).press('Enter');
      const field = input(popup);
      await expect(field).toBeFocused();
      await expect(field).toHaveCSS('box-shadow', 'none');
      expect(
        await field.evaluate((element) => getComputedStyle(element, '::placeholder').color),
      ).toBe(await themeColor(field, '--muted-foreground'));
      await field.fill('디자인');
      const row = option(popup);
      await expect(row.locator('mark')).toHaveText('디자인');
      await field.press('ArrowDown');
      await expect(row).toHaveAttribute('aria-selected', 'true');
      await expect(row).toHaveCSS('background-color', await themeColor(row, '--accent'));
      await expect(row).toHaveCSS('box-shadow', 'none');
      await field.fill('없음');
      const status = popup.getByRole('status');
      await expect(status).toHaveText("'없음'에 맞는 링크가 없어요");
      await expect(status.locator('p')).toHaveCSS(
        'color',
        await themeColor(status, '--muted-foreground'),
      );
      await field.press('Escape');
    }
  });
}

test('consumes the shortcut fallback and opens a search result next to the active tab', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  mockApi.searchPages.set('디자인', [{ contents: [result], hasNext: false, nextCursor: null }]);
  await signIn(context, extensionId);
  await page.goto('chrome://version/');
  const inspector = await context.newPage();
  await inspector.goto(`chrome-extension://${extensionId}/options.html`);
  await page.bringToFront();
  const service = await worker(context);
  const origin = await service.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) throw new Error('The source tab is missing');
    const command = chrome.commands.onCommand as typeof chrome.commands.onCommand & {
      dispatch(command: string, target: typeof tab): void;
    };
    command.dispatch('search-links', tab);
    return tab;
  });
  await expect
    .poll(() =>
      inspector.evaluate(() => {
        const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
        return popup?.document.activeElement?.matches('.search-input');
      }),
    )
    .toBe(true);
  expect(await service.evaluate((key) => chrome.storage.session.get(key), popupEntryKey)).toEqual(
    {},
  );
  expect(mockApi.searchRequests).toEqual([]);

  await inspector.evaluate(() => {
    const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
    popup?.document.querySelector<HTMLButtonElement>('.search-back')?.click();
  });
  await expect
    .poll(() =>
      inspector.evaluate(() => {
        const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
        return popup?.document.activeElement?.hasAttribute('data-search-opener');
      }),
    )
    .toBe(true);
  await inspector.evaluate(() => {
    const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
    popup?.document.querySelector<HTMLButtonElement>('[data-search-opener]')?.click();
  });
  await expect
    .poll(() =>
      inspector.evaluate(() => {
        const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
        return popup?.document.activeElement?.matches('.search-input');
      }),
    )
    .toBe(true);
  await inspector.evaluate(() => {
    const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
    const field = popup?.document.querySelector<HTMLInputElement>('.search-input');
    if (!field) throw new Error('Search input is missing from the toolbar popup');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      field,
      '디자인',
    );
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect
    .poll(() =>
      inspector.evaluate(() => {
        const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
        return popup?.document.querySelector('.search-title')?.textContent;
      }),
    )
    .toBe(result.title);

  const opened = context.waitForEvent('page');
  await inspector.evaluate(() => {
    const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
    const row = popup?.document.querySelector<HTMLElement>('[role="option"]');
    row?.click();
    row?.click();
  });
  await expect(await opened).toHaveURL(savedUrl);
  await expect
    .poll(() => inspector.evaluate(() => chrome.extension.getViews({ type: 'popup' }).length))
    .toBe(0);
  const tabs = await service.evaluate(() => chrome.tabs.query({ currentWindow: true }));
  const destinations = tabs.filter(({ url }) => url === savedUrl);
  expect(destinations).toHaveLength(1);
  expect(destinations[0]).toMatchObject({
    index: origin.index + 1,
    openerTabId: origin.id,
    windowId: origin.windowId,
  });
  expect(mockApi.manageRequests.filter(({ path }) => path === '/api/links/1')).toEqual([]);

  await page.bringToFront();
  await service.evaluate(
    (key) => chrome.storage.session.set({ [key]: Date.now() - 11_000 }),
    popupEntryKey,
  );
  const popup = await openPopup(context, extensionId);
  await expect(opener(popup)).toBeVisible();
  await expect(input(popup)).toHaveCount(0);
  expect(await service.evaluate((key) => chrome.storage.session.get(key), popupEntryKey)).toEqual(
    {},
  );
});
