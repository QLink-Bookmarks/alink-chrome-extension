import { browser } from 'wxt/browser';
import {
  manageCompleteAction,
  manageDeleteLink,
  manageDetail,
  manageFolders,
  manageLinks,
  manageSaveActions,
  manageUpdateLink,
  type ManageCompleteActionRequest,
  type ManageCompleteActionResult,
  type ManageDeleteLinkRequest,
  type ManageDeleteLinkResult,
  type ManageDetailRequest,
  type ManageDetailResult,
  type ManageFoldersRequest,
  type ManageFoldersResult,
  type ManageLinksRequest,
  type ManageLinksResult,
  type ManageSaveActionsRequest,
  type ManageSaveActionsResult,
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

export function requestCompleteAction(
  request: Omit<ManageCompleteActionRequest, 'type'>,
): Promise<ManageCompleteActionResult> {
  return browser.runtime.sendMessage({
    ...request,
    type: manageCompleteAction,
  } satisfies ManageCompleteActionRequest);
}

export function requestSaveActions(
  request: Omit<ManageSaveActionsRequest, 'type'>,
): Promise<ManageSaveActionsResult> {
  return browser.runtime.sendMessage({
    ...request,
    type: manageSaveActions,
  } satisfies ManageSaveActionsRequest);
}

export function requestDeleteLink(linkId: number): Promise<ManageDeleteLinkResult> {
  return browser.runtime.sendMessage({
    type: manageDeleteLink,
    linkId,
  } satisfies ManageDeleteLinkRequest);
}
