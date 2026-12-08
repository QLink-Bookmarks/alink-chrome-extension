import { browser, type Browser } from 'wxt/browser';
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
  const result: SaveEntryResult | undefined = await browser.tabs
    .sendMessage(tabId, message, { frameId: 0 })
    .catch(() => ({ handled: false }));
  if (result?.handled === false) await browser.action.openPopup().catch(() => undefined);
}

export function registerSaveEntries(): void {
  browser.runtime.onInstalled.addListener(() => {
    void browser.contextMenus.removeAll().then(() => {
      browser.contextMenus.create({
        id: saveLinkMenuId,
        title: 'ALink에 저장',
        contexts: ['link'],
        targetUrlPatterns: ['http://*/*', 'https://*/*'],
      });
    });
  });
  browser.commands.onCommand.addListener((command, tab) => {
    return sendEntryMessage(tab?.id, toEntryMessage(command));
  });
  browser.contextMenus.onClicked.addListener((info, tab) => {
    return sendEntryMessage(tab?.id, toMenuEntryMessage(info));
  });
}
