import { afterEach, describe, expect, it } from 'vitest';
import { readPageInfo } from './page-info';

afterEach(() => {
  document.head.replaceChildren();
});

describe('readPageInfo', () => {
  it('uses the current URL and hostname and prefers the normalized Open Graph title', () => {
    document.title = 'Tab title';
    const meta = document.createElement('meta');
    meta.setAttribute('property', 'og:title');
    meta.content = '  OG\n  title  ';
    document.head.append(meta);

    expect(readPageInfo()).toEqual({
      url: location.href,
      hostname: location.hostname,
      title: 'OG title',
    });
  });

  it('uses the tab title when the Open Graph title is missing or blank and caps it at 300', () => {
    document.title = `  Tab   ${'x'.repeat(300)} `;
    const expected = `Tab ${'x'.repeat(296)}`;
    expect(readPageInfo().title).toBe(expected);

    const meta = document.createElement('meta');
    meta.setAttribute('property', 'og:title');
    meta.content = '  ';
    document.head.append(meta);
    expect(readPageInfo().title).toBe(expected);
  });
});
