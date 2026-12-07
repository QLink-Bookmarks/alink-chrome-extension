import { browser } from 'wxt/browser';
import {
  manageCompleteTodo,
  manageDeleteLink,
  manageDetail,
  manageFolders,
  manageLinks,
  manageSaveTodos,
  manageUpdateLink,
  type ManageCompleteTodoRequest,
  type ManageCompleteTodoResult,
  type ManageDeleteLinkRequest,
  type ManageDeleteLinkResult,
  type ManageDetailRequest,
  type ManageDetailResult,
  type ManageFoldersRequest,
  type ManageFoldersResult,
  type ManageLinksRequest,
  type ManageLinksResult,
  type ManageSaveTodosRequest,
  type ManageSaveTodosResult,
  type ManageUpdateLinkInput,
  type ManageUpdateLinkRequest,
  type ManageUpdateLinkResult,
} from '../messages';

export function requestManageLinks(url: string): Promise<ManageLinksResult> {
  return browser.runtime.sendMessage({ type: manageLinks, url } satisfies ManageLinksRequest);
}

export function requestManageDetail(linkId: number): Promise<ManageDetailResult> {
  return browser.runtime.sendMessage({ type: manageDetail, linkId } satisfies ManageDetailRequest);
}

export function requestManageFolders(): Promise<ManageFoldersResult> {
  return browser.runtime.sendMessage({ type: manageFolders } satisfies ManageFoldersRequest);
}

export function requestUpdateManageLink(
  request: ManageUpdateLinkInput,
): Promise<ManageUpdateLinkResult> {
  return browser.runtime.sendMessage({
    ...request,
    type: manageUpdateLink,
  } satisfies ManageUpdateLinkRequest);
}

export function requestCompleteTodo(
  request: Omit<ManageCompleteTodoRequest, 'type'>,
): Promise<ManageCompleteTodoResult> {
  return browser.runtime.sendMessage({
    ...request,
    type: manageCompleteTodo,
  } satisfies ManageCompleteTodoRequest);
}

export function requestSaveTodos(
  request: Omit<ManageSaveTodosRequest, 'type'>,
): Promise<ManageSaveTodosResult> {
  return browser.runtime.sendMessage({
    ...request,
    type: manageSaveTodos,
  } satisfies ManageSaveTodosRequest);
}

export function requestDeleteLink(linkId: number): Promise<ManageDeleteLinkResult> {
  return browser.runtime.sendMessage({
    type: manageDeleteLink,
    linkId,
  } satisfies ManageDeleteLinkRequest);
}
