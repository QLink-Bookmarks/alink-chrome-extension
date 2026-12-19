import { useQuery, useQueryClient } from '@tanstack/react-query';
import { requestSaveOptions } from './client/save-client';
import type { SaveCreateFolderResult, SaveOptionsResult } from './messages';

export function useSaveOptionsQuery(enabled: boolean, authRevision = 0) {
  const queryClient = useQueryClient();
  const queryKey = ['save', 'options', authRevision];
  const query = useQuery({
    queryKey,
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const result = await requestSaveOptions();
      if (result?.status !== 'ready') throw new Error('SaveOptionsError');
      return result;
    },
  });

  async function applyCreatedFolder(
    result: Extract<SaveCreateFolderResult, { status: 'created' }>,
  ) {
    await queryClient.cancelQueries({ queryKey, exact: true });
    queryClient.setQueryData<SaveOptionsResult>(queryKey, (current) => {
      if (current?.status !== 'ready') return current;
      const folders = result.folders ?? current.folders;
      return {
        ...current,
        folders: folders.some(({ id }) => id === result.folder.id)
          ? folders
          : [...folders, result.folder],
      };
    });
  }

  return { ...query, applyCreatedFolder };
}
