import { beforeEach, expect, it, vi } from 'vitest';
import { ApiHttpError, AuthRequiredError } from '@/lib/api/api-error';
import {
  buildPutLinkBody,
  getManageLink,
  patchManageLink,
  putManageLinkTitle,
  runActionSteps,
  setActionCompleted,
} from './manage-api';

const mocks = vi.hoisted(() => ({ request: vi.fn(), assertSession: vi.fn() }));
vi.mock('@/lib/api/api-client', () => ({ apiRequest: mocks.request }));
vi.mock('@/features/auth/background/auth-session', () => ({
  getAuthView: async () => ({ session: 2 }),
  assertAuthSession: mocks.assertSession,
}));

const detail = {
  id: 7,
  url: 'https://example.com/saved',
  title: 'Old title',
  summary: null,
  memo: 'Current memo',
  tags: ['current tag'],
  thumbnailUrl: 'https://example.com/thumbnail',
  faviconUrl: null,
  isVideo: true,
  sourceType: 'INPUT',
  folderId: 4,
  folderName: 'Folder',
  folderEmoji: '📂',
  createdAt: '2026-01-01T00:00:00Z',
  isOwner: true,
  actions: [],
  isPublic: true,
};

beforeEach(() => vi.resetAllMocks());

it('keeps the current values for every PUT field except the changed title or folder', () => {
  const expected = {
    url: detail.url,
    title: 'New title',
    summary: null,
    memo: detail.memo,
    tags: detail.tags,
    thumbnailUrl: detail.thumbnailUrl,
    faviconUrl: null,
    isVideo: true,
    sourceType: 'INPUT',
    folderId: 4,
  };
  expect(buildPutLinkBody(detail, { title: ' New title ' })).toEqual(expected);
  expect(buildPutLinkBody(detail, { title: ' New title ', folderId: null })).toEqual({
    ...expected,
    folderId: null,
  });
});

it('reads current detail before putting the title and folder together', async () => {
  mocks.request
    .mockResolvedValueOnce(detail)
    .mockResolvedValueOnce({ ...detail, title: 'New', folderId: 5 });
  expect(await putManageLinkTitle(7, ' New ', 5)).toEqual({
    title: 'New',
    folderId: 5,
    memo: detail.memo,
  });
  expect(mocks.request.mock.calls).toEqual([
    ['/api/links/7'],
    [
      '/api/links/7',
      { method: 'PUT', body: buildPutLinkBody(detail, { title: 'New', folderId: 5 }) },
    ],
  ]);
});

it.each([
  [undefined, 404],
  [false, 403],
])('leaves the link alone when detail has isOwner=%s', async (isOwner, status) => {
  mocks.request.mockResolvedValueOnce({ ...detail, isOwner });
  await expect(putManageLinkTitle(7, 'New')).rejects.toMatchObject({ status });
  expect(mocks.request).toHaveBeenCalledExactlyOnceWith('/api/links/7');
});

it('makes no write when the detail request fails or the session changes before PUT', async () => {
  mocks.request.mockRejectedValueOnce(new ApiHttpError(500));
  await expect(putManageLinkTitle(7, 'New')).rejects.toMatchObject({ status: 500 });
  mocks.request.mockResolvedValueOnce(detail);
  mocks.assertSession.mockImplementationOnce(() => {
    throw new AuthRequiredError();
  });
  await expect(putManageLinkTitle(7, 'New')).rejects.toBeInstanceOf(AuthRequiredError);
  expect(mocks.request.mock.calls).toEqual([['/api/links/7'], ['/api/links/7']]);
});

it('projects member detail and its actions to the management fields', async () => {
  const action = {
    id: 1,
    title: 'Action',
    completedAt: null,
    reminderAt: null,
    repeatUntil: null,
    repeatDays: ['MONDAY'],
    repeatTime: '08:00',
  };
  mocks.request.mockResolvedValue({
    ...detail,
    isOwner: false,
    actions: [{ ...action, ownerId: 42 }],
  });
  expect(await getManageLink(7)).toEqual({
    id: 7,
    url: detail.url,
    title: detail.title,
    memo: detail.memo,
    folderId: 4,
    folderName: detail.folderName,
    folderEmoji: detail.folderEmoji,
    createdAt: detail.createdAt,
    isOwner: false,
    actions: [action],
  });
});

it('patches only the memo or folder and never includes a title in the result', async () => {
  mocks.request.mockResolvedValue({ ...detail, memo: null, folderId: null });
  expect(await patchManageLink(7, { memo: '  ' })).toEqual({ folderId: null, memo: null });
  expect(await patchManageLink(7, { folderId: null })).toEqual({ folderId: null, memo: null });
  expect(mocks.request.mock.calls).toEqual([
    ['/api/links/7', { method: 'PATCH', body: { memo: '' } }],
    ['/api/links/7', { method: 'PATCH', body: { folderId: 0 } }],
  ]);
});

it('maps completion without sending the link id or repeating fields', async () => {
  const completeAt = '2026-01-01T12:00:00Z';
  mocks.request.mockResolvedValue({ completeAt });
  expect(await setActionCompleted(5, true)).toBe(completeAt);
  expect(mocks.request).toHaveBeenCalledExactlyOnceWith('/api/actions/5/completed', {
    method: 'PUT',
    body: { isCompleted: true },
  });
});

it.each(['TODO_400_0009', 'ACTION_400_0009'])(
  'reports past-time for the %s error code',
  async (code) => {
    mocks.request.mockRejectedValueOnce(new ApiHttpError(400, code));
    expect(
      await runActionSteps(7, [
        { kind: 'create', draftId: 'late', title: 'Late', reminderAt: '2026-01-01T12:00:00Z' },
      ]),
    ).toEqual({ status: 'past-time', done: 0, created: [], failedStep: 0 });
  },
);

it('sends action steps in order and reports only the steps before the first failure', async () => {
  const reminderAt = '2026-01-01T12:00:00Z';
  mocks.request
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ id: 3 })
    .mockRejectedValueOnce(new ApiHttpError(400, 'TODO_400_0009'));
  expect(
    await runActionSteps(7, [
      { kind: 'delete', actionId: 1 },
      { kind: 'update', actionId: 2, title: ' Update ', reminderAt: null },
      { kind: 'create', draftId: 'new', title: 'Create', reminderAt: null },
      { kind: 'create', draftId: 'late', title: 'Late', reminderAt },
      { kind: 'create', draftId: 'next', title: 'Next', reminderAt: null },
    ]),
  ).toEqual({ status: 'past-time', done: 3, created: [{ draftId: 'new', id: 3 }], failedStep: 3 });
  const body = {
    linkId: 7,
    reminderAt: null,
    repeatUntil: null,
    repeatDays: null,
    repeatTime: null,
    repeatTimezone: null,
  };
  expect(mocks.request.mock.calls).toEqual([
    ['/api/actions/1', { method: 'DELETE' }],
    ['/api/actions/2', { method: 'PUT', body: { ...body, title: 'Update' } }],
    ['/api/actions', { method: 'POST', body: { ...body, title: 'Create' } }],
    ['/api/actions', { method: 'POST', body: { ...body, title: 'Late', reminderAt } }],
  ]);
});
