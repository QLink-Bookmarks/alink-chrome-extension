import type { SavePageInfoResult } from './messages';

export function readPageInfo(): SavePageInfoResult {
  const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content');
  const title = (ogTitle?.trim() || document.title).trim().replace(/\s+/g, ' ').slice(0, 300);
  return { url: location.href, hostname: location.hostname, title };
}
