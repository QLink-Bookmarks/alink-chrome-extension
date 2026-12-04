import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, type BrowserContext, type Page } from '@playwright/test';
import { expect, test as extensionTest } from './extension';
import { fixedExtensionId, mockOrigin, startMockApi } from './support/mock-api';

declare const chrome: typeof import('wxt/browser').browser;

const test = extensionTest.extend<{ mockApi: Awaited<ReturnType<typeof startMockApi>> }>({
  mockApi: async ({ build }, use) => {
    if (build !== 'e2e') throw new Error('The auth mock requires the e2e build');
    const api = await startMockApi();
    try {
      await use(api);
    } finally {
      await api.close();
    }
  },
});

test.use({ trace: 'off' });

const devUrl = `chrome-extension://${fixedExtensionId}/dev-auth.html`;
const extensionDirectory = resolve('.output/chrome-mv3-e2e');

function launchAuthProfile(profile: string, load: boolean) {
  return chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    args: load
      ? [
          `--disable-extensions-except=${extensionDirectory}`,
          `--load-extension=${extensionDirectory}`,
        ]
      : [],
  });
}

function webRefresh(page: Page) {
  return page.evaluate(async () => {
    const response = await fetch('/api/auth/token/refresh/web', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Alink-Requester': 'client', csrf_token: crypto.randomUUID() },
    });
    return response.status;
  });
}

async function forceRefresh(page: Page) {
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'dev/auth-refresh' }));
}

async function openCheck(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto(devUrl);
  return page;
}

async function webLogin(context: BrowserContext, account = 'A') {
  const page = await context.newPage();
  await page.goto(`${mockOrigin}/fixture/login?account=${account}`);
  return page;
}

async function signIn(context: BrowserContext, page: Page) {
  await page.goto(devUrl);
  await expect(page.getByRole('status')).toHaveText('로그인 안 됨');
  const web = await webLogin(context);
  await page.getByRole('button', { name: '다시 확인' }).click();
  await expect(page.getByRole('status')).toHaveText('로그인됨');
  return web;
}

test('uses the fixed id for development and e2e and omits auth tooling from the store build', async ({
  extensionId,
}) => {
  expect(extensionId).toBe(fixedExtensionId);
  const manifest = JSON.parse(
    await readFile('.output/chrome-mv3-development/manifest.json', 'utf8'),
  );
  const hash = await crypto.subtle.digest(
    'SHA-256',
    Uint8Array.from(atob(manifest.key), (char) => char.charCodeAt(0)),
  );
  const id = Array.from(new Uint8Array(hash).slice(0, 16), (byte) =>
    String.fromCharCode(97 + (byte >> 4), 97 + (byte & 15)),
  ).join('');
  expect(id).toBe(extensionId);
  const store = '.output/chrome-mv3-production';
  expect(JSON.parse(await readFile(`${store}/manifest.json`, 'utf8'))).not.toHaveProperty('key');
  await expect(readFile(`${store}/dev-auth.html`)).rejects.toMatchObject({ code: 'ENOENT' });
  const background = await readFile(`${store}/background.js`, 'utf8');
  expect(/localhost|dev\/auth-/.test(background)).toBe(false);
  const scripts = (await readdir(store, { recursive: true })).filter(
    (path) => path.endsWith('.js') && path !== 'background.js',
  );
  for (const path of scripts) {
    const source = await readFile(resolve(store, path), 'utf8');
    expect(/\/api\/auth\/(token\/refresh\/web|signout)|csrf_token/.test(source), path).toBe(false);
  }
});

test('checks an empty profile, rechecks after web login, and shares the rotating web cookie', async ({
  mockApi,
  context,
  page,
}) => {
  mockApi.behavior.refreshDelay = 550;
  await page.goto(devUrl);
  await expect(page.getByRole('status')).toHaveText('확인 중');
  await expect(page.getByRole('status')).toHaveText('로그인 안 됨');
  const web = await webLogin(context);
  const startingRevision = mockApi.revision;
  await page.getByRole('button', { name: '다시 확인' }).dblclick();
  await expect(page.getByRole('status')).toHaveText('로그인됨');
  expect(mockApi.revision).toBe(startingRevision + 1);
  expect(await webRefresh(web)).toBe(201);
  const count = mockApi.requests.length;
  await page.getByRole('button', { name: '다시 확인' }).click();
  await page.getByRole('button', { name: '시험 API 요청' }).click();
  await expect(page.getByText('시험 API 성공')).toBeVisible();
  expect(mockApi.requests.slice(count)).toEqual([
    expect.objectContaining({
      path: '/api/users/me',
      requester: 'extension',
      authorization: true,
      cookie: false,
    }),
  ]);
});

test('merges refreshes across pages and clears the previous account after switching', async ({
  mockApi,
  context,
  page,
}) => {
  await signIn(context, page);
  const alternate = await openCheck(context);
  const settings = await context.newPage();
  await settings.goto('chrome://settings');
  await alternate.getByRole('button', { name: '시험 API 요청' }).click();
  await expect(alternate.getByText('시험 API 성공')).toBeVisible();
  mockApi.requests.length = 0;
  mockApi.behavior.refreshDelay = 2_000;
  await Promise.all([
    forceRefresh(page),
    forceRefresh(alternate),
    forceRefresh(page),
    page.evaluate(() => chrome.runtime.sendMessage({ type: 'auth/get-state' })),
  ]);
  expect(mockApi.requests).toHaveLength(1);
  mockApi.behavior.refreshDelay = 0;
  await webLogin(context, 'B');
  await forceRefresh(page);
  await expect(alternate.getByText('계정 변경(계정 B)')).toBeVisible();
  await expect(alternate.getByRole('listitem')).toHaveText([
    '지우기 완료',
    '로그인 안 됨',
    '로그인됨(계정 A)',
    '지우기 완료',
    '계정 변경(계정 B)',
  ]);
  await expect(alternate.getByText('시험 API 성공')).toHaveCount(0);
  const probeExists = await alternate.evaluate(
    async () => 'devAuthProbe' in (await chrome.storage.local.get('devAuthProbe')),
  );
  expect(probeExists).toBe(false);
});

test('refreshes short-lived access and retries an authenticated request once', async ({
  mockApi,
  context,
  page,
}) => {
  mockApi.behavior.lifetime = 30;
  await signIn(context, page);
  await expect
    .poll(() =>
      page.evaluate(async () => (await chrome.storage.local.get('urlIndexBuild')).urlIndexBuild),
    )
    .toMatchObject({ startedAt: null, failed: false });
  mockApi.requests.length = 0;
  mockApi.behavior.rejectProbe = 1;
  await page.getByRole('button', { name: '시험 API 요청' }).click();
  await expect(page.getByText('시험 API 성공')).toBeVisible();
  expect(mockApi.requests.map(({ path }) => path)).toEqual([
    '/api/auth/token/refresh/web',
    '/api/users/me',
    '/api/auth/token/refresh/web',
    '/api/users/me',
  ]);
});

test('stays signed in through temporary errors, then clears the probe on invalid refresh', async ({
  mockApi,
  context,
  page,
}) => {
  await signIn(context, page);
  await page.getByRole('button', { name: '시험 API 요청' }).click();
  await expect(page.getByText('시험 API 성공')).toBeVisible();
  for (const mode of ['server', 'disconnect']) {
    mockApi.behavior.refresh = mode;
    await page.getByRole('button', { name: '지금 갱신' }).click();
    await expect(page.getByText(mode === 'server' ? '서버 오류' : '네트워크 오류')).toBeVisible();
    await expect(page.getByRole('status')).toHaveText('로그인됨');
    expect(
      await page.evaluate(
        async () => (await chrome.storage.local.get('devAuthProbe')).devAuthProbe === true,
      ),
    ).toBe(true);
  }
  const sessionKeys = await page.evaluate(async () =>
    Object.keys((await chrome.storage.session.get('authSession')).authSession as object).sort(),
  );
  expect(sessionKeys).toEqual(['checkDueAt', 'lastAttemptAt', 'session', 'status', 'userId']);
  mockApi.behavior.refresh = 'reused';
  await forceRefresh(page);
  await expect(page.getByRole('status')).toHaveText('로그인 안 됨');
  await expect(page.getByText('시험 API 성공')).toHaveCount(0);
});

test('clears the probe after web logout when the next status check is due', async ({
  mockApi,
  context,
  page,
}) => {
  mockApi.behavior.lifetime = 1;
  const web = await signIn(context, page);
  await page.getByRole('button', { name: '시험 API 요청' }).click();
  await expect(page.getByText('시험 API 성공')).toBeVisible();
  await web.goto(`${mockOrigin}/fixture/logout`);
  const worker = context.serviceWorkers()[0]!;
  await worker.evaluate(() => {
    const realNow = Date.now;
    Date.now = () => realNow() + 1_000;
  });
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'auth/get-state' }));
  await expect(page.getByRole('status')).toHaveText('로그인 안 됨');
  await expect(page.getByText('지우기 완료')).toHaveCount(2);
  await expect(page.getByText('시험 API 성공')).toHaveCount(0);
  expect(
    await page.evaluate(
      async () => 'devAuthProbe' in (await chrome.storage.local.get('devAuthProbe')),
    ),
  ).toBe(false);
});

test('recovers startup after a temporary failure on the next due check', async ({ mockApi }) => {
  mockApi.behavior.refresh = 'server';
  const context = await launchAuthProfile('', true);
  try {
    const page = await openCheck(context);
    await expect(page.getByRole('status')).toHaveText('확인 중 · 확인 실패');
    await page.getByRole('button', { name: '시험 API 요청' }).click();
    await expect(page.getByRole('alert')).toHaveText('ApiNetworkError');
    await webLogin(context);
    mockApi.behavior.refresh = 'ok';
    const worker = context.serviceWorkers()[0]!;
    await worker.evaluate(() => {
      const realNow = Date.now;
      Date.now = () => realNow() + 30_001;
    });
    await page.evaluate(() => chrome.runtime.sendMessage({ type: 'auth/get-state' }));
    await expect(page.getByRole('status')).toHaveText('로그인됨');
  } finally {
    await context.close();
  }
});

test('times out the waiter and applies the late rotation without another request', async ({
  mockApi,
  context,
  page,
}) => {
  test.setTimeout(30_000);
  await signIn(context, page);
  const revision = mockApi.revision;
  mockApi.requests.length = 0;
  mockApi.behavior.refreshDelay = 17_000;
  await page.getByRole('button', { name: '지금 갱신' }).click();
  await expect(page.getByText('시간 초과')).toBeVisible({ timeout: 16_000 });
  await expect(page.getByRole('status')).toHaveText('로그인됨');
  await forceRefresh(page);
  expect(mockApi.requests).toHaveLength(1);
  await expect.poll(() => mockApi.revision).toBe(revision + 1);
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          (await chrome.runtime.sendMessage({ type: 'dev/auth-diagnostics' })).lastRefresh,
      ),
    )
    .toBe('success');
});

test('logs out once, preserves the web session on a network error, and expires it on success', async ({
  mockApi,
  context,
  page,
}) => {
  const web = await signIn(context, page);
  const logout = () =>
    page.evaluate(() => chrome.runtime.sendMessage({ type: 'dev/auth-sign-out' }));
  mockApi.behavior.signOut = 'disconnect';
  mockApi.behavior.signOutDelay = 250;
  await Promise.all([logout(), logout()]);
  expect(mockApi.requests.filter(({ method }) => method === 'DELETE')).toHaveLength(1);
  await expect(page.getByRole('status')).toHaveText('로그인됨');
  mockApi.behavior.signOut = 'ok';
  await page.getByRole('button', { name: '로그아웃' }).click();
  await expect(page.getByRole('status')).toHaveText('로그인 안 됨');
  expect(mockApi.requests.filter(({ method }) => method === 'DELETE')).toHaveLength(2);
  expect(await webRefresh(web)).toBe(401);
});

test('restores a stopped worker without refreshing until a protected request', async ({
  mockApi,
  context,
  page,
}) => {
  await signIn(context, page);
  const client = await context.newCDPSession(page);
  await client.send('ServiceWorker.enable');
  await client.send('ServiceWorker.stopAllWorkers');
  mockApi.requests.length = 0;
  expect(
    await page.evaluate(() => chrome.runtime.sendMessage({ type: 'auth/get-state' })),
  ).toMatchObject({ status: 'signed-in' });
  expect(mockApi.requests).toHaveLength(0);
  await page.getByRole('button', { name: '시험 API 요청' }).click();
  await expect(page.getByText('시험 API 성공')).toBeVisible();
  expect(mockApi.requests.map(({ path }) => path)).toEqual([
    '/api/auth/token/refresh/web',
    '/api/users/me',
  ]);
});

test('checks a previously logged in browser profile on startup and clears data after a restart', async ({
  mockApi,
}) => {
  const profile = await mkdtemp(resolve('output/auth-profile-'));
  let context: BrowserContext | undefined;
  try {
    context = await launchAuthProfile(profile, false);
    await webLogin(context);
    await context.close();
    mockApi.behavior.refreshDelay = 1_000;
    context = await launchAuthProfile(profile, true);
    const check = await openCheck(context);
    await expect(check.getByRole('status')).toHaveText('확인 중');
    await expect(check.getByRole('status')).toHaveText('로그인됨');
    await check.getByRole('button', { name: '시험 API 요청' }).click();
    await expect(check.getByText('시험 API 성공')).toBeVisible();
    const web = await context.newPage();
    await web.goto(`${mockOrigin}/fixture/logout`);
    await context.close();
    context = await launchAuthProfile(profile, true);
    const reopened = await openCheck(context);
    await expect(reopened.getByRole('status')).toHaveText('확인 중');
    await expect(reopened.getByRole('status')).toHaveText('로그인 안 됨');
    await expect(reopened.getByText('지우기 완료')).toBeVisible();
    expect(
      await reopened.evaluate(
        async () => 'devAuthProbe' in (await chrome.storage.local.get('devAuthProbe')),
      ),
    ).toBe(false);
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
