import { useMutation } from '@tanstack/react-query';
import { requestCompleteAction } from './client/manage-client';

export function useCompleteActionMutation() {
  return useMutation({ mutationFn: requestCompleteAction });
}
