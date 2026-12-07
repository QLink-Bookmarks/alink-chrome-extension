import { skipToken, useQuery } from '@tanstack/react-query';
import { requestManageDetail } from './client/manage-client';

export function useManageLinkQuery(
  linkId: number | null,
  enabled: boolean,
  authRevision: number,
  openCount: number,
) {
  return useQuery({
    queryKey: ['manage', 'link', linkId, authRevision, openCount],
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    queryFn: linkId === null ? skipToken : () => requestManageDetail(linkId),
  });
}
