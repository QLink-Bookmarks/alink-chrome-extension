import { describe, expect, it } from 'vitest';
import { getSnippetLabel, splitSnippet, splitTitle } from './highlight';

describe('splitTitle', () => {
  it('highlights all case-insensitive matches without treating the keyword as markup', () => {
    expect(splitTitle('<b> Web <B>', ' <b> ')).toEqual([
      { value: '<b>', match: true },
      { value: ' Web ', match: false },
      { value: '<B>', match: true },
    ]);
  });
});

describe('splitSnippet', () => {
  it('folds whitespace and ignores ranges that would cut an emoji', () => {
    const text = '…  요리\n\t🍳 레시피  …';
    const emoji = text.indexOf('🍳');
    const recipe = text.indexOf('레시피');

    expect(
      splitSnippet(text, [
        { start: emoji, end: emoji + 1 },
        { start: recipe, end: recipe + 3 },
      ]),
    ).toEqual([
      { value: '…요리 🍳 ', match: false },
      { value: '레시피', match: true },
      { value: '…', match: false },
    ]);
    expect(getSnippetLabel(text)).toBe('요리 🍳 레시피');
  });

  it('windows a late server match at the preceding word and keeps following ranges', () => {
    const text = 'Introduction to slow cooking and then red beans for dinner';
    const beans = text.indexOf('red beans');
    const dinner = text.indexOf('dinner');

    expect(
      splitSnippet(text, [
        { start: dinner, end: dinner + 6 },
        { start: beans, end: beans + 9 },
      ]),
    ).toEqual([
      { value: '…and then ', match: false },
      { value: 'red beans', match: true },
      { value: ' for ', match: false },
      { value: 'dinner', match: true },
    ]);
  });

  it('keeps a surrogate pair whole at the window start without inserting a space', () => {
    const text = 'abcdefghijkl🍳123456789MATCH';
    const start = text.indexOf('MATCH');

    expect(splitSnippet(text, [{ start, end: start + 5 }])).toEqual([
      { value: '…🍳123456789', match: false },
      { value: 'MATCH', match: true },
    ]);
  });
});
