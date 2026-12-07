import type { ManageLinkEntry } from '@/features/manage/messages';
import { isHttpUrl, normalizeUrl } from '@/lib/url/normalize-url';
import type { SavedFolder, UrlIndexResult } from '../messages';

export interface Folder {
  name: string | null;
  emoji: string | null;
  isShared: boolean;
}

interface SavedLink {
  linkId: number;
  title: string;
  folderId: number | null;
  savedAt: string;
  openActions: number;
}

export interface UrlIndex {
  version: 2;
  accountId: string;
  builtAt: number;
  serverVersion: string | null;
  folders: Record<number, Folder>;
  entries: Record<string, SavedLink[]>;
}

export interface LinkFields {
  id: number;
  url: string;
  title: string;
  folderId: number | null;
  folderName: string | null;
  folderEmoji: string | null;
  createdAt: string;
}

export function indexKey(url: string): string | null {
  const key = normalizeUrl(url);
  return key && isHttpUrl(key) ? key : null;
}

export function addLink(index: UrlIndex, link: LinkFields, openActions: number): void {
  const key = indexKey(link.url);
  if (!key) return;
  const { id, folderId, folderName, folderEmoji, createdAt } = link;
  const title = Array.from(
    new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(link.title.trim()),
    ({ segment }) => segment,
  )
    .slice(0, 40)
    .join('');
  if (folderId != null) {
    index.folders[folderId] ??= { name: folderName, emoji: folderEmoji, isShared: false };
  }
  (index.entries[key] ??= []).push({
    linkId: id,
    title,
    folderId,
    savedAt: createdAt,
    openActions,
  });
}

function sortableInstant(instant: string): string {
  return instant.replace(/(?:\.(\d+))?Z$/, (_, fraction = '') => `.${fraction.padEnd(9, '0')}Z`);
}

export function sortLinks(links: SavedLink[]): void {
  if (links.length < 2) return;
  links.sort((a, b) => {
    const left = sortableInstant(a.savedAt);
    const right = sortableInstant(b.savedAt);
    if (left === right) return b.linkId - a.linkId;
    return left > right ? -1 : 1;
  });
}

export function listLinks(index: UrlIndex, key: string | null): ManageLinkEntry[] {
  const links = key ? (index.entries[key] ?? []) : [];
  return links.map(({ linkId, folderId, savedAt }) => {
    const folder = folderId == null ? undefined : index.folders[folderId];
    return {
      linkId,
      folderId,
      name: folder?.name ?? null,
      emoji: folder?.emoji ?? null,
      isShared: folder?.isShared ?? false,
      savedAt,
    };
  });
}

export function lookupKey(index: UrlIndex | undefined, key: string | null): UrlIndexResult {
  if (!key) return { status: 'not-saved' };
  if (!index) return { status: 'unknown' };
  const links = index.entries[key];
  if (!links?.length) return { status: 'not-saved' };

  const folders = new Map<number | null, SavedFolder>();
  let openActions = 0;
  for (const { folderId, linkId, title, openActions: count } of links) {
    openActions += count;
    if (folders.has(folderId)) continue;
    const folder = folderId == null ? undefined : index.folders[folderId];
    folders.set(folderId, {
      folderId,
      linkId,
      title,
      name: folder?.name ?? null,
      emoji: folder?.emoji ?? null,
      isShared: folder?.isShared ?? false,
    });
  }
  const [primary, ...others] = folders.values();
  return { status: 'saved', primary: primary!, others, openActions };
}
