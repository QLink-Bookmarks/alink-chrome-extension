import { useQuery } from '@tanstack/react-query';
import { requestSaveOptions } from './client/save-client';

export function useSaveOptionsQuery(enabled: boolean, authRevision = 0) {
  return useQuery({
    queryKey: ['save', 'options', authRevision],
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const result = await requestSaveOptions();
      if (result?.status !== 'ready') throw new Error('SaveOptionsError');
      return result;
    },
  });
}
