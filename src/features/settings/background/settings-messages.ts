import { browser } from 'wxt/browser';
import { registerMessageHandler } from '@/features/auth/background/router';

export function registerSettingsMessages(): void {
  registerMessageHandler('settings/open', () => browser.runtime.openOptionsPage());
}
