import { skipToken, useIsMutating, useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { requestDeleteLink, requestManageDetail } from './client/manage-client';
import type { ManageLinkEntry } from './messages';

export function useManageLinkQuery(
  linkId: number | null,
  enabled: boolean,
  authRevision: number,
  openCount: number,
  indexed: ManageLinkEntry | undefined,
) {
  const previousIndex = useRef({ linkId, indexed });
  const writing = useIsMutating({
    predicate: ({ options, state }) =>
      options.mutationFn === requestDeleteLink
        ? state.variables === linkId
        : (state.variables as { linkId?: number } | undefined)?.linkId === linkId,
  });
  const detail = useQuery({
    queryKey: ['manage', 'link', linkId, authRevision, openCount],
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    queryFn: linkId === null ? skipToken : () => requestManageDetail(linkId),
  });

  const { refetch } = detail;
  useEffect(() => {
    if (writing) return;
    const previous = previousIndex.current;
    previousIndex.current = { linkId, indexed };
    if (
      enabled &&
      previous.linkId === linkId &&
      ((!indexed?.detailChange?.local &&
        previous.indexed?.detailChange?.revision !== indexed?.detailChange?.revision) ||
        (previous.indexed && !indexed))
    ) {
      void refetch();
    }
  }, [enabled, indexed, linkId, refetch, writing]);

  return detail;
}
