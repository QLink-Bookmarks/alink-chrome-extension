import { useQuery } from '@tanstack/react-query';
import { requestManageLinks } from './client/manage-client';

export function useManageLinksQuery(
  url: string,
  enabled: boolean,
  authRevision: number,
  openCount: number,
) {
  return useQuery({
    queryKey: ['manage', 'links', url, authRevision, openCount],
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: () => requestManageLinks(url),
  });
}
