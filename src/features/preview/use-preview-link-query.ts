import { skipToken, useQuery } from '@tanstack/react-query';
import { requestManageDetail } from '@/features/manage/client/manage-client';
import type { ManageDetailResult } from '@/features/manage/messages';
import { orderActions } from './preview-content';

export function previewLinkKey(linkId: number | null, authRevision: number) {
  return ['manage', 'link', linkId, authRevision, 'preview'] as const;
}

export function usePreviewLinkQuery(linkId: number | null, enabled: boolean, authRevision: number) {
  return useQuery({
    queryKey: previewLinkKey(linkId, authRevision),
    enabled,
    retry: false,
    staleTime: (query) => (query.state.data?.status === 'ready' ? 5 * 60_000 : 0),
    refetchOnWindowFocus: true,
    queryFn:
      linkId === null
        ? skipToken
        : async (): Promise<ManageDetailResult> => {
            const result = await requestManageDetail(linkId);
            return result.status === 'ready'
              ? { ...result, link: { ...result.link, actions: orderActions(result.link.actions) } }
              : result;
          },
  });
}
