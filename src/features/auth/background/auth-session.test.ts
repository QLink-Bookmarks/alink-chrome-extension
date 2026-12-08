import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }));
vi.mock('./auth-storage', () => ({ readAuthRecord: storage.read, writeAuthRecord: storage.write }));
vi.mock('@/lib/api/api-config', () => ({
  apiBaseUrl: 'https://api.example.test',
  requestTimeoutMs: 15_000,
}));

const fetcher = vi.fn<typeof fetch>();
const refreshPath = '/api/auth/token/refresh/web';

function envelope(status: number, data?: object, code?: string) {
  return Response.json(
    { success: status < 400, data, error: code ? { code } : undefined },
    { status },
  );
}

function access(user = 'a', lifetime = 900, offset = 0) {
  const iat = Math.floor(Date.now() / 1_000) + offset;
  const claims = btoa(JSON.stringify({ sub: user, iat, exp: iat + lifetime }));
  return envelope(201, { accessToken: `.${claims}.` });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accept) => {
    resolve = accept;
  });
  return { promise, resolve };
}

async function modules() {
  const auth = await import('./auth-session');
  const { signOut } = await import('./sign-out');
  const { apiRequest } = await import('@/lib/api/api-client');
  const { registerUserDataCleaner } = await import('./user-data-cleaners');
  return { ...auth, signOut, apiRequest, registerUserDataCleaner };
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  storage.read.mockReset().mockResolvedValue(undefined);
  storage.write.mockReset().mockResolvedValue(undefined);
  fetcher.mockReset();
  vi.stubGlobal('fetch', fetcher);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('background auth', () => {
  it('cleans before publishing an account change and continues after a cleaner fails', async () => {
    const { refreshAuthNow, registerUserDataCleaner, onAuthChange, getAuthView } = await modules();
    const calls: string[] = [];
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    registerUserDataCleaner('broken', async () => {
      calls.push('broken');
      throw new Error();
    });
    registerUserDataCleaner('working', async () => {
      calls.push('cleaned');
    });
    const listener = vi.fn(() => calls.push('changed'));
    onAuthChange(listener);
    fetcher
      .mockResolvedValueOnce(access())
      .mockResolvedValueOnce(access())
      .mockResolvedValueOnce(access('b'))
      .mockResolvedValueOnce(envelope(401, undefined, 'AUTH_401_0007'));
    await refreshAuthNow();
    await refreshAuthNow();
    expect(listener).toHaveBeenCalledTimes(1);
    await refreshAuthNow();
    expect(listener).toHaveBeenLastCalledWith(
      { status: 'signed-in', userId: 'b' },
      { status: 'signed-in', userId: 'a' },
    );
    await refreshAuthNow();
    expect(calls).toEqual([
      'changed',
      'broken',
      'cleaned',
      'changed',
      'broken',
      'cleaned',
      'changed',
    ]);
    expect(await getAuthView()).toEqual({ status: 'signed-out', session: 2 });
  });

  it.each([403, 404, 500, 200, 201])(
    'preserves authentication on a non-auth failure (%s)',
    async (status) => {
      const { refreshAuthNow, getAuthView, registerUserDataCleaner } = await modules();
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const cleaner = vi.fn();
      registerUserDataCleaner('probe', cleaner);
      const malformed =
        status === 201
          ? { accessToken: `.${btoa(JSON.stringify({ iat: 0, exp: 900 }))}.` }
          : undefined;
      fetcher.mockResolvedValueOnce(access()).mockResolvedValueOnce(envelope(status, malformed));
      await refreshAuthNow();
      await refreshAuthNow();
      expect(await getAuthView()).toEqual({ status: 'signed-in', session: 0 });
      expect(cleaner).not.toHaveBeenCalled();
    },
  );

  it('keeps a timed-out refresh in flight and recognizes the late response', async () => {
    const { refreshAuthNow, getAuthView, whenAuthSettled } = await modules();
    const reply = deferred<Response>();
    fetcher.mockReturnValue(reply.promise);
    const refreshing = refreshAuthNow();
    await vi.advanceTimersByTimeAsync(15_000);
    await refreshing;
    expect(await whenAuthSettled()).toEqual({ status: 'checking' });
    expect(await getAuthView()).toEqual({ status: 'checking', session: 0, checkFailed: true });
    await refreshAuthNow();
    expect(fetcher).toHaveBeenCalledTimes(1);
    reply.resolve(access());
    await vi.advanceTimersByTimeAsync(0);
    expect(await getAuthView()).toEqual({ status: 'signed-in', session: 0 });
  });

  it('reads the current auth view without starting an initial or overdue refresh', async () => {
    const { peekAuthView, refreshAuthNow } = await modules();
    expect(await peekAuthView()).toEqual({ status: 'checking', session: 0 });
    expect(fetcher).not.toHaveBeenCalled();

    fetcher.mockResolvedValueOnce(access());
    await refreshAuthNow();
    await vi.advanceTimersByTimeAsync(900_000);

    expect(await peekAuthView()).toEqual({ status: 'signed-in', session: 0 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('recovers a failed startup check after thirty seconds', async () => {
    const { startAuth, getAuthView, apiRequest, whenAuthSettled } = await modules();
    fetcher.mockRejectedValueOnce(new TypeError()).mockResolvedValueOnce(access());
    await startAuth();
    await whenAuthSettled();
    expect(await getAuthView()).toMatchObject({ status: 'checking', checkFailed: true });
    await expect(apiRequest('/api/users/me')).rejects.toMatchObject({ name: 'ApiNetworkError' });
    await vi.advanceTimersByTimeAsync(29_999);
    await getAuthView();
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await getAuthView();
    await whenAuthSettled();
    expect(await getAuthView()).toEqual({ status: 'signed-in', session: 0 });
  });

  it('uses a minute for automatic signed-out checks and five seconds for fresh checks', async () => {
    const { refreshAuthNow, getAuthView, whenAuthSettled } = await modules();
    const rejected = () => envelope(401, undefined, 'AUTH_401_0005');
    fetcher
      .mockResolvedValueOnce(rejected())
      .mockResolvedValueOnce(rejected())
      .mockResolvedValueOnce(rejected())
      .mockResolvedValueOnce(access());
    await refreshAuthNow();
    await getAuthView(true);
    await getAuthView(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(59_999);
    await getAuthView();
    expect(fetcher).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await getAuthView();
    await whenAuthSettled();
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(await getAuthView(true)).toMatchObject({ status: 'signed-in' });
    await getAuthView(true);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it.each([-1800, 1800])('uses token lifetime despite clock offset (%s)', async (offset) => {
    const { getAuthView, refreshAuthNow, whenAuthSettled } = await modules();
    fetcher
      .mockResolvedValueOnce(access('a', 900, offset))
      .mockResolvedValueOnce(access('a', 900, offset));
    await refreshAuthNow();
    await vi.advanceTimersByTimeAsync(899_999);
    await getAuthView();
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await getAuthView();
    await whenAuthSettled();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('retries an authenticated API only once without changing state on a second rejection', async () => {
    const { refreshAuthNow, apiRequest, getAuthView } = await modules();
    const invalid = () => envelope(401, undefined, 'AUTH_401_0001');
    fetcher
      .mockResolvedValueOnce(access())
      .mockResolvedValueOnce(invalid())
      .mockResolvedValueOnce(access())
      .mockResolvedValueOnce(invalid());
    await refreshAuthNow();
    await expect(apiRequest('/api/users/me')).rejects.toMatchObject({ name: 'AuthRequiredError' });
    expect(fetcher.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      refreshPath,
      '/api/users/me',
      refreshPath,
      '/api/users/me',
    ]);
    expect(await getAuthView()).toEqual({ status: 'signed-in', session: 0 });
  });

  it('ignores a late request and refresh from before logout', async () => {
    const { refreshAuthNow, apiRequest, signOut, getAuthView } = await modules();
    const api = deferred<Response>();
    const refresh = deferred<Response>();
    fetcher
      .mockResolvedValueOnce(access())
      .mockReturnValueOnce(api.promise)
      .mockReturnValueOnce(refresh.promise)
      .mockResolvedValueOnce(envelope(200));
    await refreshAuthNow();
    const requesting = expect(apiRequest('/api/users/me')).rejects.toMatchObject({
      name: 'AuthRequiredError',
    });
    await vi.advanceTimersByTimeAsync(0);
    const refreshing = refreshAuthNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(await signOut()).toEqual({ ok: true });
    api.resolve(envelope(200, {}));
    refresh.resolve(access());
    await Promise.all([requesting, refreshing]);
    expect(await getAuthView()).toEqual({ status: 'signed-out', session: 1 });
  });

  it('reports successful logout if a concurrent refresh already ended the session', async () => {
    const { refreshAuthNow, signOut, getAuthView, registerUserDataCleaner } = await modules();
    const reply = deferred<Response>();
    const cleaner = vi.fn(async () => undefined);
    registerUserDataCleaner('probe', cleaner);
    fetcher
      .mockResolvedValueOnce(access())
      .mockReturnValueOnce(reply.promise)
      .mockResolvedValueOnce(envelope(401, undefined, 'AUTH_401_0006'));
    await refreshAuthNow();
    const signingOut = signOut();
    await vi.advanceTimersByTimeAsync(0);
    await refreshAuthNow();
    reply.resolve(envelope(200));
    expect(await signingOut).toEqual({ ok: true });
    expect(await getAuthView()).toEqual({ status: 'signed-out', session: 1 });
    expect(cleaner).toHaveBeenCalledTimes(1);
  });

  it('restores state silently, then obtains the missing access token for logout', async () => {
    storage.read.mockResolvedValue({
      status: 'signed-in',
      userId: 'a',
      session: 3,
      checkDueAt: Date.now() + 900_000,
      lastAttemptAt: Date.now(),
    });
    const { getAuthView, onAuthChange, signOut } = await modules();
    const listener = vi.fn();
    onAuthChange(listener);
    expect(await getAuthView()).toEqual({ status: 'signed-in', session: 3 });
    expect(fetcher).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
    fetcher
      .mockResolvedValueOnce(access())
      .mockResolvedValueOnce(envelope(404, undefined, 'USER_404_0001'));
    expect(await signOut()).toEqual({ ok: true });
    expect(await getAuthView()).toEqual({ status: 'signed-out', session: 4 });
    expect(fetcher.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      refreshPath,
      '/api/auth/signout',
    ]);
    expect(storage.write.mock.lastCall?.[0]).toEqual({
      status: 'signed-out',
      session: 4,
      checkDueAt: expect.any(Number),
      lastAttemptAt: expect.any(Number),
    });
  });
});
