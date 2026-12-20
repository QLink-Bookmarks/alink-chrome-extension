import { assertAuthSession, getAuthView } from '@/features/auth/background/auth-session';
import { apiRequest } from '@/lib/api/api-client';
import { ApiHttpError, AuthRequiredError } from '@/lib/api/api-error';
import type { ManageLink, ManageSaveActionsResult, ActionStep } from '../messages';

type LinkWriteFields = Pick<ManageLink, 'url' | 'title' | 'folderId' | 'memo'> & {
  summary: string | null;
  tags: string[];
  thumbnailUrl: string | null;
  faviconUrl: string | null;
  isVideo: boolean;
  sourceType: string;
};

type LinkDetail = Omit<ManageLink, 'actions'> & LinkWriteFields & { todos: ManageLink['actions'] };
type LinkPatch = { folderId: number | null } | { memo: string };
type LinkChanges = { title: string; folderId?: number | null };

export function getManageErrorStatus(error: unknown) {
  if (error instanceof AuthRequiredError) return 'signed-out';
  if (error instanceof ApiHttpError) {
    if (error.status === 404) return 'not-found';
    if (error.status === 403) return 'forbidden';
  }
  return 'failed';
}

async function getMemberLink(linkId: number): Promise<LinkDetail> {
  const link = await apiRequest<LinkDetail>(`/api/links/${linkId}`);
  if (typeof link.isOwner !== 'boolean') throw new ApiHttpError(404);
  return link;
}

export async function getManageLink(linkId: number): Promise<ManageLink> {
  const {
    id,
    url,
    title,
    memo,
    folderId,
    folderName,
    folderEmoji,
    createdAt,
    isOwner,
    todos: actions,
  } = await getMemberLink(linkId);
  return {
    id,
    url,
    title,
    memo,
    folderId,
    folderName,
    folderEmoji,
    createdAt,
    isOwner,
    actions: actions.map(
      ({ id, title, completedAt, reminderAt, repeatUntil, repeatDays, repeatTime }) => ({
        id,
        title,
        completedAt,
        reminderAt,
        repeatUntil,
        repeatDays,
        repeatTime,
      }),
    ),
  };
}

export async function patchManageLink(linkId: number, patch: LinkPatch) {
  const { folderId, memo } = await apiRequest<Pick<ManageLink, 'folderId' | 'memo'>>(
    `/api/links/${linkId}`,
    {
      method: 'PATCH',
      body: 'folderId' in patch ? { folderId: patch.folderId ?? 0 } : { memo: patch.memo.trim() },
    },
  );
  return { folderId, memo };
}

export function buildPutLinkBody(detail: LinkWriteFields, changes: LinkChanges): LinkWriteFields {
  const { url, summary, memo, tags, thumbnailUrl, faviconUrl, isVideo, sourceType } = detail;
  return {
    url,
    title: changes.title.trim(),
    summary,
    memo,
    tags,
    thumbnailUrl,
    faviconUrl,
    isVideo,
    sourceType,
    folderId: changes.folderId === undefined ? detail.folderId : changes.folderId,
  };
}

export async function putManageLinkTitle(linkId: number, title: string, folderId?: number | null) {
  const { session } = await getAuthView();
  const detail = await getMemberLink(linkId);
  if (!detail.isOwner) throw new ApiHttpError(403);
  assertAuthSession(session);
  const saved = await apiRequest<Pick<ManageLink, 'title' | 'folderId' | 'memo'>>(
    `/api/links/${linkId}`,
    { method: 'PUT', body: buildPutLinkBody(detail, { title, folderId }) },
  );
  return { title: saved.title, folderId: saved.folderId, memo: saved.memo };
}

export async function deleteManageLink(linkId: number): Promise<void> {
  await apiRequest(`/api/links/${linkId}`, { method: 'DELETE' });
}

export async function setActionCompleted(actionId: number, isCompleted: boolean) {
  const { completeAt } = await apiRequest<{ completeAt: string | null }>(
    `/api/actions/${actionId}/completed`,
    { method: 'PUT', body: { isCompleted } },
  );
  return completeAt;
}

export async function runActionSteps(
  linkId: number,
  steps: ActionStep[],
): Promise<ManageSaveActionsResult> {
  const created: ManageSaveActionsResult['created'] = [];
  let done = 0;
  try {
    const { session } = await getAuthView();
    for (const step of steps) {
      assertAuthSession(session);
      if (step.kind === 'delete') {
        await apiRequest(`/api/actions/${step.actionId}`, { method: 'DELETE' });
      } else {
        const body = {
          linkId,
          title: step.title.trim(),
          reminderAt: step.reminderAt,
          repeatUntil: null,
          repeatDays: null,
          repeatTime: null,
          repeatTimezone: null,
        };
        if (step.kind === 'update') {
          await apiRequest(`/api/actions/${step.actionId}`, { method: 'PUT', body });
        } else {
          const { id } = await apiRequest<{ id: number }>('/api/actions', { method: 'POST', body });
          created.push({ draftId: step.draftId, id });
        }
      }
      done += 1;
    }
  } catch (error) {
    const status =
      error instanceof ApiHttpError && /^(?:TODO|ACTION)_400_0009$/.test(error.code ?? '')
        ? 'past-time'
        : getManageErrorStatus(error);
    return { status, done, created, failedStep: done };
  }
  return { status: 'saved', done, created };
}
