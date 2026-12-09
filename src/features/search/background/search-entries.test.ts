import { beforeEach, expect, it, vi } from 'vitest';
import { settingsKeys } from '@/features/settings/settings-keys';
import { registerSearchEntries } from './search-entries';

const browser = vi.hoisted(() => ({
  action: { openPopup: vi.fn() },
  commands: { onCommand: { addListener: vi.fn() } },
  storage: { session: { set: vi.fn(), remove: vi.fn() }, sync: { get: vi.fn() } },
  tabs: { sendMessage: vi.fn() },
}));
vi.mock('wxt/browser', () => ({ browser }));

function handleCommand(command: string, tab?: { id: number }): Promise<void> | undefined {
  return browser.commands.onCommand.addListener.mock.lastCall?.[0](command, tab);
}

beforeEach(() => {
  vi.resetAllMocks();
  browser.tabs.sendMessage.mockResolvedValue(undefined);
  browser.storage.sync.get.mockResolvedValue({});
  registerSearchEntries();
});

it('ignores the page search command while the mate is disabled', async () => {
  browser.storage.sync.get.mockResolvedValue({ [settingsKeys.enabled]: false });
  await handleCommand('search-links', { id: 5 });
  expect(browser.tabs.sendMessage).not.toHaveBeenCalled();
  expect(browser.storage.session.set).not.toHaveBeenCalled();
  expect(browser.action.openPopup).not.toHaveBeenCalled();
});

it('ignores commands for other entries', async () => {
  await handleCommand('save-page', { id: 5 });
  expect(browser.tabs.sendMessage).not.toHaveBeenCalled();
  expect(browser.storage.session.set).not.toHaveBeenCalled();
  expect(browser.action.openPopup).not.toHaveBeenCalled();
});

it('sends the search command to the given tab’s top frame and stops when it opens', async () => {
  browser.tabs.sendMessage.mockResolvedValue({ opened: true });
  await handleCommand('search-links', { id: 5 });
  expect(browser.tabs.sendMessage).toHaveBeenCalledExactlyOnceWith(
    5,
    { type: 'search/entry' },
    { frameId: 0 },
  );
  expect(browser.storage.session.set).not.toHaveBeenCalled();
  expect(browser.action.openPopup).not.toHaveBeenCalled();
});

it.each([false, undefined])(
  'marks the popup entry before opening it if content reports opened=%s',
  async (opened) => {
    browser.tabs.sendMessage.mockResolvedValue(opened === undefined ? undefined : { opened });
    const saved = Promise.withResolvers<void>();
    browser.storage.session.set.mockReturnValue(saved.promise);

    const command = handleCommand('search-links', { id: 5 });
    await vi.waitFor(() =>
      expect(browser.storage.session.set).toHaveBeenCalledExactlyOnceWith({
        'search.popupEntry': expect.any(Number),
      }),
    );
    expect(browser.action.openPopup).not.toHaveBeenCalled();
    saved.resolve();
    await command;
    expect(browser.action.openPopup).toHaveBeenCalledOnce();
    expect(browser.storage.session.remove).not.toHaveBeenCalled();
  },
);

it('falls back to the popup when message delivery fails', async () => {
  browser.tabs.sendMessage.mockRejectedValue(new Error('No receiver'));
  await handleCommand('search-links', { id: 5 });
  expect(browser.storage.session.set).toHaveBeenCalledExactlyOnceWith({
    'search.popupEntry': expect.any(Number),
  });
  expect(browser.action.openPopup).toHaveBeenCalledOnce();
});

it('clears the popup entry marker when Chrome cannot open the popup', async () => {
  browser.action.openPopup.mockRejectedValue(new Error('No popup'));
  await handleCommand('search-links', { id: 5 });
  expect(browser.storage.session.remove).toHaveBeenCalledExactlyOnceWith('search.popupEntry');
});
