import type { BrowserContext, Page } from '@playwright/test';
import { expect, mate, mockOrigin, test, worker } from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

test.use({ trace: 'off' });

const savedUrl = `${mockOrigin}/fixture/links/article?source=saved#section`;
const pageUrl = `${mockOrigin}/fixture/page/search?source=visited#anchor`;
const cursor = 'A'.repeat(496) + '+/8=';

async function signIn(context: BrowserContext, extensionId: string) {
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.getByRole('button', { name: '지금 갱신' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  await auth.close();
}

async function contentWorld(page: Page, extensionId: string) {
  const client = await page.context().newCDPSession(page);
  let contextId: number | undefined;
  client.on('Runtime.executionContextCreated', ({ context }) => {
    if (context.origin === `chrome-extension://${extensionId}`) contextId = context.id;
  });
  await client.send('Runtime.enable');
  await page.goto(pageUrl);
  await expect(mate(page)).toBeVisible();
  expect(contextId).toBeDefined();

  async function evaluate(expression: string) {
    const { result, exceptionDetails } = await client.send('Runtime.evaluate', {
      contextId,
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.text);
    return result.value;
  }
  return {
    evaluate,
    send: (message: object) => evaluate(`chrome.runtime.sendMessage(${JSON.stringify(message)})`),
  };
}

test('sends the trimmed keyword and encoded cursor without page information', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  const query = '캠핑';
  const first = { id: 1, title: '겨울 캠핑', url: savedUrl, folderName: '여행', folderEmoji: '📂' };
  mockApi.searchPages.set(query, [
    { contents: [first], hasNext: true, nextCursor: cursor },
    { cursor, contents: [], hasNext: false, nextCursor: null },
  ]);
  await signIn(context, extensionId);
  const { send } = await contentWorld(page, extensionId);
  expect(mockApi.searchRequests).toEqual([]);

  const extra = { url: page.url(), title: await page.title() };
  for (const invalid of [
    { query: '   ' },
    { query: '가'.repeat(201) },
    { query: '캠\n핑' },
    { query: '캠\u0000핑' },
    { query, cursor: 'A'.repeat(2049) },
  ]) {
    expect(await send({ type: 'search/links', ...invalid, ...extra })).toEqual({
      status: 'failed',
    });
  }
  expect(mockApi.searchRequests).toEqual([]);

  expect(await send({ type: 'search/links', query: ` ${query} `, ...extra })).toEqual({
    status: 'ready',
    links: [
      {
        linkId: first.id,
        title: first.title,
        url: first.url,
        folderName: first.folderName,
        folderEmoji: first.folderEmoji,
        snippet: null,
      },
    ],
    hasNext: true,
    nextCursor: cursor,
  });
  expect(await send({ type: 'search/links', query, cursor, ...extra })).toEqual({
    status: 'ready',
    links: [],
    hasNext: false,
    nextCursor: null,
  });
  expect(
    mockApi.searchRequests.map(({ path, method, requester, query, hasBody }) => ({
      path,
      method,
      requester,
      query,
      hasBody,
    })),
  ).toEqual([
    {
      path: '/api/links',
      method: 'GET',
      requester: 'extension',
      query: { query, orderKey: 'similarity', size: '10' },
      hasBody: false,
    },
    {
      path: '/api/links',
      method: 'GET',
      requester: 'extension',
      query: { query, orderKey: 'similarity', size: '10', cursor },
      hasBody: false,
    },
  ]);
});

test('opens only the member detail URL in the tab next to the sender', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  const link = {
    id: 7,
    url: savedUrl,
    folderId: null,
    folderName: null,
    folderEmoji: null,
    createdAt: '2026-01-01T00:00:00Z',
    actionCounts: { open: 0 },
  };
  mockApi.indexDatasets.set('A', {
    folders: [],
    links: [link, { ...link, id: 8, publicOnly: true }],
  });
  await signIn(context, extensionId);
  const { send } = await contentWorld(page, extensionId);
  const neighbor = await context.newPage();
  await neighbor.goto(`${mockOrigin}/fixture/page/neighbor`);
  const initialPages = context.pages();
  mockApi.manageRequests.length = 0;

  expect(await send({ type: 'search/open-link', linkId: 0 })).toEqual({ status: 'failed' });
  expect(mockApi.manageRequests).toEqual([]);
  for (const linkId of [8, 9]) {
    expect(await send({ type: 'search/open-link', linkId })).toEqual({ status: 'failed' });
  }
  expect(context.pages()).toEqual(initialPages);

  const opened = context.waitForEvent('page');
  expect(await send({ type: 'search/open-link', linkId: 7, url: pageUrl })).toEqual({
    status: 'opened',
  });
  await expect(await opened).toHaveURL(savedUrl);
  const tabs = await (
    await worker(context)
  ).evaluate(() => chrome.tabs.query({ currentWindow: true }));
  const sender = tabs.find(({ url }) => url === pageUrl)!;
  const destination = tabs.find(({ url }) => url === savedUrl)!;
  expect(destination).toMatchObject({
    index: sender.index + 1,
    openerTabId: sender.id,
    windowId: sender.windowId,
  });
  expect(
    mockApi.manageRequests.map(({ method, path, query, body }) => ({ method, path, query, body })),
  ).toEqual(
    [8, 9, 7].map((id) => ({
      method: 'GET',
      path: `/api/links/${id}`,
      query: {},
      body: undefined,
    })),
  );
});

test('registers the shortcut and falls back to the toolbar popup when the mate is hidden', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  const inspector = await context.newPage();
  await inspector.goto(`chrome-extension://${extensionId}/options.html`);
  const { evaluate } = await contentWorld(page, extensionId);
  await page.bringToFront();
  await evaluate(`
    globalThis.searchEntries = [];
    chrome.runtime.onMessage.addListener((message, sender) => {
      if (message?.type === 'search/entry') searchEntries.push({ message, senderId: sender.id, senderHasTab: !!sender.tab });
    }); void 0
  `);
  const service = await worker(context);
  expect(await service.evaluate(() => chrome.commands.getAll())).toContainEqual({
    name: 'search-links',
    description: '링크 검색',
    shortcut: process.platform === 'darwin' ? '⌥⇧F' : 'Alt+Shift+F',
  });
  await service.evaluate(() => chrome.storage.sync.set({ 'settings.mate.visible': false }));
  await expect(mate(page)).toHaveCount(0);

  await service.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const command = chrome.commands.onCommand as typeof chrome.commands.onCommand & {
      dispatch(command: string, target: typeof tab): void;
    };
    command.dispatch('search-links', tab);
  });
  await expect
    .poll(() => evaluate('searchEntries'))
    .toEqual([{ message: { type: 'search/entry' }, senderId: extensionId, senderHasTab: false }]);
  await expect
    .poll(() =>
      service.evaluate(
        async () => (await chrome.storage.session.get('search.popupEntry'))['search.popupEntry'],
      ),
    )
    .toEqual(expect.any(Number));
  await expect
    .poll(() => inspector.evaluate(() => chrome.extension.getViews({ type: 'popup' }).length))
    .toBe(1);
  expect(mockApi.searchRequests).toEqual([]);
});
