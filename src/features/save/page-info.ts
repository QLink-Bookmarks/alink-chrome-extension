import type { SavePageInfoResult } from './messages';

export function readPageInfo(): SavePageInfoResult {
  const title = document.title.trim().replace(/\s+/g, ' ').slice(0, 300);
  return { url: location.href, hostname: location.hostname, title };
}
