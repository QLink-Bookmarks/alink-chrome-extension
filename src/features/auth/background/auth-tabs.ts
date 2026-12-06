import { browser } from 'wxt/browser';
import { registerMessageHandler } from './router';

const signInTabKey = 'auth.signInTabId';
const webOrigin =
  import.meta.env.MODE === 'production' ? 'https://archivelink.app' : 'https://dev.archivelink.app';
let opening: Promise<void> | undefined;
let tabState = Promise.resolve();

async function storedTabId(): Promise<number | undefined> {
  const stored = await browser.storage.session.get(signInTabKey);
  const id = stored[signInTabKey];
  return typeof id === 'number' ? id : undefined;
}

async function openLogin() {
  const id = await storedTabId();
  if (id !== undefined) {
    const tab = await browser.tabs.update(id, { active: true }).catch(() => undefined);
    if (tab) {
      await browser.windows.update(tab.windowId, { focused: true });
      return;
    }
  }
  const tab = await browser.tabs.create({ url: new URL('/login', webOrigin).href });
  if (tab.id === undefined) return;
  const live = await browser.tabs.get(tab.id).catch(() => undefined);
  if (live) await browser.storage.session.set({ [signInTabKey]: tab.id });
}

export function registerAuthTabs() {
  registerMessageHandler('auth/open-login', () => {
    if (opening) return opening;
    opening = tabState.then(openLogin).finally(() => {
      opening = undefined;
    });
    tabState = opening.catch(() => undefined);
    return opening;
  });
  registerMessageHandler('auth/open-web', async () => {
    await browser.tabs.create({ url: new URL('/', webOrigin).href });
  });
  browser.tabs.onRemoved.addListener((id) => {
    tabState = tabState
      .then(async () => {
        if ((await storedTabId()) === id) await browser.storage.session.remove(signInTabKey);
      })
      .catch(() => undefined);
  });
}
