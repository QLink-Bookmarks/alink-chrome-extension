import { beforeEach, describe, expect, it, vi } from 'vitest';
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
vi.mock('./index-api', () => ({ buildIndex: mocks.build }));

const url = 'https://example.com';
const oldIndex: UrlIndex = {
  version: 1,
  accountId: 'A',
  builtAt: 0,
  folders: {},
  entries: {
    [url]: [{ linkId: 1, folderId: null, savedAt: '2026-01-01T00:00:00Z', openActions: 0 }],
  },
};

async function setup() {
  const { registerUrlIndex } = await import('./url-index');
  registerUrlIndex();
  return mocks.register.mock.calls[0]![1];
}

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  mocks.state.mockResolvedValue({ status: 'signed-in', userId: 'A' });
  mocks.set.mockResolvedValue(undefined);
  mocks.remove.mockResolvedValue(undefined);
});

describe('persisting the URL index', () => {
  it('keeps the previous index when saving the new value exceeds quota', async () => {
    mocks.get.mockResolvedValue({ urlIndex: oldIndex });
    mocks.build.mockResolvedValue({ ...oldIndex, builtAt: Date.now(), entries: {} });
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
  });

  it('announces replacement and clearing with only the message type', async () => {
    mocks.get.mockResolvedValue({});
    mocks.build.mockResolvedValue({ ...oldIndex, builtAt: Date.now() });
    const lookup = await setup();
    expect(await lookup({ url })).toEqual({ status: 'unknown' });
    await vi.waitFor(() => expect(mocks.broadcast).toHaveBeenCalledTimes(1));
    expect(await lookup({ url })).toMatchObject({ status: 'saved' });
    await mocks.cleaner.mock.calls[0]![1]();
    expect(mocks.remove).toHaveBeenCalledWith(['urlIndex', 'urlIndexBuild']);
    expect(mocks.broadcast.mock.calls).toEqual([
      [{ type: urlIndexChanged }],
      [{ type: urlIndexChanged }],
    ]);
  });
});
