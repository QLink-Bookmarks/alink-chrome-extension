import { useMutation } from '@tanstack/react-query';
import { requestDeleteLink } from './client/manage-client';

export function useDeleteLinkMutation() {
  return useMutation({ mutationFn: requestDeleteLink });
}
