export const webOrigin =
  import.meta.env.MODE === 'production' ? 'https://archivelink.app' : 'https://dev.archivelink.app';

export function linkDetailUrl(id: number): string | undefined {
  if (!Number.isSafeInteger(id) || id <= 0) return;
  return new URL(`/links/${id}`, webOrigin).href;
}
