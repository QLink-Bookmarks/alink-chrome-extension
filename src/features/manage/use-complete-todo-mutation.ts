import { useMutation } from '@tanstack/react-query';
import { requestCompleteTodo } from './client/manage-client';

export function useCompleteTodoMutation() {
  return useMutation({ mutationFn: requestCompleteTodo });
}
