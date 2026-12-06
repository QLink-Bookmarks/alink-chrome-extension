import { browser } from 'wxt/browser';
import { registerMessageHandler } from '@/features/auth/background/router';
import { refreshLink } from './url-index';

export function registerDevUrlIndexMessages(): void {
  const pageUrl = `chrome-extension://${browser.runtime.id}/dev-auth.html`;
  registerMessageHandler('dev/url-index-refresh-link', ({ linkId }, sender) => {
    if (sender.url === pageUrl && typeof linkId === 'number' && Number.isSafeInteger(linkId)) {
      return refreshLink(linkId);
    }
  });
}
