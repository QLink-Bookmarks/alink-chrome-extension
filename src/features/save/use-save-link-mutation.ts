import { useMutation } from '@tanstack/react-query';
import { requestSaveLink } from './client/save-client';

export function useSaveLinkMutation() {
  return useMutation({ mutationFn: requestSaveLink });
}
