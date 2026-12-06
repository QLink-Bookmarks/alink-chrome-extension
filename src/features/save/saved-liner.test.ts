import { describe, expect, it } from 'vitest';
import { describeLinkSavedLiner, shortenLinkTitle } from './saved-liner';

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
        folderId: null,
        name: null,
        emoji: null,
        isShared: false,
      }),
    ).toBe('링크 겨울 캠핑 저장됨, 미분류');
  });
});
