import { useMutation } from '@tanstack/react-query';
import { requestUpdateManageLink } from './client/manage-client';

export function useUpdateManageLinkMutation() {
  return useMutation({ mutationFn: requestUpdateManageLink });
}
