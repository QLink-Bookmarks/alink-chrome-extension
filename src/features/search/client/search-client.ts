import { browser } from 'wxt/browser';
import {
  searchLinks,
  searchOpenLink,
  type SearchLinksRequest,
  type SearchLinksResult,
  type SearchOpenLinkRequest,
  type SearchOpenLinkResult,
} from '../messages';

export function requestSearchLinks(query: string, cursor?: string): Promise<SearchLinksResult> {
  return browser.runtime.sendMessage({
    type: searchLinks,
    query,
    cursor,
  } satisfies SearchLinksRequest);
}

export function requestOpenSearchLink(linkId: number): Promise<SearchOpenLinkResult> {
  return browser.runtime.sendMessage({
    type: searchOpenLink,
    linkId,
  } satisfies SearchOpenLinkRequest);
}
