import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { browser } from 'wxt/browser';
import { urlIndexChanged } from '@/features/url-index/messages';
import { requestManageLinks } from './client/manage-client';

export function useManageLinksQuery(
  url: string,
  enabled: boolean,
  authRevision: number,
  openCount: number,
) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const handleMessage: Parameters<typeof browser.runtime.onMessage.addListener>[0] = (
      message,
      sender,
    ) => {
      if (sender.id === browser.runtime.id && !sender.tab && message?.type === urlIndexChanged) {
        void queryClient.invalidateQueries(
          { queryKey: ['manage', 'links', url, authRevision, openCount], exact: true },
          { cancelRefetch: false },
        );
      }
    };
    browser.runtime.onMessage.addListener(handleMessage);
    return () => browser.runtime.onMessage.removeListener(handleMessage);
  }, [authRevision, enabled, openCount, queryClient, url]);

  return useQuery({
    queryKey: ['manage', 'links', url, authRevision, openCount],
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: () => requestManageLinks(url),
  });
}
