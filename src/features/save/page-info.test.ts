import { afterEach, describe, expect, it } from 'vitest';
import { readPageInfo } from './page-info';

afterEach(() => {
  document.head.replaceChildren();
});

describe('readPageInfo', () => {
  it('uses the current URL, hostname, and tab title even when the Open Graph title differs', () => {
    document.title = 'Tab title - Site';
    const meta = document.createElement('meta');
    meta.setAttribute('property', 'og:title');
    meta.content = '  OG\n  title  ';
    document.head.append(meta);

    expect(readPageInfo()).toEqual({
      url: location.href,
      hostname: location.hostname,
      title: 'Tab title - Site',
    });
  });

  it('normalizes the tab title and caps it at 300 when the Open Graph title is missing or blank', () => {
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
