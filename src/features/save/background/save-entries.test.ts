import { beforeEach, expect, it, vi } from 'vitest';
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
}));
vi.mock('wxt/browser', () => ({ browser }));

beforeEach(() => {
  vi.resetAllMocks();
  browser.contextMenus.removeAll.mockResolvedValue(undefined);
  browser.tabs.sendMessage.mockResolvedValue(undefined);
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

  install({ reason: 'update' });
  expect(browser.contextMenus.removeAll).toHaveBeenCalledOnce();
  expect(browser.contextMenus.create).not.toHaveBeenCalled();
  removal.resolve();
  await removal.promise;
  expect(browser.contextMenus.create).toHaveBeenCalledExactlyOnceWith({
    id: 'save-link',
    title: 'ALink에 저장',
    contexts: ['link'],
    targetUrlPatterns: ['http://*/*', 'https://*/*'],
  });
});

it('sends commands and menu clicks to the given tab’s top frame only', () => {
  registerSaveEntries();
  const command = browser.commands.onCommand.addListener.mock.lastCall?.[0];
  const click = browser.contextMenus.onClicked.addListener.mock.lastCall?.[0];
  const url = 'https://example.com/link';

  command('save-page', { id: 1 });
  command('save-link-under-cursor', { id: 2 });
  click({ menuItemId: 'save-link', linkUrl: url, frameId: 8 }, { id: 3 });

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

it('silently drops a delivery when there is no receiver', async () => {
  const failedDelivery = Promise.reject(new Error('No receiver'));
  const catchDelivery = vi.spyOn(failedDelivery, 'catch');
  browser.tabs.sendMessage.mockReturnValueOnce(failedDelivery);
  registerSaveEntries();
  const command = browser.commands.onCommand.addListener.mock.lastCall?.[0];

  command('save-page', { id: 1 });

  expect(catchDelivery).toHaveBeenCalledOnce();
  await expect(catchDelivery.mock.results[0]?.value).resolves.toBeUndefined();
});
