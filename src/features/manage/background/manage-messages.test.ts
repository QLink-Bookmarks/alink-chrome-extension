import { beforeEach, expect, it, vi } from 'vitest';
import {
  addLink,
  indexKey,
  listLinksForKey,
  sortLinks,
  type UrlIndex,
} from '@/features/url-index/background/index-data';
import { ApiHttpError, AuthRequiredError } from '@/lib/api/api-error';
import {
  manageCompleteTodo,
  manageDeleteLink,
  manageDetail,
  manageFolders,
  manageLinks,
  manageSaveTodos,
  manageUpdateLink,
} from '../messages';
import { registerManageMessages } from './manage-messages';

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  register: vi.fn(),
  list: vi.fn(),
  refresh: vi.fn(),
  folders: vi.fn(),
}));
vi.mock('@/lib/api/api-client', () => ({ apiRequest: mocks.api }));
vi.mock('@/features/auth/background/auth-session', () => ({
  getAuthState: async () => ({ status: 'signed-in', userId: 'viewer' }),
  getAuthView: async () => ({ session: 1 }),
  assertAuthSession: vi.fn(),
}));
vi.mock('@/features/auth/background/router', () => ({ registerMessageHandler: mocks.register }));
vi.mock('@/features/save/background/save-api', () => ({ getSaveFolders: mocks.folders }));
vi.mock('@/features/url-index/background/url-index', () => ({
  listIndexedLinks: mocks.list,
  refreshLink: mocks.refresh,
}));

function send(type: string, body: Record<string, unknown> = {}): Promise<unknown> {
  const handler = mocks.register.mock.calls.find(([registered]) => registered === type)?.[1];
  return handler({ type, ...body });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.refresh.mockResolvedValue(undefined);
  registerManageMessages();
});

it('lists every indexed link in order, including links in the same folder', async () => {
  const url = 'https://example.com/story?utm_source=other#heading';
  const key = indexKey(url)!;
  const index: UrlIndex = {
    version: 1,
    accountId: 'viewer',
    builtAt: 0,
    serverVersion: null,
    folders: { 4: { name: 'Team', emoji: '📂', isShared: true } },
    entries: {},
  };
  for (const [id, folderId, createdAt] of [
    [1, 4, '2026-01-01T12:00:00Z'],
    [3, 4, '2026-01-01T12:00:00Z'],
    [2, null, '2026-01-01T13:00:00Z'],
  ] as const) {
    addLink(index, { id, url, folderId, createdAt, folderName: null, folderEmoji: null }, 0);
  }
  sortLinks(index.entries[key]!);
  mocks.list.mockImplementation(async (requestedUrl: string) =>
    listLinksForKey(index, indexKey(requestedUrl)),
  );
  expect(await send(manageLinks, { url: 'https://example.com/story' })).toEqual({
    status: 'ready',
    links: [
      {
        linkId: 2,
        folderId: null,
        name: null,
        emoji: null,
        isShared: false,
        savedAt: '2026-01-01T13:00:00Z',
      },
      {
        linkId: 3,
        folderId: 4,
        name: 'Team',
        emoji: '📂',
        isShared: true,
        savedAt: '2026-01-01T12:00:00Z',
      },
      {
        linkId: 1,
        folderId: 4,
        name: 'Team',
        emoji: '📂',
        isShared: true,
        savedAt: '2026-01-01T12:00:00Z',
      },
    ],
  });
  expect(listLinksForKey(undefined, key)).toEqual({ status: 'unknown' });
  expect(listLinksForKey(index, indexKey('https://example.com/other'))).toEqual({
    status: 'ready',
    links: [],
  });
  expect(mocks.api).not.toHaveBeenCalled();
});

it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
  'rejects unsafe link and action IDs (%s)',
  async (id) => {
    expect(await send(manageDetail, { linkId: id })).toEqual({ status: 'failed' });
    expect(await send(manageDeleteLink, { linkId: id })).toEqual({ status: 'failed' });
    expect(await send(manageUpdateLink, { linkId: 7, folderId: id })).toEqual({ status: 'failed' });
    expect(await send(manageCompleteTodo, { linkId: id, todoId: 2, isCompleted: true })).toEqual({
      status: 'failed',
    });
    expect(await send(manageCompleteTodo, { linkId: 7, todoId: id, isCompleted: true })).toEqual({
      status: 'failed',
    });
    expect(
      await send(manageSaveTodos, { linkId: 7, steps: [{ kind: 'delete', todoId: id }] }),
    ).toEqual({
      status: 'failed',
      done: 0,
      created: [],
    });
    expect(mocks.api).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  },
);

it.each([
  {},
  { title: ' ' },
  { title: '가'.repeat(301) },
  { title: 'A\nB' },
  { title: 'A\n' },
  { memo: 'memo', folderId: null },
  { memo: 'memo', title: 'title' },
])('rejects invalid link changes (%j)', async (body) => {
  expect(await send(manageUpdateLink, { linkId: 7, ...body })).toEqual({ status: 'failed' });
  expect(mocks.api).not.toHaveBeenCalled();
});

const createStep = { kind: 'create', draftId: 'new', title: 'Action', reminderAt: null };
it.each(
  [
    [],
    Array(101).fill(createStep),
    [{ ...createStep, draftId: 'a'.repeat(65) }],
    [{ ...createStep, title: '가'.repeat(51) }],
    [{ ...createStep, reminderAt: 'not-a-date' }],
    [{ ...createStep, reminderAt: '2026-01-01' }],
  ].map((steps) => ({ steps })),
)('rejects invalid action steps before writing any of them', async ({ steps }) => {
  expect(await send(manageSaveTodos, { linkId: 7, steps })).toEqual({
    status: 'failed',
    done: 0,
    created: [],
  });
  expect(mocks.api).not.toHaveBeenCalled();
});

it.each([
  [new AuthRequiredError(), 'signed-out'],
  [new ApiHttpError(403, 'PRIVATE_CODE'), 'forbidden'],
  [new ApiHttpError(404, 'PRIVATE_CODE'), 'not-found'],
  [new Error('PRIVATE_BODY'), 'failed'],
])('returns a plain status when an update fails (%s)', async (error, status) => {
  const warn = vi.spyOn(console, 'warn');
  const log = vi.spyOn(console, 'log');
  const report = vi.spyOn(console, 'error');
  try {
    mocks.api.mockRejectedValueOnce(error);
    expect(await send(manageUpdateLink, { linkId: 7, memo: 'memo' })).toEqual({ status });
    expect(mocks.refresh.mock.calls).toEqual(status === 'not-found' ? [[7]] : []);
    expect(warn).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  } finally {
    warn.mockRestore();
    log.mockRestore();
    report.mockRestore();
  }
});

it('treats public detail as missing and refreshes the index', async () => {
  mocks.api.mockResolvedValueOnce({ id: 7, todos: null });
  expect(await send(manageDetail, { linkId: 7 })).toEqual({ status: 'not-found' });
  expect(mocks.refresh).toHaveBeenCalledExactlyOnceWith(7);
});

it('fetches own folders through the save folder reader', async () => {
  const folders = [{ id: 4, name: 'Mine', emoji: null }];
  mocks.folders.mockResolvedValueOnce(folders);
  expect(await send(manageFolders)).toEqual({ status: 'ready', folders });
  expect(mocks.folders).toHaveBeenCalledExactlyOnceWith('viewer');
});

it('refreshes after a folder change, completion, any saved action step, or deletion', async () => {
  mocks.api.mockResolvedValue({ folderId: null, memo: null, completeAt: null });
  expect(await send(manageUpdateLink, { linkId: 7, memo: '' })).toEqual({
    status: 'saved',
    folderId: null,
    memo: null,
  });
  expect(mocks.refresh).not.toHaveBeenCalled();
  expect(await send(manageUpdateLink, { linkId: 7, folderId: null })).toEqual({
    status: 'saved',
    folderId: null,
    memo: null,
  });
  expect(await send(manageCompleteTodo, { linkId: 8, todoId: 1, isCompleted: false })).toEqual({
    status: 'saved',
    completedAt: null,
  });
  mocks.api.mockResolvedValueOnce({ id: 5 }).mockRejectedValueOnce(new ApiHttpError(500));
  expect(await send(manageSaveTodos, { linkId: 9, steps: [createStep, createStep] })).toEqual({
    status: 'failed',
    done: 1,
    created: [{ draftId: 'new', id: 5 }],
    failedStep: 1,
  });
  expect(await send(manageDeleteLink, { linkId: 10 })).toEqual({ status: 'deleted' });
  expect(mocks.refresh.mock.calls).toEqual([[7], [8], [9], [10]]);
});
