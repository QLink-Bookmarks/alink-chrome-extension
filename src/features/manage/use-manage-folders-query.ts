import { useQuery } from '@tanstack/react-query';
import { requestManageFolders } from './client/manage-client';

export function useManageFoldersQuery(enabled: boolean, authRevision: number) {
  return useQuery({
    queryKey: ['manage', 'folders', authRevision],
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const result = await requestManageFolders();
      if (result?.status !== 'ready') throw new Error('ManageFoldersError');
      return result;
    },
  });
}
