import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiHttpError } from '@/lib/api/api-error';
import { urlIndexChanged } from '../messages';
import type { UrlIndex } from './index-data';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
  addListener: vi.fn(),
  state: vi.fn(),
  authChange: vi.fn(),
  broadcast: vi.fn(),
  register: vi.fn(),
  cleaner: vi.fn(),
  build: vi.fn(),
  request: vi.fn(),
}));

vi.mock('wxt/browser', () => ({
  browser: {
    runtime: { onStartup: { addListener: mocks.addListener } },
    storage: { local: { get: mocks.get, set: mocks.set, remove: mocks.remove } },
  },
}));
vi.mock('@/features/auth/background/auth-session', () => ({
  getAuthState: mocks.state,
  onAuthChange: mocks.authChange,
}));
vi.mock('@/features/auth/background/broadcast', () => ({ broadcast: mocks.broadcast }));
vi.mock('@/features/auth/background/router', () => ({ registerMessageHandler: mocks.register }));
vi.mock('@/features/auth/background/user-data-cleaners', () => ({
  registerUserDataCleaner: mocks.cleaner,
}));
vi.mock('@/lib/api/api-client', () => ({ apiRequest: mocks.request }));
vi.mock('./index-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./index-api')>()),
  buildIndex: mocks.build,
}));

const url = 'https://example.com';
const oldIndex: UrlIndex = {
  version: 2,
  accountId: 'A',
  builtAt: 0,
  serverVersion: 'old',
  folders: {},
  entries: {
    [url]: [
      {
        linkId: 1,
        title: 'Saved link',
        folderId: null,
        savedAt: '2026-01-01T00:00:00Z',
        openActions: 0,
      },
    ],
  },
};

async function setup() {
  const { registerUrlIndex } = await import('./url-index');
  registerUrlIndex();
  return mocks.register.mock.calls[0]![1];
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  vi.resetAllMocks();
  mocks.state.mockResolvedValue({ status: 'signed-in', userId: 'A' });
  mocks.set.mockResolvedValue(undefined);
  mocks.remove.mockResolvedValue(undefined);
  mocks.request.mockResolvedValue({ version: 'new' });
  mocks.build.mockImplementation(async () => ({ ...oldIndex, serverVersion: null, entries: {} }));
});

describe('persisting the URL index', () => {
  it('discards a version 1 index and builds a titled index once', async () => {
    mocks.get.mockResolvedValue({
      urlIndex: {
        ...oldIndex,
        version: 1,
        entries: {
          [url]: [{ linkId: 1, folderId: null, savedAt: '2026-01-01T00:00:00Z', openActions: 0 }],
        },
      },
    });
    mocks.build.mockResolvedValue({ ...oldIndex, builtAt: Date.now() });
    const lookup = await setup();
    expect(await lookup({ url })).toEqual({ status: 'unknown' });
    expect(mocks.remove).toHaveBeenCalledWith(['urlIndex']);
    await vi.waitFor(() => expect(mocks.broadcast).toHaveBeenCalledTimes(2));
    expect(await lookup({ url })).toMatchObject({
      status: 'saved',
      primary: { title: 'Saved link' },
    });
    expect(mocks.build).toHaveBeenCalledTimes(1);
  });

  it('keeps the previous index when saving the new value exceeds quota', async () => {
    mocks.get.mockResolvedValue({ urlIndex: oldIndex });
    mocks.set.mockImplementation(async (values) => {
      if ('urlIndex' in values) throw new Error('Quota exceeded');
    });
    const lookup = await setup();
    expect(await lookup({ url })).toMatchObject({ status: 'saved' });
    await vi.waitFor(() =>
      expect(mocks.set).toHaveBeenLastCalledWith({
        urlIndexBuild: expect.objectContaining({ failed: true }),
      }),
    );
    expect(await lookup({ url })).toMatchObject({ status: 'saved' });
    expect(mocks.build).toHaveBeenCalledTimes(1);
    expect(mocks.broadcast).not.toHaveBeenCalled();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 300_001);
    expect(await lookup({ url })).toMatchObject({ status: 'saved' });
    await vi.waitFor(() => expect(mocks.build).toHaveBeenCalledTimes(2));
  });

  it('announces replacement and clearing with only the message type', async () => {
    mocks.get.mockResolvedValue({});
    mocks.build.mockResolvedValue({ ...oldIndex, builtAt: Date.now() });
    const lookup = await setup();
    expect(await lookup({ url })).toEqual({ status: 'unknown' });
    await vi.waitFor(() => expect(mocks.broadcast).toHaveBeenCalledTimes(1));
    expect(await lookup({ url })).toMatchObject({ status: 'saved' });
    await mocks.cleaner.mock.calls[0]![1]();
    expect(mocks.remove).toHaveBeenCalledWith(['urlIndex', 'urlIndexBuild', 'urlIndexCheck']);
    expect(mocks.broadcast.mock.calls).toEqual([
      [{ type: urlIndexChanged }],
      [{ type: urlIndexChanged }],
    ]);
  });
});

describe('checking the URL index version', () => {
  it.each([
    ['a missing user', new ApiHttpError(404, 'LINK_404_0002')],
    ['an API missing from the server', new ApiHttpError(400, 'COM_400_0001')],
    ['a missing route', new ApiHttpError(404)],
    ['a missing value', {}],
    ['a non-string value', { version: 1 }],
    ['an empty value', { version: '' }],
  ])('keeps the previous index for %s', async (_name, response) => {
    mocks.get.mockResolvedValue({ urlIndex: oldIndex });
    mocks.request.mockImplementation(async () => {
      if (response instanceof Error) throw response;
      return response;
    });
    const lookup = await setup();
    expect(await lookup({ url })).toMatchObject({ status: 'saved' });
    await vi.waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(1));
    expect(await lookup({ url })).toMatchObject({ status: 'saved' });
    expect(mocks.request).toHaveBeenCalledWith('/api/links/version', {
      signal: expect.any(AbortSignal),
    });
    expect(mocks.build).not.toHaveBeenCalled();
    expect(mocks.broadcast).not.toHaveBeenCalled();
    expect(mocks.set).toHaveBeenCalledTimes(1);
  });

  it('checks when the clock moves behind the previous check', async () => {
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now);
    mocks.get.mockResolvedValue({
      urlIndex: oldIndex,
      urlIndexCheck: { accountId: 'A', checkedAt: now + 1 },
    });
    mocks.request.mockResolvedValue({ version: 'old' });
    const lookup = await setup();
    expect(await lookup({ url })).toMatchObject({ status: 'saved' });
    await vi.waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(1));
    expect(mocks.set).toHaveBeenCalledWith({ urlIndexCheck: { accountId: 'A', checkedAt: now } });
    expect(mocks.build).not.toHaveBeenCalled();
  });

  it('rebuilds on the next check when the version read after a build fails', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    mocks.get.mockResolvedValue({ urlIndex: oldIndex });
    mocks.request
      .mockResolvedValueOnce({ version: 'new' })
      .mockRejectedValueOnce(new ApiHttpError(500));
    const lookup = await setup();
    expect(await lookup({ url })).toMatchObject({ status: 'saved' });
    await vi.waitFor(() => expect(mocks.broadcast).toHaveBeenCalledTimes(1));
    expect(mocks.set).toHaveBeenLastCalledWith({
      urlIndex: expect.objectContaining({ serverVersion: null }),
      urlIndexBuild: expect.any(Object),
    });
    vi.mocked(Date.now).mockReturnValue(301_000);
    expect(await lookup({ url })).toEqual({ status: 'not-saved' });
    await vi.waitFor(() => expect(mocks.broadcast).toHaveBeenCalledTimes(2));
    expect(mocks.set).toHaveBeenLastCalledWith({
      urlIndex: expect.objectContaining({ serverVersion: 'new' }),
      urlIndexBuild: expect.any(Object),
    });
  });
});
