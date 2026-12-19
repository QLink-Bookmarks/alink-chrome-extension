import { useMutation } from '@tanstack/react-query';
import { requestCreateFolder } from './client/save-client';

export function useCreateFolderMutation() {
  return useMutation({ mutationFn: requestCreateFolder });
}
