import { browser } from 'wxt/browser';
import { matePositionChanged, matePositionKey, readMatePosition } from '../position';

export function registerMatePositionRelay(): void {
  let delivery = Promise.resolve();
  browser.storage.local.onChanged.addListener((changes) => {
    const change = changes[matePositionKey];
    if (!change) return;
    const message = { type: matePositionChanged, position: readMatePosition(change.newValue) };
    delivery = delivery.then(async () => {
      const tabs = await browser.tabs.query({}).catch(() => []);
      for (const { id } of tabs) {
        if (id !== undefined) void browser.tabs.sendMessage(id, message).catch(() => undefined);
      }
    });
  });
}
