import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, type BrowserContext, type Page, type Request } from '@playwright/test';
import type { UrlIndexResult } from '../../src/features/url-index/messages';
import { expect, test as extensionTest } from './extension';
import { fixedExtensionId, mockOrigin, startMockApi } from './support/mock-api';

declare const chrome: typeof import('wxt/browser').browser;

type MockApi = Awaited<ReturnType<typeof startMockApi>>;
const test = extensionTest.extend<{ mockApi: MockApi }>({
  mockApi: async ({ build }, use) => {
    if (build !== 'e2e') throw new Error('The URL index mock requires the e2e build');
    const api = await startMockApi();
    try {
      await use(api);
    } finally {
      await api.close();
    }
  },
});

test.use({ trace: 'off' });

const origin = `chrome-extension://${fixedExtensionId}`;
const devUrl = `${origin}/dev-auth.html`;
const linkUrl = (id: number) => `${mockOrigin}/fixture/page/${id}`;
const minute = 60_000;
const interval = 5 * minute;
const createdAt = '2026-01-01T00:00:00Z';
const link = (id: number, folderId: number | null = null, open = 0) => ({
  id,
  url: linkUrl(id),
  createdAt,
  folderId,
  folderName: null,
  folderEmoji: null,
  actionCounts: { open },
});
const folder = (id: number, isShared = false) => ({
  id,
  name: `Folder ${id}`,
  emoji: '📂',
  isShared,
});
const firstPages = (mock: MockApi) =>
  mock.indexRequests.filter(({ path, query }) => path === '/api/links' && !query.cursor);

function message<T = unknown>(page: Page, data: object): Promise<T> {
  return page.evaluate((message) => chrome.runtime.sendMessage(message), data);
}

function lookup(page: Page, url: string): Promise<UrlIndexResult> {
  return message(page, { type: 'url-index/lookup', url });
}

function refreshLink(page: Page, linkId: number) {
  return message(page, { type: 'dev/url-index-refresh-link', linkId });
}

async function signIn(page: Page, context: BrowserContext, account = 'A') {
  await page.goto(devUrl);
  await expect(page.getByRole('status')).toHaveText('로그인 안 됨');
  await switchAccount(page, context, account);
  await expect(page.getByRole('status')).toHaveText('로그인됨');
}

async function switchAccount(page: Page, context: BrowserContext, account: string) {
  const web = await context.newPage();
  await web.goto(`${mockOrigin}/fixture/login?account=${account}`);
  await message(page, { type: 'dev/auth-refresh' });
  await web.close();
}

async function advance(context: BrowserContext, milliseconds: number) {
  const worker = context.serviceWorkers()[0]!;
  await worker.evaluate((amount) => {
    const now = Date.now;
    Date.now = () => now() + amount;
  }, milliseconds);
}

async function stopWorker(context: BrowserContext, page: Page) {
  const client = await context.newCDPSession(page);
  await client.send('ServiceWorker.enable');
  await client.send('ServiceWorker.stopAllWorkers');
  await client.detach();
}

function gate() {
  return Promise.withResolvers<void>();
}

async function readIndexKeys(page: Page) {
  return page.evaluate(async () =>
    Object.keys(await chrome.storage.local.get(['urlIndex', 'urlIndexBuild', 'urlIndexCheck'])),
  );
}

async function tabLookup(context: BrowserContext, tab: Page, url: string) {
  const client = await context.newCDPSession(tab);
  const world = gate();
  let contextId: number | undefined;
  client.on('Runtime.executionContextCreated', ({ context }) => {
    if (context.origin === origin) {
      contextId = context.id;
      world.resolve();
    }
  });
  await client.send('Runtime.enable');
  await tab.goto(url);
  await world.promise;
  async function evaluate<T>(expression: string): Promise<T> {
    const { result, exceptionDetails } = await client.send('Runtime.evaluate', {
      contextId,
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.text);
    return result.value as T;
  }
  const lookupExpression = `chrome.runtime.sendMessage({ type: 'url-index/lookup', url: location.href })`;
  await evaluate(`
    globalThis.indexChanges = [];
    chrome.runtime.onMessage.addListener((message) => {
      if (message?.type === 'url-index/changed') {
        ${lookupExpression}.then((result) => indexChanges.push(result));
      }
    }); void 0`);
  return {
    lookup: () => evaluate<UrlIndexResult>(lookupExpression),
    changes: () => evaluate<UrlIndexResult[]>('indexChanges'),
  };
}

test('answers for private, shared, uncategorized, and unsaved links without requests on fresh page lookup', async ({
  mockApi,
  page,
  context,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [link(1, 1, 3), link(2), link(3, 2), link(4, 3), link(5, 201)],
    folders: Array.from({ length: 201 }, (_, i) => folder(i + 1, [1, 2, 201].includes(i + 1))),
  });
  await signIn(page, context);
  await expect
    .poll(() => lookup(page, linkUrl(1)))
    .toMatchObject({
      status: 'saved',
      primary: { folderId: 1, name: 'Folder 1', emoji: '📂', isShared: true },
      openActions: 3,
    });
  expect(await lookup(page, linkUrl(2))).toMatchObject({
    status: 'saved',
    primary: { folderId: null, name: null },
    openActions: 0,
  });
  expect(await lookup(page, linkUrl(3))).toMatchObject({
    status: 'saved',
    primary: { isShared: true },
  });
  expect(await lookup(page, linkUrl(4))).toMatchObject({
    status: 'saved',
    primary: { isShared: false },
  });
  expect(await lookup(page, linkUrl(5))).toMatchObject({
    status: 'saved',
    primary: { isShared: true },
  });
  expect(await lookup(page, linkUrl(99))).toEqual({ status: 'not-saved' });
  expect(mockApi.versionRequests).toHaveLength(2);
  expect(mockApi.indexRequests.map(({ path, query }) => [path, query])).toEqual([
    ['/api/links', { size: '200', orderKey: 'created_at', order: 'desc' }],
    ['/api/folders', { size: '200' }],
    ['/api/folders', { size: '200', cursor: '200' }],
  ]);

  const counts = [
    mockApi.indexRequests.length,
    mockApi.requests.length,
    mockApi.versionRequests.length,
  ];
  const opened = await context.newPage();
  const requests: string[] = [];
  opened.on('request', (request) => requests.push(request.url()));
  await opened.goto(`${linkUrl(1)}?utm_source=fixture`);
  expect(await lookup(page, opened.url())).toMatchObject({ status: 'saved' });
  for (const address of [linkUrl(2), linkUrl(3), linkUrl(1)]) {
    await opened.goto(address);
    expect(await lookup(page, opened.url())).toMatchObject({ status: 'saved' });
  }
  expect(requests.some((request) => new URL(request).pathname.startsWith('/api/'))).toBe(false);
  expect([
    mockApi.indexRequests.length,
    mockApi.requests.length,
    mockApi.versionRequests.length,
  ]).toEqual(counts);
});

test('answers unknown while signed out or building, then notifies a tab and the popup to look up again', async ({
  mockApi,
  page,
  context,
}) => {
  const response = gate();
  mockApi.indexDatasets.set('A', { links: [link(1)], folders: [] });
  mockApi.indexBehavior.beforeResponse = async () => response.promise;
  const popup = await context.newPage();
  await popup.goto(`${origin}/popup.html`);
  await page.goto(devUrl);
  await expect(page.getByRole('status')).toHaveText('로그인 안 됨');
  expect(await lookup(popup, linkUrl(1))).toEqual({ status: 'unknown' });
  const web = await context.newPage();
  const cdp = await context.newCDPSession(web);
  const isolated = gate();
  let world: number | undefined;
  cdp.on('Runtime.executionContextCreated', ({ context: execution }) => {
    if (execution.origin === origin) {
      world = execution.id;
      isolated.resolve();
    }
  });
  await cdp.send('Runtime.enable');
  await web.goto(linkUrl(1));
  await isolated.promise;
  await switchAccount(page, context, 'A');
  await expect.poll(() => firstPages(mockApi).length).toBe(1);

  const lookupInTab = `chrome.runtime.sendMessage({ type: 'url-index/lookup', url: location.href })`;
  const initial = await cdp.send('Runtime.evaluate', {
    contextId: world,
    expression: lookupInTab,
    awaitPromise: true,
    returnByValue: true,
  });
  expect(initial.result.value).toEqual({ status: 'unknown' });
  await cdp.send('Runtime.evaluate', {
    contextId: world,
    expression: `
    globalThis.lookupChange = new Promise((resolve) => {
      chrome.runtime.onMessage.addListener((message) => {
        if (message.type === 'url-index/changed') {
          ${lookupInTab}.then((result) => resolve({ message, result }));
        }
      });
    }); void 0`,
  });
  await popup.evaluate((url) => {
    const received = new Promise((resolve) => {
      chrome.runtime.onMessage.addListener((message) => {
        if (message?.type === 'url-index/changed') {
          void chrome.runtime
            .sendMessage({ type: 'url-index/lookup', url })
            .then((result) => resolve({ message, result }));
        }
      });
    });
    Object.assign(globalThis, { lookupChange: received });
  }, linkUrl(1));
  const parallel = await Promise.all([lookup(page, linkUrl(1)), lookup(popup, linkUrl(1))]);
  expect(parallel).toEqual([{ status: 'unknown' }, { status: 'unknown' }]);
  expect(firstPages(mockApi)).toHaveLength(1);
  expect(mockApi.versionRequests).toHaveLength(1);
  response.resolve();
  const changed = {
    message: { type: 'url-index/changed' },
    result: expect.objectContaining({ status: 'saved' }),
  };
  expect(
    (
      await cdp.send('Runtime.evaluate', {
        contextId: world,
        expression: 'lookupChange',
        awaitPromise: true,
        returnByValue: true,
      })
    ).result.value,
  ).toEqual(changed);
  expect(await popup.evaluate(() => Reflect.get(globalThis, 'lookupChange'))).toEqual(changed);
  await cdp.detach();
});

for (const count of [0, 1, 200, 201, 401]) {
  test(`builds the entire index for ${count} links`, async ({ mockApi, context, page }) => {
    mockApi.indexDatasets.set('A', {
      links: Array.from({ length: count }, (_, i) => link(count - i)),
      folders: [],
    });
    await signIn(page, context);
    const expected = count ? 'saved' : 'not-saved';
    await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: expected });
    expect(await lookup(page, linkUrl(count))).toMatchObject({ status: expected });
    expect(mockApi.indexRequests.filter(({ path }) => path === '/api/links')).toHaveLength(
      Math.max(1, Math.ceil(count / 200)),
    );
  });
}

test('retries a failed first build after one minute', async ({ mockApi, context, page }) => {
  mockApi.indexDatasets.set('A', { links: [link(1)], folders: [] });
  mockApi.indexBehavior.beforeResponse = async () => 500;
  await signIn(page, context);
  await expect
    .poll(() =>
      page.evaluate(async () => (await chrome.storage.local.get('urlIndexBuild')).urlIndexBuild),
    )
    .toMatchObject({ failed: true });
  expect(await lookup(page, linkUrl(1))).toEqual({ status: 'unknown' });
  mockApi.indexBehavior.beforeResponse = undefined;
  await advance(context, minute - 2_000);
  expect(await lookup(page, linkUrl(1))).toEqual({ status: 'unknown' });
  expect(firstPages(mockApi)).toHaveLength(1);
  await advance(context, 2_000);
  await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  expect(firstPages(mockApi)).toHaveLength(2);
});

test('keeps the entire old index during a failed refresh and reflects app changes on retry', async ({
  mockApi,
  context,
  page,
}) => {
  const links = [link(1), link(2, 1), link(3, 3)];
  const folders = [folder(1), folder(2), folder(3, true)];
  mockApi.indexDatasets.set('A', { links, folders });
  await signIn(page, context);
  await expect.poll(() => lookup(page, linkUrl(3))).toMatchObject({ status: 'saved' });
  const moved = link(2, 2);
  mockApi.indexDatasets.set('A', {
    links: [...Array.from({ length: 200 }, (_, i) => link(500 + i)), moved, link(4), link(5, 1)],
    folders: [{ ...folders[0]!, name: 'Renamed', emoji: '📌' }, folders[1]!],
  });
  expect(await lookup(page, linkUrl(4))).toEqual({ status: 'not-saved' });
  const response = gate();
  mockApi.indexBehavior.beforeResponse = async (url) => {
    if (url.pathname === '/api/links' && url.searchParams.has('cursor')) {
      await response.promise;
      return 500;
    }
  };
  await advance(context, interval);
  expect(await lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  await expect
    .poll(() => mockApi.indexRequests.some(({ query }) => query.cursor === '200'))
    .toBe(true);
  expect(await lookup(page, linkUrl(500))).toEqual({ status: 'not-saved' });
  response.resolve();
  await expect
    .poll(() =>
      page.evaluate(async () => (await chrome.storage.local.get('urlIndexBuild')).urlIndexBuild),
    )
    .toMatchObject({ failed: true });
  expect(await lookup(page, linkUrl(3))).toMatchObject({ status: 'saved' });
  expect(await lookup(page, linkUrl(500))).toEqual({ status: 'not-saved' });
  mockApi.indexBehavior.beforeResponse = undefined;
  await advance(context, 4 * minute);
  expect(await lookup(page, linkUrl(4))).toEqual({ status: 'not-saved' });
  expect(firstPages(mockApi)).toHaveLength(2);
  await advance(context, minute + 1_000);
  await expect.poll(() => lookup(page, linkUrl(4))).toMatchObject({ status: 'saved' });
  expect(await lookup(page, linkUrl(1))).toEqual({ status: 'not-saved' });
  expect(await lookup(page, linkUrl(2))).toMatchObject({ primary: { folderId: 2 } });
  expect(await lookup(page, linkUrl(3))).toEqual({ status: 'not-saved' });
  expect(await lookup(page, linkUrl(5))).toMatchObject({
    primary: { name: 'Renamed', emoji: '📌' },
  });
  expect(firstPages(mockApi)).toHaveLength(3);
});

test('restores a completed index after a worker restart without making API requests', async ({
  mockApi,
  context,
  page,
}) => {
  mockApi.indexDatasets.set('A', { links: [link(1)], folders: [] });
  await signIn(page, context);
  await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  const before = [
    mockApi.indexRequests.length,
    mockApi.requests.length,
    mockApi.versionRequests.length,
  ];
  await stopWorker(context, page);
  expect(await lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  expect([
    mockApi.indexRequests.length,
    mockApi.requests.length,
    mockApi.versionRequests.length,
  ]).toEqual(before);
});

test('checks once at five minutes and skips reloading an unchanged index even after hours', async ({
  mockApi,
  context,
  page,
}) => {
  mockApi.indexDatasets.set('A', { links: [link(1)], folders: [] });
  await signIn(page, context);
  await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  expect(mockApi.versionRequests).toHaveLength(2);
  await advance(context, interval - 5_000);
  const tab = await tabLookup(context, await context.newPage(), linkUrl(1));
  expect(await tab.lookup()).toMatchObject({ status: 'saved' });
  expect(mockApi.versionRequests).toHaveLength(2);
  await advance(context, 5_000);
  expect(mockApi.versionRequests).toHaveLength(2);
  const next = await tabLookup(
    context,
    await context.newPage(),
    `${linkUrl(1)}?utm_source=fixture`,
  );
  expect(await next.lookup()).toMatchObject({ status: 'saved' });
  await expect.poll(() => mockApi.versionRequests.length).toBe(3);
  for (const { url, method, hasBody } of mockApi.versionRequests) {
    expect(url).toBe(`${mockOrigin}/api/links/version`);
    expect(method).toBe('GET');
    expect(hasBody).toBe(false);
  }
  await advance(context, 25 * minute);
  expect(mockApi.versionRequests).toHaveLength(3);
  expect(firstPages(mockApi)).toHaveLength(1);
  expect(await next.lookup()).toMatchObject({ status: 'saved' });
  await expect.poll(() => mockApi.versionRequests.length).toBe(4);
  await advance(context, 150 * minute);
  expect(mockApi.versionRequests).toHaveLength(4);
  expect(await next.lookup()).toMatchObject({ status: 'saved' });
  await expect.poll(() => mockApi.versionRequests.length).toBe(5);
  expect(firstPages(mockApi)).toHaveLength(1);
  expect(await tab.changes()).toEqual([]);
  expect(await next.changes()).toEqual([]);
});

test('coalesces concurrent lookups and updates open tabs after the changed index is ready', async ({
  mockApi,
  context,
  page,
}) => {
  const dataset = { links: [link(1, null, 1)], folders: [] };
  mockApi.indexDatasets.set('A', dataset);
  await signIn(page, context);
  await expect
    .poll(() => lookup(page, linkUrl(1)))
    .toMatchObject({ status: 'saved', openActions: 1 });
  const existing = await tabLookup(context, await context.newPage(), linkUrl(2));
  expect(await existing.lookup()).toEqual({ status: 'not-saved' });
  dataset.links[0]!.actionCounts.open = 0;
  dataset.links.push(link(2));

  const check = gate();
  const build = gate();
  mockApi.versionBehavior.beforeResponse = () => check.promise;
  mockApi.indexBehavior.beforeResponse = () => build.promise;
  await advance(context, interval);
  const opened = await Promise.all(
    [2, 2, 2].map(async (id) => tabLookup(context, await context.newPage(), linkUrl(id))),
  );
  expect(await Promise.all(opened.map((tab) => tab.lookup()))).toEqual(
    opened.map(() => ({ status: 'not-saved' })),
  );
  await expect.poll(() => mockApi.versionRequests.length).toBe(3);
  expect(firstPages(mockApi)).toHaveLength(1);
  check.resolve();
  await expect.poll(() => firstPages(mockApi).length).toBe(2);
  await advance(context, interval - 1_000);
  expect(await existing.lookup()).toEqual({ status: 'not-saved' });
  await advance(context, 1_000);
  expect(await existing.lookup()).toEqual({ status: 'not-saved' });
  expect(mockApi.versionRequests).toHaveLength(3);
  expect(firstPages(mockApi)).toHaveLength(2);
  build.resolve();
  await expect.poll(existing.changes).toMatchObject([{ status: 'saved' }]);
  expect(await lookup(page, linkUrl(1))).toMatchObject({ status: 'saved', openActions: 0 });
  expect(firstPages(mockApi)).toHaveLength(2);
});

for (const transient of [false, true]) {
  test(`retries an index built during a ${transient ? 'transient' : 'lasting'} app change`, async ({
    mockApi,
    context,
    page,
  }) => {
    const dataset = { links: [link(1, 1)], folders: [folder(1)] };
    mockApi.indexDatasets.set('A', dataset);
    await signIn(page, context);
    await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
    dataset.folders[0]!.name = 'Changed';
    const check = gate();
    const build = gate();
    mockApi.versionBehavior.beforeResponse = () => check.promise;
    mockApi.indexBehavior.beforeResponse = async (url) => {
      if (url.pathname === '/api/folders') await build.promise;
    };
    await advance(context, interval);
    expect(await lookup(page, linkUrl(2))).toEqual({ status: 'not-saved' });
    await expect.poll(() => mockApi.versionRequests.length).toBe(3);
    if (transient) dataset.links.push(link(2));
    check.resolve();
    await expect
      .poll(() => mockApi.indexRequests.filter(({ path }) => path === '/api/folders').length)
      .toBe(2);
    if (!transient) dataset.links.push(link(2));
    build.resolve();
    await expect
      .poll(() => lookup(page, linkUrl(1)))
      .toMatchObject({ primary: { name: 'Changed' } });
    expect(await lookup(page, linkUrl(2))).toMatchObject({
      status: transient ? 'saved' : 'not-saved',
    });
    if (transient) dataset.links.pop();
    await advance(context, interval + 1_000);
    await expect
      .poll(() => lookup(page, linkUrl(2)))
      .toMatchObject({ status: transient ? 'not-saved' : 'saved' });
    expect(firstPages(mockApi)).toHaveLength(3);
  });
}

for (const removed of [false, true]) {
  test(`refreshes after an extension save${removed ? ' reverted in the app' : ''}`, async ({
    mockApi,
    context,
    page,
  }) => {
    const dataset = { links: [link(1)], folders: [] };
    mockApi.indexDatasets.set('A', dataset);
    await signIn(page, context);
    await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
    dataset.links.push(link(2));
    await refreshLink(page, 2);
    expect(await lookup(page, linkUrl(2))).toMatchObject({ status: 'saved' });
    expect(firstPages(mockApi)).toHaveLength(1);
    if (removed) dataset.links.pop();
    await advance(context, interval);
    expect(await lookup(page, linkUrl(2))).toMatchObject({ status: 'saved' });
    await expect.poll(() => firstPages(mockApi).length).toBe(2);
    await expect
      .poll(() => lookup(page, linkUrl(2)))
      .toMatchObject({ status: removed ? 'not-saved' : 'saved' });
  });
}

test('rebuilds a legacy index once and then checks for changes', async ({
  mockApi,
  context,
  page,
}) => {
  mockApi.indexDatasets.set('A', { links: [link(1)], folders: [] });
  await signIn(page, context);
  await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  await page.evaluate(async () => {
    const { urlIndex } = await chrome.storage.local.get('urlIndex');
    const legacy = urlIndex as Record<string, unknown>;
    delete legacy.serverVersion;
    await chrome.storage.local.set({ urlIndex: legacy });
    await chrome.storage.local.remove('urlIndexCheck');
  });
  await stopWorker(context, page);
  expect(await lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  await expect.poll(() => mockApi.versionRequests.length).toBe(4);
  await expect
    .poll(() => page.evaluate(async () => (await chrome.storage.local.get('urlIndex')).urlIndex))
    .toHaveProperty('serverVersion', expect.any(String));
  await advance(context, interval + 1_000);
  expect(await lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  await expect.poll(() => mockApi.versionRequests.length).toBe(5);
  expect(firstPages(mockApi)).toHaveLength(2);
});

for (const failure of [500, 'disconnect'] as const) {
  test(`keeps the old index after ${failure} checking and retries after five minutes`, async ({
    mockApi,
    context,
    page,
  }) => {
    mockApi.indexDatasets.set('A', { links: [link(1)], folders: [] });
    await signIn(page, context);
    await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
    mockApi.indexDatasets.set('A', { links: [link(2)], folders: [] });
    mockApi.versionBehavior.beforeResponse = async () => failure;
    const isVersionRequest = (request: Request) =>
      request.url() === `${mockOrigin}/api/links/version`;
    const failed =
      failure === 'disconnect'
        ? context.waitForEvent('requestfailed', isVersionRequest)
        : context.waitForEvent('requestfinished', isVersionRequest);
    await advance(context, interval);
    expect(await lookup(page, linkUrl(2))).toEqual({ status: 'not-saved' });
    await failed;
    const attempts = mockApi.versionRequests.length;
    expect(attempts).toBeGreaterThanOrEqual(3);
    await advance(context, interval - 5_000);
    expect(await lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
    expect(mockApi.versionRequests).toHaveLength(attempts);
    expect(firstPages(mockApi)).toHaveLength(1);
    mockApi.versionBehavior.beforeResponse = undefined;
    await advance(context, 5_000);
    await expect.poll(() => lookup(page, linkUrl(2))).toMatchObject({ status: 'saved' });
    expect(firstPages(mockApi)).toHaveLength(2);
  });
}

test('builds on login even if the first version check fails', async ({
  mockApi,
  context,
  page,
}) => {
  mockApi.indexDatasets.set('A', { links: [link(1)], folders: [] });
  mockApi.versionBehavior.beforeResponse = async () => 500;
  await signIn(page, context);
  await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  expect(mockApi.versionRequests).toHaveLength(1);
  mockApi.versionBehavior.beforeResponse = undefined;
  await advance(context, interval);
  expect(await lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  await expect.poll(() => mockApi.versionRequests.length).toBe(3);
  expect(firstPages(mockApi)).toHaveLength(2);
});

for (const expired of [false, true]) {
  test(`handles a 401 version check when refresh is ${expired ? 'rejected' : 'successful'}`, async ({
    mockApi,
    context,
    page,
  }) => {
    mockApi.indexDatasets.set('A', { links: [link(1)], folders: [] });
    await signIn(page, context);
    await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
    const tab = await tabLookup(context, await context.newPage(), linkUrl(1));
    expect(await tab.lookup()).toMatchObject({ status: 'saved' });
    if (expired) mockApi.behavior.refresh = 'expired';
    const revision = mockApi.revision;
    mockApi.versionBehavior.beforeResponse = async () => {
      mockApi.versionBehavior.beforeResponse = undefined;
      return 401;
    };
    await advance(context, interval);
    expect(await tab.lookup()).toMatchObject({ status: 'saved' });
    if (expired) {
      await expect.poll(tab.changes).toEqual([{ status: 'unknown' }]);
      expect(await readIndexKeys(page)).toEqual([]);
      await expect(page.getByRole('status')).toHaveText('로그인 안 됨');
      expect(mockApi.versionRequests).toHaveLength(3);
    } else {
      await expect.poll(() => mockApi.versionRequests.length).toBe(4);
      expect(mockApi.revision).toBe(revision + 1);
      await expect(page.getByRole('status')).toHaveText('로그인됨');
      expect(await tab.lookup()).toMatchObject({ status: 'saved' });
    }
    expect(firstPages(mockApi)).toHaveLength(1);
  });
}

test('discards a version response that arrives after signing out', async ({
  mockApi,
  context,
  page,
}) => {
  mockApi.indexDatasets.set('A', { links: [link(1)], folders: [] });
  await signIn(page, context);
  await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  mockApi.indexDatasets.set('A', { links: [link(2)], folders: [] });
  const check = gate();
  const released = gate();
  mockApi.versionBehavior.beforeResponse = async () => {
    await check.promise;
    released.resolve();
  };
  await advance(context, interval);
  expect(await lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  await expect.poll(() => mockApi.versionRequests.length).toBe(3);
  await message(page, { type: 'dev/auth-sign-out' });
  check.resolve();
  await released.promise;
  expect(await lookup(page, linkUrl(2))).toEqual({ status: 'unknown' });
  expect(await readIndexKeys(page)).toEqual([]);
  expect(firstPages(mockApi)).toHaveLength(1);
});

test('starts again at page one after the worker stops in the middle of a build', async ({
  mockApi,
  context,
  page,
}) => {
  mockApi.indexDatasets.set('A', {
    links: Array.from({ length: 401 }, (_, i) => link(401 - i)),
    folders: [],
  });
  const response = gate();
  mockApi.indexBehavior.beforeResponse = async (url) => {
    if (url.pathname === '/api/links' && url.searchParams.get('cursor') === '200')
      await response.promise;
  };
  await signIn(page, context);
  await expect.poll(() => mockApi.indexRequests.at(-1)?.query.cursor).toBe('200');
  expect(await lookup(page, linkUrl(401))).toEqual({ status: 'unknown' });
  await stopWorker(context, page);
  response.resolve();
  expect(await lookup(page, linkUrl(401))).toEqual({ status: 'unknown' });
  await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  expect(
    mockApi.indexRequests
      .filter(({ path }) => path === '/api/links')
      .map(({ query }) => query.cursor ?? ''),
  ).toEqual(['', '200', '', '200', '400']);
});

for (const elapsed of [interval - minute, interval + 1_000]) {
  test(`checks at browser startup only when due (${elapsed / 1_000}s)`, async ({ mockApi }) => {
    const profile = await mkdtemp(resolve('output/index-profile-'));
    const directory = resolve('.output/chrome-mv3-e2e');
    function launch() {
      return chromium.launchPersistentContext(profile, {
        channel: 'chromium',
        headless: true,
        args: [`--disable-extensions-except=${directory}`, `--load-extension=${directory}`],
      });
    }
    let context: BrowserContext | undefined;
    const response = gate();
    try {
      mockApi.indexDatasets.set('A', { links: [link(1)], folders: [] });
      context = await launch();
      const page = await context.newPage();
      await signIn(page, context);
      await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
      await page.evaluate(async (elapsed) => {
        const stored = await chrome.storage.local.get('urlIndexCheck');
        await chrome.storage.local.set({
          urlIndexCheck: { ...(stored.urlIndexCheck as object), checkedAt: Date.now() - elapsed },
        });
      }, elapsed);
      await context.close();
      mockApi.indexDatasets.set('A', { links: [link(2)], folders: [] });
      mockApi.indexBehavior.beforeResponse = async () => response.promise;
      context = await launch();
      if (elapsed < interval) {
        const reopened = await context.newPage();
        await reopened.goto(devUrl);
        expect(await lookup(reopened, linkUrl(1))).toMatchObject({ status: 'saved' });
        expect(mockApi.versionRequests).toHaveLength(2);
        expect(firstPages(mockApi)).toHaveLength(1);
        return;
      }
      await expect.poll(() => firstPages(mockApi).length).toBe(2);
      const reopened = await context.newPage();
      await reopened.goto(devUrl);
      expect(await lookup(reopened, linkUrl(1))).toMatchObject({ status: 'saved' });
      expect(await lookup(reopened, linkUrl(2))).toEqual({ status: 'not-saved' });
      response.resolve();
      await expect.poll(() => lookup(reopened, linkUrl(2))).toMatchObject({ status: 'saved' });
    } finally {
      response.resolve();
      await context?.close();
      await rm(profile, { recursive: true, force: true });
    }
  });
}

test('refreshes only the saved link, handles moves and URL changes, and removes inaccessible links', async ({
  mockApi,
  context,
  page,
}) => {
  const folders = [folder(1), folder(2), folder(3, true)];
  const dataset = { links: [link(1, 1)], folders: folders.slice(0, 2) };
  mockApi.indexDatasets.set('A', dataset);
  await signIn(page, context);
  await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  const saved = link(2, 1);
  const savedDetail = { ...saved, isOwner: false, actions: [{}, { completedAt: createdAt }] };
  dataset.links.push(saved);
  Object.assign(saved, { detail: savedDetail });
  mockApi.indexRequests.length = 0;
  await refreshLink(page, 2);
  expect(mockApi.indexRequests.map(({ path }) => path)).toEqual(['/api/links/2']);
  expect(await lookup(page, linkUrl(2))).toMatchObject({
    status: 'saved',
    primary: { folderId: 1 },
    openActions: 1,
  });

  savedDetail.folderId = 2;
  await refreshLink(page, 2);
  expect(await lookup(page, linkUrl(2))).toMatchObject({ primary: { folderId: 2 } });
  savedDetail.url = linkUrl(22);
  await refreshLink(page, 2);
  expect(await lookup(page, linkUrl(2))).toEqual({ status: 'not-saved' });
  expect(await lookup(page, linkUrl(22))).toMatchObject({ status: 'saved' });

  dataset.folders.push(folders[2]!);
  savedDetail.folderId = 3;
  await refreshLink(page, 2);
  expect(mockApi.indexRequests.slice(-2).map(({ path }) => path)).toEqual([
    '/api/links/2',
    '/api/folders/3',
  ]);
  expect(await lookup(page, linkUrl(22))).toMatchObject({
    primary: { folderId: 3, isShared: true },
  });
  Object.assign(saved, { publicOnly: true });
  await refreshLink(page, 2);
  expect(await lookup(page, linkUrl(22))).toEqual({ status: 'not-saved' });
  dataset.links.splice(0, 1);
  await refreshLink(page, 1);
  expect(await lookup(page, linkUrl(1))).toEqual({ status: 'not-saved' });
  expect(firstPages(mockApi)).toHaveLength(0);
});

test('keeps the previous answer after a single-link failure and applies a refresh queued during a build', async ({
  mockApi,
  context,
  page,
}) => {
  const dataset = { links: [link(1)], folders: [] };
  mockApi.indexDatasets.set('A', dataset);
  await signIn(page, context);
  await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
  dataset.links.push(link(2));
  mockApi.indexBehavior.beforeResponse = async (url) =>
    url.pathname === '/api/links/2' ? 500 : undefined;
  await refreshLink(page, 2);
  expect(await lookup(page, linkUrl(2))).toEqual({ status: 'not-saved' });

  const response = gate();
  mockApi.indexBehavior.beforeResponse = async (url) => {
    if (url.pathname === '/api/folders') await response.promise;
  };
  await advance(context, interval);
  expect(await lookup(page, linkUrl(2))).toEqual({ status: 'not-saved' });
  await expect
    .poll(() => mockApi.indexRequests.filter(({ path }) => path === '/api/folders').length)
    .toBe(2);
  dataset.links.push(link(3));
  const queued = refreshLink(page, 3);
  expect(await lookup(page, linkUrl(3))).toEqual({ status: 'not-saved' });
  expect(mockApi.indexRequests.some(({ path }) => path === '/api/links/3')).toBe(false);
  response.resolve();
  await queued;
  expect(await lookup(page, linkUrl(2))).toMatchObject({ status: 'saved' });
  expect(await lookup(page, linkUrl(3))).toMatchObject({ status: 'saved' });
});

for (const end of ['sign-out', 'expired', 'account change']) {
  test(`clears the previous index and discards a late build on ${end}`, async ({
    mockApi,
    context,
    page,
  }) => {
    const dataset = { links: [link(1)], folders: [] };
    mockApi.indexDatasets.set('A', dataset);
    mockApi.indexDatasets.set('B', { links: [link(3)], folders: [] });
    await signIn(page, context);
    await expect.poll(() => lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
    const oldResponse = gate();
    const newResponse = gate();
    mockApi.indexBehavior.beforeResponse = async (url) => {
      if (url.pathname === '/api/links') {
        const request = mockApi.indexRequests.at(-1);
        await (request?.account === 'A' ? oldResponse.promise : newResponse.promise);
      }
    };
    dataset.links.push(link(2));
    await advance(context, interval);
    expect(await lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
    await expect.poll(() => firstPages(mockApi).length).toBe(2);
    await page.evaluate((url) => {
      const cleared = new Promise((resolve) => {
        chrome.runtime.onMessage.addListener((message) => {
          if (message?.type === 'url-index/changed') {
            void chrome.runtime.sendMessage({ type: 'url-index/lookup', url }).then(resolve);
          }
        });
      });
      Object.assign(globalThis, { cleared });
    }, linkUrl(1));
    if (end === 'sign-out') await message(page, { type: 'dev/auth-sign-out' });
    if (end === 'expired') {
      mockApi.behavior.refresh = 'expired';
      await message(page, { type: 'dev/auth-refresh' });
    }
    if (end === 'account change') await switchAccount(page, context, 'B');
    expect(await page.evaluate(() => Reflect.get(globalThis, 'cleared'))).toEqual({
      status: 'unknown',
    });
    oldResponse.resolve();
    expect(await lookup(page, linkUrl(1))).toEqual({ status: 'unknown' });
    expect(await lookup(page, linkUrl(2))).toEqual({ status: 'unknown' });
    if (end === 'account change') {
      expect(await readIndexKeys(page)).not.toContain('urlIndex');
      newResponse.resolve();
      await expect.poll(() => lookup(page, linkUrl(3))).toMatchObject({ status: 'saved' });
      expect(await lookup(page, linkUrl(1))).toEqual({ status: 'not-saved' });
      expect(await lookup(page, linkUrl(2))).toEqual({ status: 'not-saved' });
    } else {
      expect(await readIndexKeys(page)).toEqual([]);
    }
  });
}

test('keeps ten open tabs responsive while building and refreshing 20,000 links', async ({
  mockApi,
  context,
  page,
}) => {
  test.setTimeout(60_000);
  mockApi.indexDatasets.set('A', {
    links: Array.from({ length: 20_000 }, (_, i) => link(20_000 - i)),
    folders: [],
  });
  const tabs = await Promise.all(Array.from({ length: 10 }, () => context.newPage()));
  await Promise.all(tabs.map((tab, index) => tab.goto(linkUrl(index + 1))));
  for (const round of [1, 2]) {
    const response = gate();
    mockApi.indexBehavior.beforeResponse = async (url) => {
      if (url.pathname === '/api/links' && url.searchParams.get('cursor') === '200')
        await response.promise;
    };
    if (round === 1) await signIn(page, context);
    else {
      mockApi.indexDatasets.get('A')!.links[0]!.actionCounts.open += 1;
      await advance(context, interval);
      expect(await lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
    }
    await expect
      .poll(() => mockApi.indexRequests.filter(({ query }) => query.cursor === '200').length)
      .toBe(round);
    expect(await lookup(page, linkUrl(1))).toMatchObject({
      status: round === 1 ? 'unknown' : 'saved',
    });
    for (const tab of tabs) {
      await tab.bringToFront();
      await tab.mouse.move(50, 100);
      await tab.mouse.wheel(0, 600);
      await expect.poll(() => tab.evaluate(() => scrollY)).toBeGreaterThanOrEqual(round * 500);
      const input = tab.getByRole('textbox', { name: 'Text' });
      await input.press(`Digit${round}`);
      await expect(input).toHaveValue(round === 1 ? '1' : '12');
    }
    response.resolve();
    await expect
      .poll(
        () =>
          page.evaluate(
            async () => (await chrome.storage.local.get('urlIndexBuild')).urlIndexBuild,
          ),
        { timeout: 20_000 },
      )
      .toMatchObject({ startedAt: null, pages: 101, failed: false });
    expect(await lookup(page, linkUrl(1))).toMatchObject({ status: 'saved' });
    expect(firstPages(mockApi)).toHaveLength(round);
  }
});

test('omits index storage access and test hooks from the store entrypoints', async () => {
  const store = '.output/chrome-mv3-production';
  const scripts = (await readdir(store, { recursive: true })).filter(
    (path) => path.endsWith('.js') && path !== 'background.js',
  );
  for (const path of scripts) {
    const source = await readFile(resolve(store, path), 'utf8');
    expect(/urlIndex|storage(?:\.local)?\.onChanged/.test(source), path).toBe(false);
  }
  const background = await readFile(resolve(store, 'background.js'), 'utf8');
  expect(background).not.toContain('dev/url-index-refresh-link');
  const manifest = JSON.parse(await readFile(resolve(store, 'manifest.json'), 'utf8'));
  expect(manifest.permissions).toEqual(['storage', 'contextMenus']);
  expect(manifest.host_permissions).toEqual(['https://api.archivelink.app/*']);
  expect(manifest.optional_permissions ?? []).toEqual([]);
});
