import { beforeEach, expect, it, vi } from 'vitest';
import { settingsKeys } from '@/features/settings/settings-keys';
import { registerSaveEntries, toEntryMessage, toMenuEntryMessage } from './save-entries';

const browser = vi.hoisted(() => ({
  runtime: { onInstalled: { addListener: vi.fn() } },
  commands: { onCommand: { addListener: vi.fn() } },
  contextMenus: {
    create: vi.fn(),
    removeAll: vi.fn(),
    onClicked: { addListener: vi.fn() },
  },
  tabs: { sendMessage: vi.fn() },
  action: { openPopup: vi.fn() },
  storage: { sync: { get: vi.fn(), onChanged: { addListener: vi.fn() } } },
}));
vi.mock('wxt/browser', () => ({ browser }));

beforeEach(() => {
  vi.resetAllMocks();
  browser.contextMenus.removeAll.mockResolvedValue(undefined);
  browser.contextMenus.create.mockImplementation((_item, callback: () => void) => callback());
  browser.storage.sync.get.mockResolvedValue({});
  browser.tabs.sendMessage.mockResolvedValue(undefined);
  browser.action.openPopup.mockResolvedValue(undefined);
});

it.each([
  ['save-page', 'page'],
  ['save-link-under-cursor', 'cursor-link'],
])('maps the %s command to a %s entry', (command, entry) => {
  expect(toEntryMessage(command)).toEqual({ type: 'save/entry', entry });
});

it('ignores other commands', () => {
  expect(toEntryMessage('_execute_action')).toBeUndefined();
});

it.each(['http://example.com/link', 'https://example.com/link'])('maps a click for %s', (url) => {
  expect(toMenuEntryMessage({ menuItemId: 'save-link', linkUrl: url })).toEqual({
    type: 'save/entry',
    entry: 'menu-link',
    url,
  });
});

it.each([undefined, 'mailto:user@example.com', 'tel:123', 'javascript:void(0)'])(
  'ignores a click with linkUrl %s',
  (linkUrl) => {
    expect(toMenuEntryMessage({ menuItemId: 'save-link', linkUrl })).toBeUndefined();
  },
);

it('ignores other menu items', () => {
  expect(
    toMenuEntryMessage({ menuItemId: 'other', linkUrl: 'https://example.com' }),
  ).toBeUndefined();
});

it('replaces the menu with one HTTP(S) link item on installation or update', async () => {
  const removal = Promise.withResolvers<void>();
  browser.contextMenus.removeAll.mockReturnValue(removal.promise);
  registerSaveEntries();
  const install = browser.runtime.onInstalled.addListener.mock.lastCall?.[0];

  const installed = install({ reason: 'update' });
  await vi.waitFor(() => expect(browser.contextMenus.removeAll).toHaveBeenCalledOnce());
  expect(browser.contextMenus.create).not.toHaveBeenCalled();
  removal.resolve();
  await installed;
  expect(browser.contextMenus.create).toHaveBeenCalledExactlyOnceWith(
    {
      id: 'save-link',
      title: 'ArcaLinki에 저장',
      contexts: ['link'],
      targetUrlPatterns: ['http://*/*', 'https://*/*'],
    },
    expect.any(Function),
  );
});

it('removes the menu and ignores entries while the mate is disabled', async () => {
  browser.storage.sync.get.mockResolvedValue({ [settingsKeys.enabled]: false });
  registerSaveEntries();
  const change = browser.storage.sync.onChanged.addListener.mock.lastCall?.[0];
  const command = browser.commands.onCommand.addListener.mock.lastCall?.[0];
  const click = browser.contextMenus.onClicked.addListener.mock.lastCall?.[0];

  await change({ [settingsKeys.enabled]: { newValue: false } });
  expect(browser.contextMenus.removeAll).toHaveBeenCalledOnce();
  expect(browser.contextMenus.create).not.toHaveBeenCalled();
  await command('save-page', { id: 1 });
  await click({ menuItemId: 'save-link', linkUrl: 'https://example.com' }, { id: 1 });
  expect(browser.tabs.sendMessage).not.toHaveBeenCalled();
  expect(browser.action.openPopup).not.toHaveBeenCalled();
});

it('sends commands and menu clicks to the given tab’s top frame only', async () => {
  registerSaveEntries();
  const command = browser.commands.onCommand.addListener.mock.lastCall?.[0];
  const click = browser.contextMenus.onClicked.addListener.mock.lastCall?.[0];
  const url = 'https://example.com/link';

  await command('save-page', { id: 1 });
  await command('save-link-under-cursor', { id: 2 });
  await click({ menuItemId: 'save-link', linkUrl: url, frameId: 8 }, { id: 3 });

  expect(browser.tabs.sendMessage.mock.calls).toEqual([
    [1, { type: 'save/entry', entry: 'page' }, { frameId: 0 }],
    [2, { type: 'save/entry', entry: 'cursor-link' }, { frameId: 0 }],
    [3, { type: 'save/entry', entry: 'menu-link', url }, { frameId: 0 }],
  ]);
});

it('sends nothing without a tab ID or a valid entry', () => {
  registerSaveEntries();
  const command = browser.commands.onCommand.addListener.mock.lastCall?.[0];
  const click = browser.contextMenus.onClicked.addListener.mock.lastCall?.[0];

  command('save-page');
  command('save-link-under-cursor', {});
  click({ menuItemId: 'save-link', linkUrl: 'https://example.com' }, {});
  click({ menuItemId: 'save-link', linkUrl: 'mailto:user@example.com' }, { id: 1 });

  expect(browser.tabs.sendMessage).not.toHaveBeenCalled();
});

it.each([
  [undefined, false],
  [{ handled: true }, false],
  [{ handled: false }, true],
])('opens the popup only for an explicit unhandled response (%j)', async (response, open) => {
  browser.tabs.sendMessage.mockResolvedValueOnce(response);
  registerSaveEntries();
  const command = browser.commands.onCommand.addListener.mock.lastCall?.[0];

  await command('save-page', { id: 1 });

  expect(browser.action.openPopup).toHaveBeenCalledTimes(open ? 1 : 0);
});

it('opens the popup without a link payload when delivery is rejected', async () => {
  browser.tabs.sendMessage.mockRejectedValueOnce(new Error('No receiver'));
  registerSaveEntries();
  const click = browser.contextMenus.onClicked.addListener.mock.lastCall?.[0];

  await click({ menuItemId: 'save-link', linkUrl: 'https://example.com/link' }, { id: 1 });

  expect(browser.action.openPopup).toHaveBeenCalledExactlyOnceWith();
});
