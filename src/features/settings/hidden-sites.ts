import { browser } from 'wxt/browser';
import { readDisplaySettings, settingsKeys } from './settings-keys';

const key = settingsKeys.hiddenSites;
const encoder = new TextEncoder();
let pending = Promise.resolve(true);

function updateHiddenSites(host: string, add: boolean): Promise<boolean> {
  pending = pending
    .then(async () => {
      const { hiddenSites } = readDisplaySettings(await browser.storage.sync.get(key));
      const next = hiddenSites.filter((site) => site !== host);
      if (add) next.unshift(host);
      next.length = Math.min(next.length, 200);
      const previous = JSON.stringify(hiddenSites);
      let value = JSON.stringify(next);
      while (encoder.encode(key + value).length > 8_000) {
        next.pop();
        value = JSON.stringify(next);
      }
      if (value !== previous) await browser.storage.sync.set({ [key]: next });
      return true;
    })
    .catch(() => false);
  return pending;
}

export function addHiddenSite(host: string): Promise<boolean> {
  return updateHiddenSites(host, true);
}

export function removeHiddenSite(host: string): Promise<boolean> {
  return updateHiddenSites(host, false);
}
