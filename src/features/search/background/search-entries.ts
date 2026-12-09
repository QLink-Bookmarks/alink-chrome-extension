import { browser } from 'wxt/browser';
import { readMateEnabled, settingsKeys } from '@/features/settings/settings-keys';
import {
  searchEntry,
  searchPopupEntryKey,
  type SearchEntryMessage,
  type SearchEntryResult,
} from '../messages';

async function openSearch(tabId: number | undefined): Promise<void> {
  if (!readMateEnabled(await browser.storage.sync.get(settingsKeys.enabled))) return;
  if (tabId !== undefined) {
    const result: SearchEntryResult | undefined = await browser.tabs
      .sendMessage(tabId, { type: searchEntry } satisfies SearchEntryMessage, { frameId: 0 })
      .catch(() => undefined);
    if (result?.opened === true) return;
    if (!readMateEnabled(await browser.storage.sync.get(settingsKeys.enabled))) return;
  }
  await browser.storage.session.set({ [searchPopupEntryKey]: Date.now() });
  try {
    await browser.action.openPopup();
  } catch {
    await browser.storage.session.remove(searchPopupEntryKey);
  }
}

export function registerSearchEntries(): void {
  browser.commands.onCommand.addListener((command, tab) => {
    if (command === 'search-links') return openSearch(tab?.id).catch(() => undefined);
  });
}
