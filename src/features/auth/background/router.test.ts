import { beforeEach, expect, it, vi } from 'vitest';

const browser = vi.hoisted(() => ({
  runtime: { id: 'extension-id', onMessage: { addListener: vi.fn() }, sendMessage: vi.fn() },
  tabs: { query: vi.fn(), sendMessage: vi.fn() },
}));
vi.mock('wxt/browser', () => ({ browser }));

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
});

it('ignores foreign and unknown messages and exposes only the public auth view', async () => {
  vi.doMock('./auth-session', () => ({
    getAuthView: async () => ({ status: 'signed-in', session: 8 }),
    onAuthViewChange: vi.fn(),
  }));
  const { registerAuthMessages } = await import('./auth-messages');
  const { startMessageRouter } = await import('./router');
  startMessageRouter();
  registerAuthMessages();
  const listener = browser.runtime.onMessage.addListener.mock.lastCall?.[0];
  const respond = vi.fn();
  const sender = { id: 'extension-id' };
  expect(listener({ type: 'auth/get-state' }, { id: 'foreign' }, respond)).toBeUndefined();
  expect(listener({ type: 'auth/get-state', fresh: 1 }, sender, respond)).toBeUndefined();
  expect(listener({ type: 'unknown' }, sender, respond)).toBeUndefined();
  expect(listener(null, sender, respond)).toBeUndefined();
  expect(respond).not.toHaveBeenCalled();
  expect(listener({ type: 'auth/get-state' }, sender, respond)).toBe(true);
  await vi.waitFor(() => expect(respond).toHaveBeenCalledWith({ status: 'signed-in', session: 8 }));
});

it('broadcasts across tabs and extension pages when some have no receiver', async () => {
  const { broadcast } = await import('./broadcast');
  browser.runtime.sendMessage.mockRejectedValue(new Error());
  browser.tabs.query.mockResolvedValue([{ id: 1 }, {}, { id: 2 }]);
  browser.tabs.sendMessage.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(undefined);
  const state = { type: 'auth/changed', status: 'signed-out', session: 1 };
  await broadcast(state);
  expect(browser.runtime.sendMessage).toHaveBeenCalledWith(state);
  expect(browser.tabs.sendMessage.mock.calls).toEqual([
    [1, state],
    [2, state],
  ]);
});
