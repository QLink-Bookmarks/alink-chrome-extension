import { beforeEach, expect, it, vi } from 'vitest';
import { ApiHttpError, ApiNetworkError, AuthRequiredError } from '@/lib/api/api-error';
import { webOrigin } from '@/lib/web-origin';
import { saveCreateFolder, saveLink, saveOpenLink, saveOptions } from '../messages';
import { registerSaveMessages } from './save-messages';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  view: vi.fn(),
  assertSession: vi.fn(),
  register: vi.fn(),
  refresh: vi.fn(),
  folders: vi.fn(),
  providers: vi.fn(),
  save: vi.fn(),
  createFolder: vi.fn(),
  createTab: vi.fn(),
}));
vi.mock('wxt/browser', () => ({ browser: { tabs: { create: mocks.createTab } } }));
vi.mock('@/features/auth/background/auth-session', () => ({
  getAuthState: mocks.auth,
  getAuthView: mocks.view,
  assertAuthSession: mocks.assertSession,
}));
vi.mock('@/features/auth/background/router', () => ({ registerMessageHandler: mocks.register }));
vi.mock('@/features/url-index/background/url-index', () => ({ refreshLink: mocks.refresh }));
vi.mock('./save-api', () => ({
  getSaveFolders: mocks.folders,
  getSaveProviders: mocks.providers,
  createSavedLink: mocks.save,
  createSaveFolder: mocks.createFolder,
}));

const draft = {
  type: saveLink,
  kind: 'save',
  url: 'https://example.com/page',
  title: '제목',
  folderId: null,
  memo: '',
  actionTitle: '',
};

function handler(
  type: string,
): (
  input: Record<string, unknown>,
  sender?: { tab?: { id: number; windowId: number; index: number } },
) => Promise<unknown> | undefined {
  return mocks.register.mock.calls.find(([registered]) => registered === type)?.[1];
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ status: 'signed-in', userId: '12' });
  mocks.view.mockResolvedValue({ status: 'signed-in', session: 2 });
  mocks.folders.mockResolvedValue([]);
  mocks.providers.mockResolvedValue([]);
  mocks.save.mockResolvedValue({ id: 24 });
  mocks.refresh.mockResolvedValue(undefined);
  mocks.createTab.mockResolvedValue(undefined);
  registerSaveMessages();
});

it('fetches save options without passing page data to either server request', async () => {
  const folders = [{ id: 6, name: '공유', emoji: null }];
  const providers = [
    {
      key: 'CLAUDE',
      label: 'Claude',
      kind: 'claude',
      userProviderId: 4,
      modelId: 5,
    },
  ];
  mocks.folders.mockResolvedValue(folders);
  mocks.providers.mockResolvedValue(providers);

  expect(await handler(saveOptions)({ type: saveOptions })).toEqual({
    status: 'ready',
    folders,
    providers,
  });
  expect(mocks.folders).toHaveBeenCalledExactlyOnceWith('12');
  expect(mocks.providers).toHaveBeenCalledExactlyOnceWith();
});

it('allows an account without folders or providers and avoids option calls when signed out', async () => {
  const options = handler(saveOptions);
  expect(await options({ type: saveOptions })).toEqual({
    status: 'ready',
    folders: [],
    providers: [],
  });
  mocks.auth.mockResolvedValue({ status: 'signed-out' });
  expect(await options({ type: saveOptions })).toEqual({ status: 'failed' });
  expect(mocks.folders).toHaveBeenCalledTimes(1);
  expect(mocks.providers).toHaveBeenCalledTimes(1);
});

it.each(['folders', 'providers'] as const)(
  'returns a plain failure and allows retry when %s fail',
  async (source) => {
    mocks[source].mockRejectedValueOnce(new ApiHttpError(500, 'SERVER_ERROR'));
    const options = handler(saveOptions);
    expect(await options({ type: saveOptions })).toEqual({ status: 'failed' });
    expect(await options({ type: saveOptions })).toEqual({
      status: 'ready',
      folders: [],
      providers: [],
    });
  },
);

it('discards options if the auth session changes while loading', async () => {
  mocks.assertSession.mockImplementationOnce(() => {
    throw new AuthRequiredError();
  });
  expect(await handler(saveOptions)({ type: saveOptions })).toEqual({ status: 'failed' });
  expect(mocks.assertSession).toHaveBeenCalledExactlyOnceWith(2);
});

const newFolder = { id: 12, name: '작업 노트', emoji: null };
const createFolderInput = { type: saveCreateFolder, name: ' 작업 노트 ' };

it.each(['', '  ', '가'.repeat(101), 12, undefined])(
  'rejects an invalid folder name (%s) before using the API',
  async (name) => {
    expect(await handler(saveCreateFolder)({ type: saveCreateFolder, name })).toEqual({
      status: 'failed',
    });
    expect(mocks.createFolder).not.toHaveBeenCalled();
  },
);

it('reloads owned folders after creating with the trimmed name', async () => {
  mocks.createFolder.mockResolvedValue(newFolder);
  mocks.folders.mockResolvedValue([newFolder]);
  expect(await handler(saveCreateFolder)({ ...createFolderInput, emoji: '📁' })).toEqual({
    status: 'created',
    folder: newFolder,
    folders: [newFolder],
  });
  expect(mocks.createFolder).toHaveBeenCalledExactlyOnceWith('작업 노트');
  expect(mocks.folders).toHaveBeenCalledExactlyOnceWith('12');
});

it('retains the created folder when reloading the list fails', async () => {
  mocks.createFolder.mockResolvedValue(newFolder);
  mocks.folders.mockRejectedValue(new ApiNetworkError());
  expect(await handler(saveCreateFolder)(createFolderInput)).toEqual({
    status: 'created',
    folder: newFolder,
  });
});

it('discards the created folder if the session changes during the list refresh', async () => {
  mocks.createFolder.mockResolvedValue(newFolder);
  mocks.folders.mockImplementation(async () => {
    mocks.assertSession.mockImplementation(() => {
      throw new AuthRequiredError();
    });
    return [newFolder];
  });
  expect(await handler(saveCreateFolder)(createFolderInput)).toEqual({ status: 'signed-out' });
});

it.each([
  [new ApiHttpError(409, 'FOLDER_409_0001'), 'duplicate'],
  [new AuthRequiredError(), 'signed-out'],
  [new ApiNetworkError(), 'failed'],
  [new ApiHttpError(409, 'UNRELATED_CONFLICT'), 'failed'],
  [new ApiHttpError(500, 'SERVER_ERROR'), 'failed'],
])('returns only a UI status when creating a folder fails (%s)', async (error, status) => {
  mocks.createFolder.mockRejectedValue(error);
  expect(await handler(saveCreateFolder)(createFolderInput)).toEqual({ status });
  expect(mocks.folders).not.toHaveBeenCalled();
});

it.each([
  { kind: 'other' },
  { url: 'file:///page' },
  { url: 'https://' },
  { title: '   ' },
  { title: '가'.repeat(301) },
  { actionTitle: '가'.repeat(51) },
  { folderId: '6' },
  { memo: null },
  { kind: 'ai' },
  { kind: 'ai', provider: { userProviderId: 4, modelId: '5' } },
  { kind: 'ai', provider: { userProviderId: 4, modelId: 5 }, generateAction: 'false' },
])('rejects invalid save input before reaching the API (%j)', async (invalid) => {
  expect(await handler(saveLink)({ ...draft, ...invalid })).toEqual({ status: 'failed' });
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
});

it('returns the selected folder and link ID without waiting for indexing', async () => {
  mocks.refresh.mockReturnValue(new Promise(() => undefined));
  const input = {
    ...draft,
    kind: 'ai',
    title: ` ${'가'.repeat(300)} `,
    folderId: 6,
    actionTitle: '가'.repeat(50),
    provider: { userProviderId: 4, modelId: 5 },
  };

  expect(await handler(saveLink)(input)).toEqual({ status: 'saved', folderId: 6, linkId: 24 });
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(input);
  expect(mocks.refresh).toHaveBeenCalledExactlyOnceWith(24);
});

it('returns the link ID for an ordinary save', async () => {
  expect(await handler(saveLink)(draft)).toEqual({ status: 'saved', folderId: null, linkId: 24 });
});

const sender = { tab: { id: 27, windowId: 4, index: 6 } };

it('opens the link detail beside the sending tab in its own window without a response', () => {
  expect(handler(saveOpenLink)({ type: saveOpenLink, linkId: 12 }, sender)).toBeUndefined();
  expect(mocks.createTab).toHaveBeenCalledExactlyOnceWith({
    url: `${webOrigin}/links/12`,
    windowId: 4,
    index: 7,
    openerTabId: 27,
  });
});

it('ignores a sender without a tab', () => {
  handler(saveOpenLink)({ type: saveOpenLink, linkId: 12 }, {});
  expect(mocks.createTab).not.toHaveBeenCalled();
});

it.each([0, -12, 0.5, '12', 'https://example.com', undefined])(
  'ignores the invalid open-link ID %s',
  (linkId) => {
    handler(saveOpenLink)({ type: saveOpenLink, linkId }, sender);
    expect(mocks.createTab).not.toHaveBeenCalled();
  },
);

it.each([
  [new AuthRequiredError(), 'signed-out'],
  [new ApiNetworkError(), 'failed'],
  [new ApiHttpError(400, 'LINK_TITLE_OVER_MAX'), 'failed'],
])('returns only the status when saving fails (%s)', async (error, status) => {
  mocks.save.mockRejectedValueOnce(error);
  expect(await handler(saveLink)(draft)).toEqual({ status });
  expect(mocks.refresh).not.toHaveBeenCalled();
});
