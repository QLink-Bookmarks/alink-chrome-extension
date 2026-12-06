import { browser } from 'wxt/browser';
import {
  saveOptions,
  savePageInfo,
  type SaveLinkRequest,
  type SaveLinkResult,
  type SaveOptionsRequest,
  type SaveOptionsResult,
  type SavePageInfoRequest,
  type SavePageInfoResult,
} from '../messages';

export function requestSaveOptions(): Promise<SaveOptionsResult> {
  return browser.runtime.sendMessage({ type: saveOptions } satisfies SaveOptionsRequest);
}

export function requestSaveLink(request: SaveLinkRequest): Promise<SaveLinkResult> {
  return browser.runtime.sendMessage(request);
}

export async function requestPageInfo(tabId: number): Promise<SavePageInfoResult | undefined> {
  let timer: number | undefined;
  const deadline = new Promise<undefined>((resolve) => {
    timer = window.setTimeout(resolve, 1000);
  });
  try {
    return await Promise.race([
      browser.tabs.sendMessage(tabId, { type: savePageInfo } satisfies SavePageInfoRequest),
      deadline,
    ]);
  } catch {
    return undefined;
  } finally {
    window.clearTimeout(timer);
  }
}
