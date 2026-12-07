import type { SaveFolder } from '@/features/save/messages';

export const manageLinks = 'manage/links';
export const manageDetail = 'manage/detail';
export const manageFolders = 'manage/folders';
export const manageUpdateLink = 'manage/update-link';
export const manageCompleteTodo = 'manage/complete-todo';
export const manageSaveTodos = 'manage/save-todos';
export const manageDeleteLink = 'manage/delete-link';

export interface ManageLinkEntry {
  linkId: number;
  folderId: number | null;
  name: string | null;
  emoji: string | null;
  isShared: boolean;
  savedAt: string;
}

export interface ManageTodo {
  id: number;
  title: string;
  completedAt: string | null;
  reminderAt: string | null;
  repeatUntil: string | null;
  repeatDays: string[] | null;
  repeatTime: string | null;
}

export interface ManageLink {
  id: number;
  url: string;
  title: string;
  memo: string | null;
  folderId: number | null;
  folderName: string | null;
  folderEmoji: string | null;
  createdAt: string;
  isOwner: boolean;
  todos: ManageTodo[];
}

export type TodoStep =
  | { kind: 'delete'; todoId: number }
  | { kind: 'update'; todoId: number; title: string; reminderAt: string | null }
  | { kind: 'create'; draftId: string; title: string; reminderAt: string | null };

type ManageFailure = { status: 'forbidden' | 'signed-out' | 'failed' };
type MissingLink = { status: 'not-found' };

export interface ManageLinksRequest {
  type: typeof manageLinks;
  url: string;
}
export type ManageLinksResult =
  { status: 'ready'; links: ManageLinkEntry[] } | { status: 'unknown' };

export interface ManageDetailRequest {
  type: typeof manageDetail;
  linkId: number;
}
export type ManageDetailResult =
  { status: 'ready'; link: ManageLink } | { status: 'signed-out' | 'failed' } | MissingLink;

export interface ManageFoldersRequest {
  type: typeof manageFolders;
}
export type ManageFoldersResult = { status: 'ready'; folders: SaveFolder[] } | { status: 'failed' };

export type ManageUpdateLinkInput = { linkId: number } & (
  | { memo: string; folderId?: never; title?: never }
  | ({ memo?: never } & (
      { folderId: number | null; title?: string } | { folderId?: number | null; title: string }
    ))
);
export type ManageUpdateLinkRequest = { type: typeof manageUpdateLink } & ManageUpdateLinkInput;
export type ManageUpdateLinkResult =
  | { status: 'saved'; title?: string; folderId: number | null; memo: string | null }
  | ManageFailure
  | MissingLink;

export interface ManageCompleteTodoRequest {
  type: typeof manageCompleteTodo;
  linkId: number;
  todoId: number;
  isCompleted: boolean;
}
export type ManageCompleteTodoResult =
  { status: 'saved'; completedAt: string | null } | ManageFailure | MissingLink;

export interface ManageSaveTodosRequest {
  type: typeof manageSaveTodos;
  linkId: number;
  steps: TodoStep[];
}
export interface ManageSaveTodosResult {
  status: 'saved' | 'past-time' | ManageFailure['status'] | MissingLink['status'];
  done: number;
  created: { draftId: string; id: number }[];
  failedStep?: number;
}

export interface ManageDeleteLinkRequest {
  type: typeof manageDeleteLink;
  linkId: number;
}
export type ManageDeleteLinkResult = { status: 'deleted' } | ManageFailure;
