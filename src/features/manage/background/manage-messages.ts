import {
  assertAuthSession,
  getAuthState,
  getAuthView,
} from '@/features/auth/background/auth-session';
import { registerMessageHandler } from '@/features/auth/background/router';
import { getSaveFolders } from '@/features/save/background/save-api';
import { listIndexedLinks, refreshLink } from '@/features/url-index/background/url-index';
import {
  manageCompleteTodo,
  manageDeleteLink,
  manageDetail,
  manageFolders,
  manageLinks,
  manageSaveTodos,
  manageUpdateLink,
  type ManageCompleteTodoResult,
  type ManageDeleteLinkResult,
  type ManageDetailResult,
  type ManageFoldersResult,
  type ManageLinksResult,
  type ManageSaveTodosResult,
  type ManageUpdateLinkRequest,
  type ManageUpdateLinkResult,
  type TodoStep,
} from '../messages';
import {
  deleteManageLink,
  getManageErrorStatus,
  getManageLink,
  patchManageLink,
  putManageLinkTitle,
  runTodoSteps,
  setTodoCompleted,
} from './manage-api';

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isTitle(value: unknown, maxLength: number): value is string {
  if (typeof value !== 'string') return false;
  const length = value.trim().length;
  return length > 0 && length <= maxLength;
}

function isUpdateLinkRequest(
  input: Record<string, unknown>,
): input is Record<string, unknown> & ManageUpdateLinkRequest {
  const { type, linkId, title, folderId, memo } = input;
  if (type !== manageUpdateLink || !isId(linkId)) return false;
  if (memo !== undefined)
    return typeof memo === 'string' && folderId === undefined && title === undefined;
  if (folderId !== undefined && folderId !== null && !isId(folderId)) return false;
  if (title === undefined) return folderId !== undefined;
  return isTitle(title, 300) && !/[\r\n\u2028\u2029]/.test(title);
}

function isTodoStep(input: unknown): input is TodoStep {
  if (!input || typeof input !== 'object') return false;
  const { kind, todoId, draftId, title, reminderAt } = input as Record<string, unknown>;
  if (kind === 'delete') return isId(todoId);
  if (!isTitle(title, 50)) return false;
  if (
    reminderAt !== null &&
    (typeof reminderAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(reminderAt) ||
      !Number.isFinite(Date.parse(reminderAt)))
  )
    return false;
  if (kind === 'update') return isId(todoId);
  return kind === 'create' && typeof draftId === 'string' && draftId.length <= 64;
}

function refreshIndex(linkId: number): void {
  void refreshLink(linkId).catch(() => undefined);
}

export function registerManageMessages(): void {
  registerMessageHandler(manageLinks, async ({ url }): Promise<ManageLinksResult> => {
    if (typeof url !== 'string') return { status: 'unknown' };
    return listIndexedLinks(url);
  });

  registerMessageHandler(manageDetail, async ({ linkId }): Promise<ManageDetailResult> => {
    if (!isId(linkId)) return { status: 'failed' };
    try {
      return { status: 'ready', link: await getManageLink(linkId) };
    } catch (error) {
      const status = getManageErrorStatus(error);
      if (status === 'not-found') refreshIndex(linkId);
      return { status: status === 'forbidden' ? 'failed' : status };
    }
  });

  registerMessageHandler(manageFolders, async (): Promise<ManageFoldersResult> => {
    try {
      const { session } = await getAuthView();
      const auth = await getAuthState();
      if (auth.status !== 'signed-in') return { status: 'failed' };
      const folders = await getSaveFolders(auth.userId);
      assertAuthSession(session);
      return { status: 'ready', folders };
    } catch {
      return { status: 'failed' };
    }
  });

  registerMessageHandler(manageUpdateLink, async (input): Promise<ManageUpdateLinkResult> => {
    if (!isUpdateLinkRequest(input)) return { status: 'failed' };
    const { linkId, folderId, title, memo } = input;
    try {
      const saved =
        title !== undefined
          ? await putManageLinkTitle(linkId, title, folderId)
          : await patchManageLink(
              linkId,
              memo !== undefined ? { memo } : { folderId: folderId ?? null },
            );
      if (folderId !== undefined) refreshIndex(linkId);
      return { status: 'saved', ...saved };
    } catch (error) {
      const status = getManageErrorStatus(error);
      if (status === 'not-found') refreshIndex(linkId);
      return { status };
    }
  });

  registerMessageHandler(
    manageCompleteTodo,
    async ({ linkId, todoId, isCompleted }): Promise<ManageCompleteTodoResult> => {
      if (!isId(linkId) || !isId(todoId) || typeof isCompleted !== 'boolean')
        return { status: 'failed' };
      try {
        const completedAt = await setTodoCompleted(todoId, isCompleted);
        refreshIndex(linkId);
        return { status: 'saved', completedAt };
      } catch (error) {
        const status = getManageErrorStatus(error);
        if (status === 'not-found') refreshIndex(linkId);
        return { status };
      }
    },
  );

  registerMessageHandler(
    manageSaveTodos,
    async ({ linkId, steps }): Promise<ManageSaveTodosResult> => {
      if (
        !isId(linkId) ||
        !Array.isArray(steps) ||
        !steps.length ||
        steps.length > 100 ||
        !steps.every(isTodoStep)
      )
        return { status: 'failed', done: 0, created: [] };
      const result = await runTodoSteps(linkId, steps);
      if (result.done > 0 || result.status === 'not-found') refreshIndex(linkId);
      return result;
    },
  );

  registerMessageHandler(manageDeleteLink, async ({ linkId }): Promise<ManageDeleteLinkResult> => {
    if (!isId(linkId)) return { status: 'failed' };
    try {
      await deleteManageLink(linkId);
      refreshIndex(linkId);
      return { status: 'deleted' };
    } catch (error) {
      const status = getManageErrorStatus(error);
      return { status: status === 'not-found' ? 'failed' : status };
    }
  });
}
