import { apiRequest } from '@/lib/api/api-client';
import { ApiHttpError } from '@/lib/api/api-error';
import {
  addLink,
  indexKey,
  sortLinks,
  type Folder,
  type LinkFields,
  type UrlIndex,
} from './index-data';

interface Page<T> {
  contents: T[];
  hasNext: boolean;
  nextCursor?: string | null;
}

export type ListedLink = LinkFields & { actionCounts: { open: number } };
export type ListedFolder = Folder & { id: number };
export type LinkDetail = LinkFields & {
  isOwner?: boolean;
  actions: { completedAt?: string | null }[];
};

export async function getIndexVersion(signal: AbortSignal): Promise<string | null> {
  try {
    signal.throwIfAborted();
    const data = await apiRequest<{ version?: unknown } | null>('/api/links/version', { signal });
    return typeof data?.version === 'string' && data.version.trim() ? data.version : null;
  } catch {
    return null;
  }
}

async function loadPages<T>(
  path: string,
  query: Record<string, string>,
  signal: AbortSignal,
  handlePage: (items: T[]) => void,
  recordPage: () => Promise<void>,
): Promise<void> {
  let cursor: string | undefined;
  for (;;) {
    signal.throwIfAborted();
    const page: Page<T> = await apiRequest(path, {
      query: { ...query, size: 200, cursor },
      signal,
    });
    signal.throwIfAborted();
    handlePage(page.contents);
    await recordPage();
    if (!page.hasNext) return;
    if (!page.nextCursor || page.nextCursor === cursor) throw new Error('Missing next cursor');
    cursor = page.nextCursor;
  }
}

export async function buildIndex(
  accountId: string,
  signal: AbortSignal,
  recordPage: () => Promise<void>,
): Promise<UrlIndex> {
  const index: UrlIndex = {
    version: 2,
    accountId,
    builtAt: 0,
    serverVersion: null,
    folders: {},
    entries: {},
  };
  await loadPages<ListedLink>(
    '/api/links',
    { orderKey: 'created_at', order: 'desc' },
    signal,
    (links) => {
      for (const link of links) addLink(index, link, link.actionCounts.open);
    },
    recordPage,
  );
  await loadPages<ListedFolder>(
    '/api/folders',
    {},
    signal,
    (folders) => {
      for (const { id, name, emoji, isShared } of folders)
        index.folders[id] = { name, emoji, isShared };
    },
    recordPage,
  );
  for (const links of Object.values(index.entries)) sortLinks(links);
  index.builtAt = Date.now();
  return index;
}

async function getLink(linkId: number, signal: AbortSignal): Promise<LinkDetail | undefined> {
  try {
    const link = await apiRequest<LinkDetail>(`/api/links/${linkId}`, { signal });
    if (typeof link.isOwner === 'boolean') return link;
  } catch (error) {
    if (!(
      error instanceof ApiHttpError &&
      error.status === 404 &&
      error.code === 'LINK_404_0001'
    )) {
      throw error;
    }
  }
}

export async function updateLink(
  current: UrlIndex,
  linkId: number,
  signal: AbortSignal,
): Promise<UrlIndex> {
  const link = await getLink(linkId, signal);
  signal.throwIfAborted();
  const index = {
    ...current,
    serverVersion: null,
    folders: { ...current.folders },
    entries: { ...current.entries },
  };
  for (const [key, links] of Object.entries(index.entries)) {
    if (!links.some((saved) => saved.linkId === linkId)) continue;
    const remaining = links.filter((saved) => saved.linkId !== linkId);
    if (remaining.length) index.entries[key] = remaining;
    else delete index.entries[key];
  }
  const key = link && indexKey(link.url);
  if (!link || !key) return index;

  const { folderId } = link;
  if (folderId != null && !index.folders[folderId]) {
    const { name, emoji, isShared } = await apiRequest<ListedFolder>(`/api/folders/${folderId}`, {
      signal,
    });
    index.folders[folderId] = { name, emoji, isShared: isShared === true };
  }
  index.entries[key] = [...(index.entries[key] ?? [])];
  addLink(index, link, link.actions.filter(({ completedAt }) => completedAt == null).length);
  sortLinks(index.entries[key]);
  return index;
}
