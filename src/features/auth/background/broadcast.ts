import { browser } from 'wxt/browser';

export async function broadcast(message: object): Promise<void> {
  void browser.runtime.sendMessage(message).catch(() => undefined);
  const tabs = await browser.tabs.query({}).catch(() => []);
  for (const { id } of tabs) {
    if (id !== undefined) void browser.tabs.sendMessage(id, message).catch(() => undefined);
  }
}
