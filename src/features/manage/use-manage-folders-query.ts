import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SaveCreateFolderResult } from '@/features/save/messages';
import { requestManageFolders } from './client/manage-client';
import type { ManageFoldersResult } from './messages';

export function useManageFoldersQuery(enabled: boolean, authRevision: number) {
  const queryClient = useQueryClient();
  const queryKey = ['manage', 'folders', authRevision];
  const query = useQuery({
    queryKey,
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const result = await requestManageFolders();
      if (result?.status !== 'ready') throw new Error('ManageFoldersError');
      return result;
    },
  });

  async function applyCreatedFolder(
    result: Extract<SaveCreateFolderResult, { status: 'created' }>,
  ) {
    await queryClient.cancelQueries({ queryKey, exact: true });
    queryClient.setQueryData<ManageFoldersResult>(queryKey, (current) => {
      if (current?.status !== 'ready') return current;
      const folders = result.folders ?? current.folders;
      return {
        status: 'ready',
        folders: folders.some(({ id }) => id === result.folder.id)
          ? folders
          : [...folders, result.folder],
      };
    });
  }

  return { ...query, applyCreatedFolder };
}
