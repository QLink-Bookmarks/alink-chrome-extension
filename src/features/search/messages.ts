export const searchLinks = 'search/links';
export const searchOpenLink = 'search/open-link';
export const searchEntry = 'search/entry';
export const searchPopupEntryKey = 'search.popupEntry';

export interface SearchLink {
  linkId: number;
  title: string;
  url: string;
  folderName: string | null;
  folderEmoji: string | null;
  snippet: { text: string; highlights: { start: number; end: number }[] } | null;
}

export interface SearchLinksRequest {
  type: typeof searchLinks;
  query: string;
  cursor?: string;
}

export type SearchLinksResult =
  | { status: 'ready'; links: SearchLink[]; nextCursor: string | null; hasNext: boolean }
  | { status: 'signed-out' | 'failed' };

export interface SearchOpenLinkRequest {
  type: typeof searchOpenLink;
  linkId: number;
}

export type SearchOpenLinkResult = { status: 'opened' | 'signed-out' | 'failed' };

export interface SearchEntryMessage {
  type: typeof searchEntry;
}

export interface SearchEntryResult {
  opened: boolean;
}
