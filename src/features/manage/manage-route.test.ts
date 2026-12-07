import { describe, expect, it } from 'vitest';
import { back, initialStack, pickLink, push, rootOf } from './manage-route';

const link = {
  linkId: 1,
  folderId: null,
  name: null,
  emoji: null,
  isShared: false,
  savedAt: '2026-12-07T00:00:00Z',
};

describe('management routes', () => {
  it('starts at the picker or menu and keeps the root when going back', () => {
    expect(initialStack([])).toEqual([]);
    const single = initialStack([link]);
    expect(single).toEqual([{ screen: 'menu', linkId: 1 }]);
    expect(back(single)).toBe(single);
    expect(back(push(single, { screen: 'delete', linkId: 1 }))).toEqual(single);

    const picker = initialStack([link, { ...link, linkId: 2 }]);
    expect(rootOf(picker)).toEqual({ screen: 'picker' });
    const picked = pickLink(picker, 2);
    expect(picked).toEqual([{ screen: 'picker' }, { screen: 'menu', linkId: 2 }]);
    expect(back(picked)).toEqual(picker);
  });

  it('stacks a requested entry after the menu for both entry paths', () => {
    expect(initialStack([link], 'info')).toEqual([
      { screen: 'menu', linkId: 1 },
      { screen: 'info', linkId: 1 },
    ]);
    const multiple = initialStack([link, { ...link, linkId: 2 }], 'memo');
    expect(multiple).toEqual([{ screen: 'picker' }]);
    expect(pickLink(multiple, 2, 'memo')).toEqual([
      { screen: 'picker' },
      { screen: 'menu', linkId: 2 },
      { screen: 'memo', linkId: 2 },
    ]);
  });
});
