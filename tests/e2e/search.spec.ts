import { mkdtemp, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { BrowserContext, Page } from '@playwright/test';
import type { MatePosition } from '../../src/features/mate/position';
import {
  dialog,
  expect,
  login,
  mate,
  mockOrigin,
  stage,
  test,
  themeColor,
  worker,
} from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

test.use({ trace: 'off' });

const fixture = `${mockOrigin}/fixture/links/entries`;
const destination = `${mockOrigin}/fixture/links/destination`;
const folder = { id: 4, name: '여행', emoji: '📂', isShared: false, ownerId: 'A' };
const opener = (page: Page) => dialog(page).getByRole('button', { name: '링크 검색' });
const input = (page: Page) => dialog(page).getByRole('combobox', { name: '링크 검색' });
const back = (page: Page) => dialog(page).getByRole('button', { name: '뒤로', exact: true });
const clear = (page: Page) => dialog(page).getByRole('button', { name: '검색어 지우기' });
const options = (page: Page) => dialog(page).getByRole('option');
const title = (page: Page) => dialog(page).getByRole('textbox', { name: '제목' });
const searchStatus = (page: Page) => dialog(page).getByRole('status');
const save = (page: Page) => dialog(page).getByRole('button', { name: '저장', exact: true });

function storedLink(id: number, url: string, folderId: number | null = null) {
  return {
    id,
    url,
    folderId,
    folderName: folderId === null ? null : folder.name,
    folderEmoji: folderId === null ? null : folder.emoji,
    createdAt: '2026-12-01T00:00:00Z',
    todoCounts: { open: 0 },
  };
}

function result(id: number, title: string, url = destination) {
  return { id, title, url, folderName: null, folderEmoji: null };
}

async function signIn(context: BrowserContext, extensionId: string, account = 'A') {
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login?account=${account}`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.getByRole('button', { name: '지금 갱신' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  await auth.close();
}

async function visit(page: Page, url = fixture) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(url);
  await page.bringToFront();
  await expect(mate(page)).toHaveAttribute('aria-haspopup', 'dialog');
}

async function command(page: Page, name = 'search-links') {
  await (
    await worker(page.context())
  ).evaluate(async (name) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const event = chrome.commands.onCommand as typeof chrome.commands.onCommand & {
      dispatch(command: string, target: typeof tab): void;
    };
    event.dispatch(name, tab);
  }, name);
}

async function openCursorLink(page: Page) {
  await page.locator('#article').hover();
  await (
    await worker(page.context())
  ).evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) throw new Error('Missing active tab');
    await chrome.tabs.sendMessage(
      tab.id,
      { type: 'save/entry', entry: 'cursor-link' },
      { frameId: 0 },
    );
  });
}

test('opens from the option rail and returns to the same in-progress page and link forms', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [], folders: [folder] });
  await signIn(context, extensionId);
  await (
    await worker(context)
  ).evaluate(() =>
    chrome.storage.local.set({ 'mate.position': { edge: 'right', anchor: 'start', px: 96, v: 1 } }),
  );
  await visit(page);
  await mate(page).click();
  await expect(save(page)).toBeEnabled();
  const header = dialog(page).locator('.save-form-header');
  await expect(opener(page)).toHaveAccessibleName('링크 검색');
  await expect(header.getByRole('button')).toHaveCount(0);
  await expect(header).toHaveCSS('height', '20px');
  const base = await opener(page).evaluate((element) => getComputedStyle(element).backgroundColor);
  await opener(page).hover();
  await expect(opener(page)).not.toHaveCSS('background-color', base);

  await title(page).fill('작성 중인 제목');
  const folderButton = dialog(page).getByRole('button', { name: /^폴더,/ });
  await folderButton.click();
  await dialog(page).getByRole('option', { name: folder.name }).click();
  await dialog(page)
    .getByRole('button', { name: /메모·액션/ })
    .click();
  const memo = dialog(page).getByRole('textbox', { name: '메모' });
  const action = dialog(page).getByRole('textbox', { name: '액션' });
  await memo.fill('작성 중인 메모');
  await action.fill('작성 중인 액션');

  await opener(page).click();
  await expect(opener(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(input(page)).toBeFocused();
  await expect(title(page)).toBeHidden();
  await expect(options(page)).toHaveCount(0);
  await expect(searchStatus(page)).toBeEmpty();
  await expect(dialog(page).locator('.search-body')).toHaveCSS('height', '0px');
  await expect.poll(() => mockApi.searchRequests.length).toBe(0);
  await input(page).fill('여행');
  await expect(searchStatus(page)).toHaveText("'여행'에 맞는 링크가 없어요");
  await back(page).click();
  await expect(opener(page)).toBeFocused();
  await expect(opener(page)).toHaveCSS('outline-style', 'none');
  await expect(title(page)).toHaveValue('작성 중인 제목');
  await expect(folderButton).toHaveAccessibleName('폴더, 여행');
  await expect(memo).toHaveValue('작성 중인 메모');
  await expect(action).toHaveValue('작성 중인 액션');

  await dialog(page).getByRole('button', { name: '메이트 설정' }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(opener(page)).toBeFocused();
  await expect(opener(page)).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveValue('');
  await input(page).press('Escape');
  await expect(opener(page)).toBeFocused();
  await expect(action).toHaveValue('작성 중인 액션');

  await openCursorLink(page);
  await expect(title(page)).toHaveValue('Winter camping checklist');
  await expect(header.getByRole('button')).toHaveCount(0);
  await opener(page).click();
  await expect(input(page)).toBeFocused();
  await opener(page).click();
  await expect(opener(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(title(page)).toHaveValue('Winter camping checklist');
  await expect(opener(page)).toBeFocused();
});

test('opens search on manage roots, preserves picker scroll, and returns to manage leaves', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const folders = Array.from({ length: 16 }, (_, index) => ({
    ...folder,
    id: index + 4,
    name: `여행 ${index + 1}`,
  }));
  const single = `${mockOrigin}/fixture/page/manage-search`;
  mockApi.indexDatasets.set('A', {
    folders,
    links: [
      ...folders.map(({ id, name }) => ({ ...storedLink(id, fixture, id), folderName: name })),
      storedLink(30, single, folder.id),
    ],
  });
  await signIn(context, extensionId);
  await visit(page);
  await expect(page.locator('.saved-liner, .saved-preview')).toBeVisible();
  await mate(page).click();
  await expect(dialog(page)).toHaveAccessibleName(/유사한 링크가 16개/);
  const scroll = dialog(page).locator('.mate-bubble-scroll');
  const scrollTop = () => scroll.evaluate((element) => element.scrollTop);
  const pickerBox = (await scroll.boundingBox())!;
  await page.mouse.move(pickerBox.x + pickerBox.width / 2, pickerBox.y + pickerBox.height / 2);
  await page.mouse.wheel(0, 125);
  await expect.poll(scrollTop).toBe(125);
  const openerBox = (await opener(page).boundingBox())!;
  await page.mouse.click(openerBox.x + openerBox.width / 2, openerBox.y + openerBox.height / 2);
  await expect(input(page)).toBeFocused();
  await input(page).press('Escape');
  await expect(opener(page)).toBeFocused();
  expect(await scrollTop()).toBe(125);
  await visit(page, single);
  await expect(page.locator('.saved-liner, .saved-preview')).toBeVisible();
  await mate(page).click();
  const launchAlink = dialog(page).getByRole('button', { name: 'ALink에서 열기' });
  await expect(launchAlink).toBeVisible();
  const header = dialog(page).locator('.manage-header');
  await expect(header.getByRole('button', { name: '링크 검색' })).toHaveCount(0);
  await expect(header.getByRole('button', { name: 'ALink에서 열기' })).toBeVisible();
  await opener(page).click();
  await back(page).click();
  await expect(launchAlink).toBeVisible();
  await expect(opener(page)).toBeFocused();
  for (const name of ['저장된 링크 정보', '액션', '메모', '링크 삭제']) {
    const row = dialog(page).getByRole('button', { name: new RegExp(`^${name}(?: |$)`) });
    await row.click();
    await expect(back(page)).toBeVisible();
    await expect(header.getByRole('button', { name: '링크 검색' })).toHaveCount(0);
    await expect(opener(page)).toBeVisible();
    if (name === '액션' || name === '메모') {
      await command(page);
      await expect(input(page)).toBeFocused();
      await input(page).press('Escape');
      await expect(dialog(page)).toHaveAccessibleName(name);
      await expect(opener(page)).toHaveAttribute('aria-pressed', 'false');
    }
    await back(page).click();
  }
});

test('dispatches the registered search command through each bubble state', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const article = new URL('/fixture/links/article', mockOrigin);
  article.hostname = '127.0.0.1';
  mockApi.indexDatasets.set('A', { links: [storedLink(1, article.href)], folders: [] });
  await visit(page);
  await command(page);
  await expect(login(page)).toBeVisible();
  await expect(opener(page)).toHaveCount(0);
  await expect(input(page)).toHaveCount(0);

  await signIn(context, extensionId);
  await visit(page);
  const outside = page.getByRole('textbox', { name: 'Text' });
  await outside.focus();
  await command(page);
  await expect(input(page)).toBeFocused();
  await input(page).press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(outside).toBeFocused();

  await command(page);
  await expect(input(page)).toBeFocused();
  await input(page).fill('유지');
  await back(page).focus();
  await command(page);
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveValue('유지');
  await back(page).click();
  await expect(title(page)).toHaveValue('Entry fixture');
  await command(page);
  await expect(input(page)).toBeFocused();
  await command(page, 'save-page');
  await expect(dialog(page)).toHaveCount(0);

  await openCursorLink(page);
  const confirmation = page.getByRole('alertdialog');
  await expect(confirmation).toBeVisible();
  await expect(
    confirmation.locator('.mate-bubble-scroll').getByRole('button', { name: '링크 검색' }),
  ).toHaveCount(0);
  await command(page);
  await expect(input(page)).toBeFocused();
  await expect(confirmation).toHaveCount(0);
  await input(page).press('Escape');
  await expect(dialog(page)).toHaveCount(0);

  const box = (await mate(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 50, box.y, { steps: 4 });
  await expect(stage(page)).toHaveAttribute('data-state', 'dragging');
  await command(page);
  await expect(dialog(page)).toHaveCount(0);
  await page.mouse.up();
});

test('offers search on a page the mate cannot save', async ({ page, context, extensionId }) => {
  await signIn(context, extensionId);
  const settings = await context.newPage();
  await settings.goto(`chrome://extensions/?id=${extensionId}`);
  const fileAccess = settings.locator('#allow-on-file-urls');
  if (
    !(await (await worker(context)).evaluate(() => chrome.extension.isAllowedFileSchemeAccess()))
  ) {
    await fileAccess.getByRole('button', { name: 'Allow access to file URLs' }).click();
  }
  const directory = await mkdtemp(resolve('output/search-file-'));
  const path = resolve(directory, 'fixture.html');
  await writeFile(path, '<!doctype html><title>Search fixture</title>');
  await visit(page, pathToFileURL(path).href);
  await mate(page).click();
  await expect(dialog(page)).toHaveAccessibleName('이 페이지는 저장할 수 없어요');
  await expect(dialog(page).locator('.cannot-save-panel')).toHaveCSS('height', '64px');
  await expect(
    dialog(page).locator('.cannot-save-panel').getByRole('button', { name: '링크 검색' }),
  ).toHaveCount(0);
  await expect(dialog(page).getByRole('button', { name: '이 사이트에서 숨기기' })).toHaveCount(0);
  await opener(page).click();
  await expect(input(page)).toBeFocused();
  await back(page).click();
  await expect(opener(page)).toBeFocused();
  await expect(dialog(page)).toHaveAccessibleName('이 페이지는 저장할 수 없어요');
});

test('keeps input and composition events inside the search and restores page shortcuts', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.searchPages.set('한글', [
    { contents: [result(1, '한글 문서')], hasNext: false, nextCursor: null },
  ]);
  await signIn(context, extensionId);
  await visit(page);
  await page.evaluate(() => {
    for (const type of [
      'keydown',
      'keyup',
      'keypress',
      'beforeinput',
      'input',
      'compositionstart',
      'compositionupdate',
      'compositionend',
    ]) {
      document.addEventListener(type, (event) => {
        document.body.dataset.searchEvents = `${document.body.dataset.searchEvents ?? ''}${event.type} `;
      });
    }
  });
  await command(page);
  await expect(input(page)).toBeFocused();
  await input(page).fill('   ');
  await expect(clear(page)).toBeVisible();
  await expect(options(page)).toHaveCount(0);
  await clear(page).click();
  await expect(input(page)).toBeFocused();
  const ime = await context.newCDPSession(page);
  await ime.send('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 });
  await expect(input(page)).toHaveValue('한');
  await input(page).dispatchEvent('keydown', {
    key: 'ArrowDown',
    isComposing: true,
    bubbles: true,
    composed: true,
  });
  await input(page).dispatchEvent('keydown', {
    key: 'ArrowUp',
    isComposing: true,
    bubbles: true,
    composed: true,
  });
  await input(page).dispatchEvent('keydown', {
    key: 'Enter',
    isComposing: true,
    bubbles: true,
    composed: true,
  });
  await expect(input(page)).not.toHaveAttribute('aria-activedescendant');
  expect(mockApi.searchRequests).toEqual([]);
  await ime.send('Input.insertText', { text: '한글' });
  await expect(options(page)).toHaveAccessibleName('한글 문서');
  expect(mockApi.searchRequests.map(({ query }) => query.query)).toEqual(['한글']);
  await ime.send('Input.imeSetComposition', { text: '가', selectionStart: 1, selectionEnd: 1 });
  await input(page).dispatchEvent('keydown', {
    key: 'ArrowDown',
    isComposing: true,
    bubbles: true,
    composed: true,
  });
  await input(page).dispatchEvent('keydown', {
    key: 'Enter',
    isComposing: true,
    bubbles: true,
    composed: true,
  });
  await expect(input(page)).not.toHaveAttribute('aria-activedescendant');
  await expect(page.locator('body')).not.toHaveAttribute('data-search-events');
  await ime.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
  await input(page).press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Text' }).press('KeyK');
  await expect(page.locator('body')).toHaveAttribute('data-keydown', 'k:false');
  await expect(page.locator('body')).toHaveAttribute('data-search-events', /keydown/);
  await ime.detach();
});

test('paginates in place and retries a failed next page without a failure announcement', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const cursor = 'A'.repeat(496) + '+/8=';
  const more = Promise.withResolvers<void>();
  let failed = false;
  mockApi.searchBehavior.beforeResponse = async (url) => {
    if (!url.searchParams.has('cursor')) return;
    if (!failed) {
      failed = true;
      await more.promise;
      return 500;
    }
  };
  mockApi.searchPages.set('page', [
    {
      contents: Array.from({ length: 10 }, (_, index) => result(index + 1, `Page ${index + 1}`)),
      hasNext: true,
      nextCursor: cursor,
    },
    { cursor, contents: [result(11, 'Page 11')], hasNext: false, nextCursor: null },
  ]);
  try {
    await signIn(context, extensionId);
    await visit(page);
    await command(page);
    await input(page).fill('page');
    await expect(options(page)).toHaveCount(10);
    await expect(searchStatus(page)).toHaveText('링크 10개 이상을 찾았어요');
    await input(page).press('Tab');
    await expect(clear(page)).toBeFocused();
    for (const target of [
      opener(page),
      dialog(page).getByRole('button', { name: '메이트 설정' }),
      dialog(page).getByRole('button', { name: '이 사이트에서 숨기기' }),
      back(page),
    ]) {
      await page.keyboard.press('Tab');
      await expect(target).toBeFocused();
    }
    await expect(back(page)).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Tab');
    await expect(input(page)).toBeFocused();

    for (let index = 0; index < 10; index++) await input(page).press('ArrowDown');
    await expect(options(page).nth(9)).toHaveAttribute('aria-selected', 'true');
    await expect(options(page).nth(9)).toBeInViewport();
    await expect(input(page)).toBeFocused();
    await dialog(page)
      .locator('.search-body')
      .evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
    await expect(dialog(page).locator('.search-more')).toBeVisible();
    await expect(searchStatus(page)).toHaveText('더 불러오는 중…');
    more.resolve();
    await expect(dialog(page).locator('.search-more')).toHaveCount(0);
    await expect(searchStatus(page)).toBeEmpty();
    await expect(options(page)).toHaveCount(10);
    await input(page).press('ArrowDown');
    await expect(options(page)).toHaveCount(11);
    await expect(options(page).nth(10)).toHaveAttribute('aria-selected', 'true');
    await expect(searchStatus(page)).toHaveText('링크 11개를 찾았어요');
    await input(page).press('ArrowDown');
    expect(mockApi.searchRequests.map(({ query }) => query)).toEqual([
      { query: 'page', orderKey: 'similarity', size: '10' },
      ...Array.from({ length: 2 }, () => ({
        query: 'page',
        orderKey: 'similarity',
        size: '10',
        cursor,
      })),
    ]);
  } finally {
    more.resolve();
  }
});

test('opens the saved detail URL once beside the sender by click and keyboard', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const neighbor = await context.newPage();
  await neighbor.goto(`${mockOrigin}/fixture/page/neighbor`);
  const wrongUrl = `${mockOrigin}/fixture/links/list-url`;
  mockApi.indexDatasets.set('A', { links: [storedLink(1, destination)], folders: [] });
  mockApi.searchPages.set('page', [
    {
      contents: [result(2, 'Missing result'), result(1, 'Saved result', wrongUrl)],
      hasNext: false,
      nextCursor: null,
    },
  ]);
  await signIn(context, extensionId);
  await visit(page);
  await command(page);
  await input(page).fill('page');
  const initialPages = context.pages();
  await options(page).first().click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(stage(page).locator('[data-mate-head]')).toHaveCSS('background-image', /error/);
  expect(context.pages()).toEqual(initialPages);

  for (const method of ['click', 'keyboard']) {
    await page.bringToFront();
    await command(page);
    await input(page).fill('page');
    const second = options(page).nth(1);
    await expect(second).toBeVisible();
    const opened = context.waitForEvent('page');
    if (method === 'click') {
      await second.evaluate((element: HTMLElement) => {
        element.click();
        element.click();
      });
    } else {
      await input(page).press('ArrowDown');
      await expect(options(page).first()).toHaveCSS('outline-style', 'solid');
      await second.hover();
      await expect(options(page).first()).toHaveAttribute('aria-selected', 'false');
      await expect(second).toHaveAttribute('aria-selected', 'true');
      await expect(second).toHaveCSS('outline-style', 'none');
      await input(page).press('Enter');
    }
    const newTab = await opened;
    await expect(newTab).toHaveURL(destination);
    await expect(dialog(page)).toHaveCount(0);
    expect(context.pages()).toHaveLength(initialPages.length + 1);
    const tabs = await (
      await worker(context)
    ).evaluate(() => chrome.tabs.query({ currentWindow: true }));
    const sender = tabs.find(({ url }) => url === fixture)!;
    expect(tabs.find(({ url }) => url === destination)).toMatchObject({
      index: sender.index + 1,
      openerTabId: sender.id,
    });
    await newTab.close();
  }
  expect(mockApi.manageRequests.filter(({ path }) => path === '/api/links/1')).toHaveLength(2);
});

test('reopens with fresh results after a background save and after editing the saved link', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [], folders: [folder] });
  const response = Promise.withResolvers<void>();
  mockApi.saveBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links' ? response.promise : Promise.resolve();
  mockApi.searchBehavior.beforeResponse = async () => {
    const link = mockApi.indexDatasets.get('A')?.links[0];
    if (link?.detail?.title) {
      mockApi.searchPages.set('test', [
        {
          contents: [
            {
              ...result(link.id, link.detail.title, link.url),
              folderName: link.detail.folderName ?? link.folderName,
            },
          ],
          hasNext: false,
          nextCursor: null,
        },
      ]);
    }
  };
  try {
    await signIn(context, extensionId);
    await visit(page);
    await mate(page).click();
    await title(page).fill('test link');
    await expect(save(page)).toBeEnabled();
    await save(page).click();
    await expect(stage(page)).toHaveAttribute('data-state', 'saving');
    await opener(page).click();
    await input(page).fill('test');
    await expect(searchStatus(page)).toHaveText("'test'에 맞는 링크가 없어요");
    response.resolve();
    await expect(dialog(page)).toHaveCount(0);
    await command(page);
    await input(page).fill('test');
    await expect(options(page)).toHaveAccessibleName('test link');

    await back(page).click();
    await dialog(page)
      .getByRole('button', { name: /^저장된 링크 정보/ })
      .click();
    await title(page).fill('test edited');
    const folderButton = dialog(page).getByRole('button', { name: /^폴더,/ });
    await folderButton.click();
    await dialog(page).getByRole('option', { name: folder.name }).click();
    await save(page).click();
    await expect
      .poll(() => mockApi.indexDatasets.get('A')?.links[0]?.detail?.title)
      .toBe('test edited');
    await command(page);
    await input(page).fill('test');
    await expect(options(page)).toHaveAccessibleName('test edited');
    await expect(options(page)).toHaveAccessibleDescription(/여행/);
  } finally {
    response.resolve();
  }
});

test('keeps the search keyword and results when switching tabs and returning', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [storedLink(2, fixture)], folders: [] });
  mockApi.searchPages.set('여행', [
    { contents: [result(1, '여행 계획')], hasNext: false, nextCursor: null },
  ]);
  await signIn(context, extensionId);
  const other = await context.newPage();
  await visit(page);
  await expect(mate(page)).toHaveAccessibleDescription('저장됨, 미분류');
  await command(page);
  await input(page).fill('여행');
  await expect(options(page)).toHaveAccessibleName('여행 계획');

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

  await other.bringToFront();
  await setHidden(true);
  await page.bringToFront();
  await setHidden(false);

  await expect(input(page)).toHaveValue('여행');
  await expect(options(page)).toHaveAccessibleName('여행 계획');
});

test('discards search after outside, mate, navigation and fullscreen dismissal', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(context, extensionId);
  await visit(page);
  for (const dismiss of [
    () => page.getByRole('textbox', { name: 'Text' }).click(),
    () => mate(page).click(),
    () => page.evaluate(() => history.pushState({}, '', '?next=1')),
    () => page.locator('main').evaluate((element) => element.requestFullscreen()),
  ]) {
    await command(page);
    await input(page).fill('버릴 검색어');
    await dismiss();
    await expect(dialog(page)).toHaveCount(0);
    await page.evaluate(async () => {
      if (document.fullscreenElement) await document.exitFullscreen();
    });
    await mate(page).click();
    await expect(opener(page)).toBeVisible();
    await expect(input(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
  }
});

test('shows login on session expiry and does not reuse the previous account results', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [storedLink(1, fixture, folder.id)], folders: [folder] });
  mockApi.indexDatasets.set('B', { links: [storedLink(2, fixture)], folders: [] });
  mockApi.searchPages.set('account', [
    { contents: [result(1, 'First account')], hasNext: false, nextCursor: null },
  ]);
  await signIn(context, extensionId);
  await visit(page);
  await expect(mate(page)).toHaveAccessibleDescription('저장됨, 여행');
  await command(page);
  await input(page).fill('account');
  await expect(options(page)).toHaveAccessibleName('First account');
  mockApi.behavior.refresh = 'expired';
  mockApi.searchBehavior.beforeResponse = async () => 401;
  await input(page).fill('expired');
  await expect(login(page)).toBeVisible();
  await expect(input(page)).toHaveCount(0);
  await expect(options(page)).toHaveCount(0);

  mockApi.behavior.refresh = 'ok';
  mockApi.searchBehavior.beforeResponse = undefined;
  mockApi.searchPages.set('account', [
    { contents: [result(2, 'Second account')], hasNext: false, nextCursor: null },
  ]);
  await signIn(context, extensionId, 'B');
  await visit(page);
  await expect(mate(page)).toHaveAccessibleDescription('저장됨, 미분류');
  await command(page);
  await expect(input(page)).toHaveValue('');
  await input(page).fill('account');
  await expect(options(page)).toHaveAccessibleName('Second account');
});

test('holds the input in place at all four edges in wide and narrow windows', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.searchPages.set('match', [
    { contents: [result(1, 'match')], nextCursor: null, hasNext: false },
  ]);
  mockApi.searchBehavior.beforeResponse = async (url) =>
    url.searchParams.get('query') === 'failure' ? 500 : undefined;
  await signIn(context, extensionId);
  await visit(page);
  const service = await worker(context);
  for (const [size, width, height] of [
    [32, 900, 700],
    [64, 390, 560],
  ] as const) {
    await page.setViewportSize({ width, height });
    await service.evaluate((size) => chrome.storage.sync.set({ 'settings.mate.size': size }), size);
    await expect(mate(page)).toHaveCSS('width', `${size}px`);
    for (const edge of ['left', 'right', 'top', 'bottom'] as const) {
      const position = {
        edge,
        anchor: edge === 'right' ? 'end' : 'start',
        px: 96,
        v: 1,
      } satisfies MatePosition;
      await service.evaluate(
        (position) => chrome.storage.local.set({ 'mate.position': position }),
        position,
      );
      await expect
        .poll(() =>
          stage(page).evaluate((element, edge) => {
            const rect = element.getBoundingClientRect();
            if (edge === 'left') return rect.left;
            if (edge === 'right') return innerWidth - rect.right;
            if (edge === 'top') return rect.top;
            return innerHeight - rect.bottom;
          }, edge),
        )
        .toBe(8);
      await mate(page).click();
      await expect(dialog(page)).toHaveAttribute('data-side', edge);
      await opener(page).click();
      await expect(input(page)).toBeFocused();
      const initial = (await input(page).boundingBox())!;
      const initialHeight = (await dialog(page).boundingBox())!.height;
      if (edge === 'bottom') expect(initialHeight).toBeGreaterThan(200);
      await input(page).fill('match');
      await expect(options(page)).toHaveAccessibleName('match');
      const expanded = (await dialog(page).boundingBox())!;
      const body = (await mate(page).boundingBox())!;
      expect(await input(page).boundingBox()).toEqual(initial);
      expect(expanded.height).toBeGreaterThanOrEqual(initialHeight);
      expect(expanded.height).toBeLessThanOrEqual(480);
      await expect(dialog(page)).toBeInViewport({ ratio: 1 });
      expect(
        expanded.x >= body.x + body.width ||
          body.x >= expanded.x + expanded.width ||
          expanded.y >= body.y + body.height ||
          body.y >= expanded.y + expanded.height,
      ).toBe(true);
      await input(page).fill('empty');
      await expect(searchStatus(page)).toHaveText("'empty'에 맞는 링크가 없어요");
      expect(await dialog(page).boundingBox()).toEqual(expanded);
      await input(page).fill('failure');
      await expect(searchStatus(page)).toHaveText('링크를 불러오지 못했어요');
      expect(await dialog(page).boundingBox()).toEqual(expanded);
      expect(await input(page).boundingBox()).toEqual(initial);
      await input(page).dispatchEvent('compositionstart', { bubbles: true, composed: true });
      expect(await input(page).boundingBox()).toEqual(initial);
      await input(page).dispatchEvent('compositionend', { bubbles: true, composed: true });
      await back(page).click();
      await expect(opener(page)).toBeFocused();
      await expect(dialog(page)).toHaveAttribute('data-side', edge);
      await expect(dialog(page)).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0);
    }
  }
});

test('uses readable search colors and retains one active option in each theme and accent', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.searchPages.set('match', [
    { contents: [result(1, 'Match'), result(2, 'Second match')], nextCursor: null, hasNext: false },
  ]);
  await signIn(context, extensionId);
  await visit(page);
  const service = await worker(context);
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const [character, accent] of [
      ['a-gray', 'gray'],
      ['a-pink', 'pink'],
      ['a-blue', 'blue'],
    ] as const) {
      await service.evaluate(
        (character) => chrome.storage.sync.set({ 'settings.mate.character': character }),
        character,
      );
      await mate(page).click();
      const bubble = dialog(page);
      const root = bubble.locator('xpath=..');
      await expect(root).toHaveAttribute('data-theme', theme);
      await expect(root).toHaveAttribute('data-accent', accent);
      await expect(opener(page)).toHaveCSS('box-shadow', 'none');
      await opener(page).click();
      const field = input(page);
      const placeholder = await field.evaluate((el) => getComputedStyle(el, '::placeholder').color);
      expect(placeholder).toBe(await themeColor(field, '--muted-foreground'));
      await expect(field).toHaveCSS('outline-style', 'solid');
      await expect(field).toHaveCSS('box-shadow', 'none');
      const box = (await field.boundingBox())!;
      await page.mouse.move(box.x + 30, box.y + 76);
      await field.fill('match');
      await expect(options(page)).toHaveCount(2);
      await expect(bubble.locator('[aria-selected="true"]')).toHaveCount(0);
      await expect(options(page).first().locator('mark')).toBeVisible();
      await field.press('ArrowDown');
      await expect(options(page).first()).toHaveCSS(
        'border-top-color',
        await themeColor(field, '--ring'),
      );
      await expect(options(page).first()).toHaveCSS('box-shadow', 'none');
      await field.fill('empty');
      await expect(searchStatus(page)).toHaveText("'empty'에 맞는 링크가 없어요");
      await expect(searchStatus(page).locator('p')).toHaveCSS(
        'color',
        await themeColor(field, '--muted-foreground'),
      );
      await expect(bubble).toHaveCSS('box-shadow', 'none');
      await mate(page).click();
      await expect(bubble).toHaveCount(0);
    }
  }
});

test('keeps the accessible list and status in sync with typing, delayed results and retries', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const text = '앞에서부터 아주 긴 발췌를 보여주는 문장\n\n  끝에 있는 검색 단어와 이모지 😀';
  const start = text.indexOf('검색 단어');
  const emoji = text.indexOf('😀');
  const textResult = {
    ...result(1, `CAMP Camp ${'긴 제목 '.repeat(40)}`),
    folderName: '긴 폴더 이름 '.repeat(40),
    folderEmoji: '📂',
    contentSnippet: {
      text,
      highlights: [
        { start, end: start + 5 },
        { start: emoji, end: emoji + 1 },
      ],
    },
  };
  mockApi.searchPages.set('c', [
    { contents: [result(2, 'C camping')], hasNext: false, nextCursor: null },
  ]);
  mockApi.searchPages.set('camp', [{ contents: [textResult], hasNext: false, nextCursor: null }]);
  mockApi.searchPages.set('new', [
    { contents: [result(3, 'New match')], hasNext: false, nextCursor: null },
  ]);
  mockApi.searchPages.set('retry', [
    { contents: [result(4, 'Retry match')], hasNext: false, nextCursor: null },
  ]);
  const slow = Promise.withResolvers<void>();
  const old = Promise.withResolvers<void>();
  let fail = true;
  mockApi.searchBehavior.beforeResponse = async (url) => {
    const query = url.searchParams.get('query');
    if (query === 'camp new') await slow.promise;
    if (query === 'old') await old.promise;
    if (query === 'retry' && fail) return 500;
  };
  try {
    await signIn(context, extensionId);
    await visit(page);
    await mate(page).click();
    await opener(page).click();
    await input(page).fill('c');
    await expect(options(page)).toHaveAccessibleName('C camping');
    await input(page).pressSequentially('amp');
    await expect(options(page)).toHaveAccessibleName(textResult.title.trim());
    expect(mockApi.searchRequests.map(({ query }) => query.query)).toEqual(['c', 'camp']);
    expect(mockApi.searchRequests.at(-1)).toMatchObject({
      path: '/api/links',
      method: 'GET',
      requester: 'extension',
      hasBody: false,
    });
    expect(mockApi.searchRequests.at(-1)?.query).toEqual({
      query: 'camp',
      orderKey: 'similarity',
      size: '10',
    });
    await expect(options(page).locator('.search-title mark')).toHaveText(['CAMP', 'Camp']);
    await expect(options(page).locator('.search-snippet mark')).toHaveText(['검색 단어']);
    await expect(options(page).locator('.search-snippet')).toHaveText(/^…\S.*검색 단어/);
    for (const selector of ['.search-title', '.search-folder', '.search-snippet']) {
      await expect(options(page).locator(selector)).toHaveCSS('text-overflow', 'ellipsis');
      await expect(options(page).locator(selector)).toHaveCSS('white-space', 'nowrap');
    }
    await expect(options(page)).toHaveCSS('height', '74px');
    await expect(options(page)).toHaveAccessibleDescription(/검색 단어/);
    await expect(searchStatus(page)).toHaveText('링크 1개를 찾았어요');
    const list = dialog(page).getByRole('listbox');
    await expect(input(page)).toHaveAttribute('aria-controls', (await list.getAttribute('id'))!);
    await expect(list.locator(':scope > *')).toHaveCount(1);
    await input(page).press('ArrowDown');
    await expect(options(page)).toHaveAttribute('aria-selected', 'true');
    await expect(input(page)).toHaveAttribute(
      'aria-activedescendant',
      (await options(page).getAttribute('id'))!,
    );
    await input(page).press('ArrowUp');
    await expect(options(page)).toHaveAttribute('aria-selected', 'false');
    await input(page).press('Enter');
    await expect(input(page)).toBeFocused();

    await input(page).fill('camp new');
    await input(page).press('Enter');
    await expect(dialog(page).locator('.search-leading')).toHaveClass(/save-spinner/);
    await expect(options(page).locator('.search-title mark')).toHaveText(['CAMP', 'Camp']);
    await expect(searchStatus(page)).toHaveText('검색 중…');
    slow.resolve();
    await expect(searchStatus(page)).toHaveText("'camp new'에 맞는 링크가 없어요");
    await expect(dialog(page).getByRole('button', { name: '다시 시도' })).toHaveCount(0);

    await input(page).fill('old');
    await expect.poll(() => mockApi.searchRequests.at(-1)?.query.query).toBe('old');
    await expect(searchStatus(page)).not.toHaveText("'old'에 맞는 링크가 없어요");
    await input(page).fill('new');
    await expect(options(page)).toHaveAccessibleName('New match');
    old.resolve();
    await expect(options(page)).toHaveAccessibleName('New match');

    await input(page).fill('retry');
    await expect(searchStatus(page)).toHaveText('링크를 불러오지 못했어요');
    await expect(options(page)).toHaveCount(0);
    fail = false;
    await input(page).press('Enter');
    await expect(options(page)).toHaveAccessibleName('Retry match');
    await clear(page).click();
    await expect(input(page)).toBeFocused();
    await expect(input(page)).toHaveValue('');
    await expect(searchStatus(page)).toBeEmpty();
    await expect(options(page)).toHaveCount(0);
    await input(page).pressSequentially('a'.repeat(201));
    await expect(input(page)).toHaveValue('a'.repeat(200));
  } finally {
    slow.resolve();
    old.resolve();
  }
});
