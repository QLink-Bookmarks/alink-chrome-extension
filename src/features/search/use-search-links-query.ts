import { keepPreviousData, useInfiniteQuery, type InfiniteData } from '@tanstack/react-query';
import { requestSearchLinks } from './client/search-client';
import type { SearchLinksResult } from './messages';

type SearchPage = Extract<SearchLinksResult, { status: 'ready' }> & { query: string };

export class SearchSignedOutError extends Error {}

export function useSearchLinksQuery(
  query: string,
  enabled: boolean,
  authRevision: number,
  openCount: number,
) {
  const queryKey = ['search', 'links', query, authRevision, openCount] as const;
  return useInfiniteQuery<
    SearchPage,
    Error,
    InfiniteData<SearchPage>,
    typeof queryKey,
    string | undefined
  >({
    queryKey,
    enabled: enabled && query !== '',
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    placeholderData: (previousData, previousQuery) => {
      if (
        query !== '' &&
        previousQuery?.queryKey[3] === authRevision &&
        previousQuery.queryKey[4] === openCount
      ) {
        return keepPreviousData(previousData);
      }
    },
    initialPageParam: undefined,
    getNextPageParam: ({ hasNext, nextCursor }, _pages, cursor) =>
      hasNext && nextCursor && nextCursor !== cursor ? nextCursor : undefined,
    queryFn: async ({ pageParam }): Promise<SearchPage> => {
      const result = await requestSearchLinks(query, pageParam);
      if (result?.status === 'signed-out') throw new SearchSignedOutError();
      if (result?.status !== 'ready') throw new Error('SearchLinksError');
      return { ...result, query };
    },
  });
}
