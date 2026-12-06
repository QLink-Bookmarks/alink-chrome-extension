import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { webOrigin } from '@/lib/web-origin';
import { describeLinkSavedLiner, SavedLiner, shortenLinkTitle } from './saved-liner';

describe('shortenLinkTitle', () => {
  it.each([
    ['  캠핑  ', '캠핑'],
    ['0123456789', '0123456789'],
    ['  0123456789a  ', '0123456789...'],
    ['12345678e\u0301👩‍👩‍👦🇰🇷', '12345678e\u0301👩‍👩‍👦...'],
  ])('shortens %j to %j', (title, expected) => {
    expect(shortenLinkTitle(title)).toBe(expected);
  });
});

describe('describeLinkSavedLiner', () => {
  it('uses the full title and the selected folder name', () => {
    expect(
      describeLinkSavedLiner('겨울 캠핑 준비물 목록과 체크리스트', {
        linkId: 2,
        folderId: 1,
        name: '캠핑',
        emoji: '⛺',
        isShared: true,
      }),
    ).toBe('링크 겨울 캠핑 준비물 목록과 체크리스트 저장됨, 캠핑');
  });

  it('names the uncategorized folder', () => {
    expect(
      describeLinkSavedLiner('겨울 캠핑', {
        linkId: 2,
        folderId: null,
        name: null,
        emoji: null,
        isShared: false,
      }),
    ).toBe('링크 겨울 캠핑 저장됨, 미분류');
  });
});

describe('SavedLiner', () => {
  const folder = { linkId: 42, folderId: 2, name: '캠핑', emoji: '⛺', isShared: true };

  it.each([
    [undefined, '⛺캠핑외 2개', '저장됨, 공유 폴더 캠핑, 외 2개'],
    [
      { title: '겨울 캠핑 장비 체크리스트' },
      '겨울 캠핑 장비 체...⛺캠핑',
      '링크 겨울 캠핑 장비 체크리스트 저장됨, 캠핑',
    ],
  ] as const)(
    'renders a mate link with the visible text %s and its existing name',
    (link, visible, name) => {
      const markup = renderToStaticMarkup(
        createElement(SavedLiner, {
          surface: 'mate',
          folder,
          link,
          othersCount: 2,
          shown: true,
          onOpen() {},
        }),
      );
      const rendered = new DOMParser().parseFromString(markup, 'text/html');
      const anchor = rendered.querySelector('a')!;
      expect(anchor.textContent).toBe(visible);
      expect(anchor.getAttribute('aria-label')).toBe(name);
      expect(anchor.querySelector('.saved-liner-dot')?.getAttribute('aria-hidden')).toBe('true');
      expect(anchor.querySelector('svg')?.classList.contains('saved-liner-shared') ?? false).toBe(
        !link,
      );
      expect(anchor.href).toBe(`${webOrigin}/links/42`);
      expect(anchor.target).toBe('_blank');
      expect(anchor.rel).toBe('noopener noreferrer');
    },
  );

  it('keeps the popup liner content and description', () => {
    const markup = renderToStaticMarkup(
      createElement(SavedLiner, { surface: 'popup', folder, othersCount: 2 }),
    );
    const rendered = new DOMParser().parseFromString(markup, 'text/html');
    expect(rendered.querySelector('.saved-liner-content')?.textContent).toBe('저장됨·⛺캠핑외 2개');
    expect(rendered.querySelector('.saved-liner-description')?.textContent).toBe(
      '저장됨, 공유 폴더 캠핑, 외 2개',
    );
    expect(rendered.querySelector('a, .saved-liner-dot')).toBeNull();
  });
});
