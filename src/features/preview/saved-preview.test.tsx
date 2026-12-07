import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SavedFolder } from '@/features/url-index/messages';
import { SavedPreview } from './saved-preview';

const folder: SavedFolder = {
  linkId: 1,
  title: '가나다라마바사아자차카타',
  folderId: 2,
  name: '레시피',
  emoji: null,
  isShared: true,
};

afterEach(cleanup);

describe('SavedPreview', () => {
  it.each([
    [true, true, 'line', '가나다라마바사아자차...📁레시피외 1개'],
    [true, false, 'line', '가나다라마바사아자차...'],
    [false, true, 'line', '📁레시피외 1개'],
    [false, false, 'dot', ''],
  ])('shows the selected title (%s) and folder (%s)', (title, showFolder, shape, text) => {
    const { container } = render(
      <SavedPreview
        folder={folder}
        othersCount={1}
        settings={{ title, folder: showFolder }}
        shown
        onOpen={vi.fn()}
      />,
    );
    const head = screen.getByRole('button', {
      name: `저장됨, ${folder.title}, 공유 폴더 레시피, 외 1개`,
    });
    expect(head.textContent).toBe(text);
    expect(container.firstElementChild?.getAttribute('data-shape')).toBe(shape);
    expect(head.querySelector('.saved-preview-dot')).not.toBeNull();
    expect(!!head.querySelector('.saved-preview-shared')).toBe(showFolder);
  });

  it('keeps the complete title in a card and marks a hidden preview inert', () => {
    const { container } = render(
      <SavedPreview
        folder={folder}
        othersCount={0}
        settings={{ title: true, folder: true }}
        shown={false}
        sections={<div>메모</div>}
        onOpen={vi.fn()}
      />,
    );
    const preview = container.firstElementChild;
    expect(preview?.getAttribute('data-shape')).toBe('card');
    expect(preview?.hasAttribute('inert')).toBe(true);
    expect(preview?.querySelector('.saved-preview-title')?.textContent).toBe(folder.title);
    expect(preview?.lastElementChild?.textContent).toBe('메모');
  });
});
