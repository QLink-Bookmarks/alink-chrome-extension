import { apiRequest } from '@/lib/api/api-client';
import { ApiHttpError } from '@/lib/api/api-error';
import { isHttpUrl } from '@/lib/url/normalize-url';
import type { SearchLink } from '../messages';

type ListedSearchLink = Pick<SearchLink, 'title' | 'url'> & {
  id: number;
  folderName?: string | null;
  folderEmoji?: string | null;
  contentSnippet?: SearchLink['snippet'];
};

interface SearchPage {
  contents: ListedSearchLink[];
  nextCursor?: string | null;
  hasNext: boolean;
}

export async function getSearchPage(query: string, cursor?: string) {
  const { contents, nextCursor, hasNext } = await apiRequest<SearchPage>('/api/links', {
    query: { query, orderKey: 'similarity', size: 10, cursor },
  });
  const links = contents.map<SearchLink>(
    ({ id, title, url, folderName, folderEmoji, contentSnippet }) => ({
      linkId: id,
      title,
      url,
      folderName: folderName ?? null,
      folderEmoji: folderEmoji ?? null,
      snippet: contentSnippet
        ? {
            text: contentSnippet.text,
            highlights: contentSnippet.highlights.map(({ start, end }) => ({ start, end })),
          }
        : null,
    }),
  );
  return { links, nextCursor: nextCursor ?? null, hasNext };
}

export async function getSearchLinkUrl(linkId: number): Promise<string> {
  const { isOwner, url } = await apiRequest<{ isOwner?: boolean; url: string }>(
    `/api/links/${linkId}`,
  );
  if (
    typeof isOwner !== 'boolean' ||
    typeof url !== 'string' ||
    !isHttpUrl(url) ||
    !URL.canParse(url)
  ) {
    throw new ApiHttpError(404);
  }
  return url;
}
