import { browser, type Browser } from 'wxt/browser';
import { readMateEnabled, settingsKeys } from '@/features/settings/settings-keys';
import { isHttpUrl } from '@/lib/url/normalize-url';
import { saveEntry, type SaveEntryMessage, type SaveEntryResult } from '../messages';

const saveLinkMenuId = 'save-link';

export function toEntryMessage(command: string): SaveEntryMessage | undefined {
  if (command === 'save-page') return { type: saveEntry, entry: 'page' };
  if (command === 'save-link-under-cursor') return { type: saveEntry, entry: 'cursor-link' };
}

export function toMenuEntryMessage(
  info: Pick<Browser.contextMenus.OnClickData, 'menuItemId' | 'linkUrl'>,
): SaveEntryMessage | undefined {
  const { menuItemId, linkUrl } = info;
  if (menuItemId === saveLinkMenuId && linkUrl && isHttpUrl(linkUrl)) {
    return { type: saveEntry, entry: 'menu-link', url: linkUrl };
  }
}

async function sendEntryMessage(tabId: number | undefined, message: SaveEntryMessage | undefined) {
  if (tabId === undefined || !message) return;
  if (!readMateEnabled(await browser.storage.sync.get(settingsKeys.enabled))) return;
  const result: SaveEntryResult | undefined = await browser.tabs
    .sendMessage(tabId, message, { frameId: 0 })
    .catch(() => ({ handled: false }));
  if (
    result?.handled === false &&
    readMateEnabled(await browser.storage.sync.get(settingsKeys.enabled))
  ) {
    await browser.action.openPopup().catch(() => undefined);
  }
}

export function registerSaveEntries(): void {
  let menuUpdate = Promise.resolve();
  function syncMenu() {
    menuUpdate = menuUpdate
      .then(async () => {
        const enabled = readMateEnabled(await browser.storage.sync.get(settingsKeys.enabled));
        await browser.contextMenus.removeAll();
        if (!enabled) return;
        await new Promise<void>((resolve) => {
          browser.contextMenus.create(
            {
              id: saveLinkMenuId,
              title: 'ArcaLinki에 저장',
              contexts: ['link'],
              targetUrlPatterns: ['http://*/*', 'https://*/*'],
            },
            () => {
              void browser.runtime.lastError;
              resolve();
            },
          );
        });
      })
      .catch(() => undefined);
    return menuUpdate;
  }

  browser.runtime.onInstalled.addListener(syncMenu);
  browser.storage.sync.onChanged.addListener((changes) => {
    if (changes[settingsKeys.enabled]) return syncMenu();
  });
  browser.commands.onCommand.addListener((command, tab) => {
    return sendEntryMessage(tab?.id, toEntryMessage(command)).catch(() => undefined);
  });
  browser.contextMenus.onClicked.addListener((info, tab) => {
    return sendEntryMessage(tab?.id, toMenuEntryMessage(info)).catch(() => undefined);
  });
}
