import { browser } from 'wxt/browser';
import {
  assertAuthSession,
  getAuthState,
  getAuthView,
} from '@/features/auth/background/auth-session';
import { registerMessageHandler } from '@/features/auth/background/router';
import { refreshSavedLink } from '@/features/url-index/background/url-index';
import { ApiHttpError, AuthRequiredError } from '@/lib/api/api-error';
import { isHttpUrl } from '@/lib/url/normalize-url';
import { linkDetailUrl } from '@/lib/web-origin';
import {
  saveCreateFolder,
  saveLink,
  saveOpenLink,
  saveOptions,
  type SaveCreateFolderResult,
  type SaveLinkRequest,
  type SaveLinkResult,
  type SaveOptionsResult,
} from '../messages';
import { createSaveFolder, createSavedLink, getSaveFolders, getSaveProviders } from './save-api';

function isSaveLinkRequest(
  input: Record<string, unknown>,
): input is Record<string, unknown> & SaveLinkRequest {
  const { type, kind, url, title, folderId, memo, actionTitle, provider, generateAction } = input;
  if (
    type !== saveLink ||
    (kind !== 'save' && kind !== 'ai') ||
    typeof url !== 'string' ||
    !isHttpUrl(url) ||
    !URL.canParse(url) ||
    typeof title !== 'string' ||
    !title.trim() ||
    title.trim().length > 300 ||
    (folderId !== null && !Number.isSafeInteger(folderId)) ||
    typeof memo !== 'string' ||
    typeof actionTitle !== 'string' ||
    actionTitle.length > 50 ||
    (generateAction !== undefined && typeof generateAction !== 'boolean')
  )
    return false;
  if (provider === undefined) return kind === 'save';
  return (
    provider !== null &&
    typeof provider === 'object' &&
    'userProviderId' in provider &&
    Number.isSafeInteger(provider.userProviderId) &&
    'modelId' in provider &&
    Number.isSafeInteger(provider.modelId)
  );
}

export function registerSaveMessages(): void {
  registerMessageHandler(saveOpenLink, ({ linkId }, { tab }): undefined => {
    if (!tab || typeof linkId !== 'number') return;
    const url = linkDetailUrl(linkId);
    if (!url) return;
    void browser.tabs
      .create({ url, windowId: tab.windowId, index: tab.index + 1, openerTabId: tab.id })
      .catch(() => undefined);
  });

  registerMessageHandler(saveOptions, async (): Promise<SaveOptionsResult> => {
    try {
      const { session } = await getAuthView();
      const auth = await getAuthState();
      if (auth.status !== 'signed-in') return { status: 'failed' };
      const [folders, providers] = await Promise.all([
        getSaveFolders(auth.userId),
        getSaveProviders(),
      ]);
      assertAuthSession(session);
      return { status: 'ready', folders, providers };
    } catch {
      return { status: 'failed' };
    }
  });

  registerMessageHandler(saveCreateFolder, async (input): Promise<SaveCreateFolderResult> => {
    const { name } = input;
    if (typeof name !== 'string' || name.length > 100 || !name.trim()) {
      return { status: 'failed' };
    }
    try {
      const { session } = await getAuthView();
      const auth = await getAuthState();
      if (auth.status !== 'signed-in') {
        return { status: auth.status === 'signed-out' ? 'signed-out' : 'failed' };
      }
      assertAuthSession(session);
      const folder = await createSaveFolder(name.trim());
      assertAuthSession(session);
      const folders = await getSaveFolders(auth.userId).catch(() => undefined);
      assertAuthSession(session);
      return folders ? { status: 'created', folder, folders } : { status: 'created', folder };
    } catch (error) {
      if (error instanceof AuthRequiredError) return { status: 'signed-out' };
      if (
        error instanceof ApiHttpError &&
        error.status === 409 &&
        error.code === 'FOLDER_409_0001'
      ) {
        return { status: 'duplicate' };
      }
      return { status: 'failed' };
    }
  });

  registerMessageHandler(saveLink, async (input): Promise<SaveLinkResult> => {
    if (!isSaveLinkRequest(input)) return { status: 'failed' };
    try {
      const { id } = await createSavedLink(input);
      await refreshSavedLink(id, input.url).catch(() => undefined);
      return { status: 'saved', folderId: input.folderId, linkId: id };
    } catch (error) {
      return { status: error instanceof AuthRequiredError ? 'signed-out' : 'failed' };
    }
  });
}
