import { browser } from 'wxt/browser';
import { registerMessageHandler } from '@/features/auth/background/router';
import { AuthRequiredError } from '@/lib/api/api-error';
import {
  searchLinks,
  searchOpenLink,
  type SearchLinksResult,
  type SearchOpenLinkResult,
} from '../messages';
import { getSearchLinkUrl, getSearchPage } from './search-api';

export function registerSearchMessages(): void {
  registerMessageHandler(searchLinks, async ({ query, cursor }): Promise<SearchLinksResult> => {
    if (typeof query !== 'string' || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(query)) {
      return { status: 'failed' };
    }
    const keyword = query.trim();
    if (!keyword || keyword.length > 200) return { status: 'failed' };
    if (cursor !== undefined && (typeof cursor !== 'string' || !cursor || cursor.length > 2048)) {
      return { status: 'failed' };
    }
    try {
      return { status: 'ready', ...(await getSearchPage(keyword, cursor)) };
    } catch (error) {
      return { status: error instanceof AuthRequiredError ? 'signed-out' : 'failed' };
    }
  });

  registerMessageHandler(
    searchOpenLink,
    async ({ linkId }, { tab }): Promise<SearchOpenLinkResult> => {
      if (!tab || typeof linkId !== 'number' || !Number.isSafeInteger(linkId) || linkId <= 0) {
        return { status: 'failed' };
      }
      try {
        const url = await getSearchLinkUrl(linkId);
        await browser.tabs.create({
          url,
          windowId: tab.windowId,
          index: tab.index + 1,
          openerTabId: tab.id,
        });
        return { status: 'opened' };
      } catch (error) {
        return { status: error instanceof AuthRequiredError ? 'signed-out' : 'failed' };
      }
    },
  );
}
