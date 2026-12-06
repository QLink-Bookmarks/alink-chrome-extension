import { describe, expect, it } from 'vitest';
import { resolveLinkTarget } from './link-target';

const pageUrl = 'https://example.com/inbox';
const linkUrl = 'https://example.com/article';

describe('resolveLinkTarget', () => {
  it('uses the address as the title of a link with no visible text', () => {
    expect(
      resolveLinkTarget({ href: linkUrl, rawHref: '/article', text: ' \n ' }, pageUrl),
    ).toEqual({
      kind: 'link',
      url: linkUrl,
      title: linkUrl,
      hostname: 'example.com',
    });
  });

  it('normalizes the title whitespace and limits it to 300 characters', () => {
    const text = `  Link\n  title ${'x'.repeat(300)} `;
    expect(resolveLinkTarget({ href: linkUrl, rawHref: '/article', text }, pageUrl)).toEqual({
      kind: 'link',
      url: linkUrl,
      title: `Link title ${'x'.repeat(289)}`,
      hostname: 'example.com',
    });
  });

  it.each([
    { href: pageUrl, rawHref: '' },
    { href: pageUrl, rawHref: '  ' },
    { href: `${pageUrl}#`, rawHref: '#' },
    { href: 'javascript:void(0)', rawHref: 'javascript:void(0)' },
    { href: 'mailto:example@example.com', rawHref: 'mailto:example@example.com' },
    { href: 'tel:123', rawHref: 'tel:123' },
  ])('ignores an unsavable link with href attribute "$rawHref"', (link) => {
    expect(resolveLinkTarget({ ...link, text: 'Link' }, pageUrl)).toBeNull();
  });

  it.each([pageUrl, `${pageUrl}?utm_source=example`, `${pageUrl}#section`])(
    'resolves %s to the current page',
    (href) => {
      expect(resolveLinkTarget({ href, rawHref: href, text: 'Link' }, pageUrl)).toEqual({
        kind: 'page',
      });
    },
  );
});
