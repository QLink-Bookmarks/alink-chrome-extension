import { useMutation } from '@tanstack/react-query';
import { requestSaveTodos } from './client/manage-client';

export function useSaveTodosMutation() {
  return useMutation({ mutationFn: requestSaveTodos });
}
