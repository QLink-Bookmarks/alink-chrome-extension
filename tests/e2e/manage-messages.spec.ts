import type { BrowserContext, Page } from '@playwright/test';
import { expect, mockOrigin, test } from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

test.use({ trace: 'off' });

const savedUrl = `${mockOrigin}/fixture/page/manage`;
const createdAt = '2026-01-01T00:00:00Z';
const folder = { id: 4, name: 'Team', emoji: '📂', isShared: true };

function indexedLink(id: number, folderId: number | null = null) {
  return {
    id,
    url: savedUrl,
    folderId,
    folderName: folderId === null ? null : folder.name,
    folderEmoji: folderId === null ? null : folder.emoji,
    createdAt,
    actionCounts: { open: 0 },
  };
}

function send(page: Page, message: object) {
  return page.evaluate((message) => chrome.runtime.sendMessage(message), message);
}

async function signIn(context: BrowserContext, extensionId: string) {
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login?account=A`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await send(auth, { type: 'dev/auth-refresh' });
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  await expect
    .poll(() => send(auth, { type: 'manage/links', url: savedUrl }))
    .toMatchObject({
      status: 'ready',
    });
  return auth;
}

test('lists saved links locally and fetches detail and owned folders only on request', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [indexedLink(1, 4), indexedLink(2, 4)],
    folders: [folder, { id: 5, name: 'Other', emoji: null, isShared: true, ownerId: 'B' }],
  });
  const auth = await signIn(context, extensionId);
  mockApi.manageRequests.length = 0;
  await page.goto(`${savedUrl}?utm_source=campaign#anchor`);
  await expect(page.locator('.saved-liner[data-surface="mate"], .saved-preview')).toBeVisible();
  expect(await send(auth, { type: 'manage/links', url: page.url() })).toEqual({
    status: 'ready',
    links: [2, 1].map((linkId) => ({
      linkId,
      folderId: 4,
      name: folder.name,
      emoji: folder.emoji,
      isShared: true,
      savedAt: createdAt,
    })),
  });
  expect(mockApi.manageRequests).toEqual([]);
  expect(await send(auth, { type: 'manage/detail', linkId: 2 })).toMatchObject({
    status: 'ready',
    link: { id: 2, title: 'Link 2', isOwner: true, actions: [] },
  });
  expect(mockApi.manageRequests.map(({ method, path, body }) => [method, path, body])).toEqual([
    ['GET', '/api/links/2', undefined],
  ]);
  expect(await send(auth, { type: 'manage/folders' })).toEqual({
    status: 'ready',
    folders: [{ id: 4, name: folder.name, emoji: folder.emoji }],
  });
  expect(mockApi.manageRequests.at(-1)).toMatchObject({
    method: 'GET',
    path: '/api/folders',
    query: { size: '200' },
  });
});

test('patches only changed fields and reads current server detail for a title PUT', async ({
  context,
  extensionId,
  mockApi,
}) => {
  const link = indexedLink(1, 4);
  const detail = {
    ...link,
    isOwner: true,
    title: 'Original',
    memo: 'From the app',
    summary: null,
    tags: ['tag'],
    thumbnailUrl: `${mockOrigin}/thumbnail`,
    faviconUrl: null,
    isVideo: true,
    sourceType: 'INPUT',
    actions: [],
  };
  mockApi.indexDatasets.set('A', { links: [{ ...link, detail }], folders: [folder] });
  const auth = await signIn(context, extensionId);
  mockApi.manageRequests.length = 0;
  expect(await send(auth, { type: 'manage/update-link', linkId: 1, title: ' New title ' })).toEqual(
    {
      status: 'saved',
      title: 'New title',
      folderId: 4,
      memo: detail.memo,
    },
  );
  expect(await send(auth, { type: 'manage/update-link', linkId: 1, memo: '  ' })).toEqual({
    status: 'saved',
    folderId: 4,
    memo: null,
  });
  expect(await send(auth, { type: 'manage/update-link', linkId: 1, folderId: null })).toEqual({
    status: 'saved',
    folderId: null,
    memo: null,
  });
  expect(mockApi.manageRequests.map(({ method, path, body }) => [method, path, body])).toEqual([
    ['GET', '/api/links/1', undefined],
    [
      'PUT',
      '/api/links/1',
      {
        url: savedUrl,
        title: 'New title',
        folderId: 4,
        memo: detail.memo,
        summary: null,
        tags: detail.tags,
        thumbnailUrl: detail.thumbnailUrl,
        faviconUrl: null,
        isVideo: true,
        sourceType: 'INPUT',
      },
    ],
    ['GET', '/api/links/1', undefined],
    ['PATCH', '/api/links/1', { memo: '' }],
    ['PATCH', '/api/links/1', { folderId: 0 }],
    ['GET', '/api/links/1', undefined],
  ]);
  await expect
    .poll(() => send(auth, { type: 'manage/links', url: savedUrl }))
    .toMatchObject({
      status: 'ready',
      links: [{ linkId: 1, folderId: null }],
    });
});

test('projects action saves, handles partial failures, and refreshes after a missing or deleted link', async ({
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [indexedLink(1), { ...indexedLink(2), publicOnly: true }],
    folders: [],
  });
  const auth = await signIn(context, extensionId);
  expect(await send(auth, { type: 'manage/detail', linkId: 2 })).toEqual({ status: 'not-found' });
  await expect
    .poll(() => send(auth, { type: 'manage/links', url: savedUrl }))
    .toMatchObject({
      status: 'ready',
      links: [{ linkId: 1 }],
    });
  let creates = 0;
  mockApi.manageBehavior.beforeResponse = async (url, method) => {
    if (url.pathname === '/api/actions' && method === 'POST' && ++creates === 2) return 'past-time';
  };
  const reminderAt = '2099-01-01T00:00:00.000Z';
  expect(
    await send(auth, {
      type: 'manage/save-actions',
      linkId: 1,
      steps: [
        { kind: 'create', draftId: 'new', title: ' New action ', reminderAt },
        { kind: 'create', draftId: 'late', title: 'Late action', reminderAt },
        { kind: 'create', draftId: 'next', title: 'Next action', reminderAt },
      ],
    }),
  ).toEqual({ status: 'past-time', done: 1, created: [{ draftId: 'new', id: 1 }], failedStep: 1 });
  const actionRequests = mockApi.manageRequests.filter(({ path }) => path === '/api/actions');
  expect(actionRequests.map(({ body }) => body)).toEqual(
    ['New action', 'Late action'].map((title) => ({
      linkId: 1,
      title,
      reminderAt,
      repeatUntil: null,
      repeatDays: null,
      repeatTime: null,
      repeatTimezone: null,
    })),
  );
  expect(
    await send(auth, { type: 'manage/complete-action', linkId: 1, actionId: 1, isCompleted: true }),
  ).toEqual({ status: 'saved', completedAt: expect.any(String) });
  await expect
    .poll(() => send(auth, { type: 'url-index/lookup', url: savedUrl }))
    .toMatchObject({
      status: 'saved',
      openActions: 0,
    });
  mockApi.manageBehavior.beforeResponse = async (url, method) => {
    if (url.pathname === '/api/links/1' && method === 'PATCH') return 403;
  };
  expect(await send(auth, { type: 'manage/update-link', linkId: 1, memo: 'change' })).toEqual({
    status: 'forbidden',
  });
  expect(await send(auth, { type: 'manage/delete-link', linkId: 1 })).toEqual({
    status: 'deleted',
  });
  await expect
    .poll(() => send(auth, { type: 'manage/links', url: savedUrl }))
    .toEqual({
      status: 'ready',
      links: [],
    });
  mockApi.manageRequests.length = 0;
  expect(await send(auth, { type: 'manage/delete-link', linkId: 1 })).toEqual({
    status: 'deleted',
  });
  expect(mockApi.manageRequests.at(0)).toMatchObject({ method: 'DELETE', path: '/api/links/1' });
});
