import { useQuery } from '@tanstack/react-query';
import { requestSaveOptions } from './client/save-client';

export function useSaveOptionsQuery(enabled: boolean) {
  return useQuery({
    queryKey: ['save', 'options'],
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
