import { useMutation } from '@tanstack/react-query';
import { requestSaveActions } from './client/manage-client';

export function useSaveActionsMutation() {
  return useMutation({ mutationFn: requestSaveActions });
}
