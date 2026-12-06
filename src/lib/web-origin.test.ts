import { expect, it } from 'vitest';
import { linkDetailUrl, webOrigin } from './web-origin';

it('builds the web app detail URL using only the configured origin and the link ID', () => {
  expect(webOrigin).toBe('https://dev.archivelink.app');
  expect(linkDetailUrl(42)).toBe(`${webOrigin}/links/42`);
  expect(linkDetailUrl(Number.MAX_SAFE_INTEGER)).toBe(`${webOrigin}/links/9007199254740991`);
});

it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
  'rejects an invalid link ID %s',
  (id) => expect(linkDetailUrl(id)).toBeUndefined(),
);
