import { beforeEach, expect, it, vi } from 'vitest';
import { ApiHttpError, ApiNetworkError, AuthRequiredError } from '@/lib/api/api-error';
import { saveLink, saveOptions } from '../messages';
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
}));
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

function handler(type: string): (input: Record<string, unknown>) => Promise<unknown> {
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
  registerSaveMessages();
});

it('fetches save options without passing page data to either server request', async () => {
  const folders = [{ id: 6, name: '공유', emoji: null }];
  const providers = [
    {
      key: 'CLAUDE',
      label: 'Claude',
      kind: 'claude',
      models: ['claude-sonnet'],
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
  { kind: 'ai', provider: { userProviderId: 4, modelId: 5 }, generateTodo: 'false' },
])('rejects invalid save input before reaching the API (%j)', async (invalid) => {
  expect(await handler(saveLink)({ ...draft, ...invalid })).toEqual({ status: 'failed' });
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
});

it('returns the selected folder without waiting for the saved link to be indexed', async () => {
  mocks.refresh.mockReturnValue(new Promise(() => undefined));
  const input = {
    ...draft,
    kind: 'ai',
    title: ` ${'가'.repeat(300)} `,
    folderId: 6,
    actionTitle: '가'.repeat(50),
    provider: { userProviderId: 4, modelId: 5 },
  };

  expect(await handler(saveLink)(input)).toEqual({ status: 'saved', folderId: 6 });
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(input);
  expect(mocks.refresh).toHaveBeenCalledExactlyOnceWith(24);
});

it.each([
  [new AuthRequiredError(), 'signed-out'],
  [new ApiNetworkError(), 'failed'],
  [new ApiHttpError(400, 'LINK_TITLE_OVER_MAX'), 'failed'],
])('returns only the status when saving fails (%s)', async (error, status) => {
  mocks.save.mockRejectedValueOnce(error);
  expect(await handler(saveLink)(draft)).toEqual({ status });
  expect(mocks.refresh).not.toHaveBeenCalled();
});
