import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ManageLink } from '@/features/manage/messages';
import type { SavedFolder } from '@/features/url-index/messages';
import { defaultPreviewSettings } from './preview-settings';
import { SavedPreview } from './saved-preview';

const folder: SavedFolder = {
  linkId: 1,
  title: '가나다라마바사아자차카타',
  folderId: 2,
  name: '레시피',
  emoji: null,
  isShared: true,
};

const detail: ManageLink = {
  id: folder.linkId,
  url: 'https://example.com',
  title: folder.title,
  memo: '한 줄\n가나다라마바사아자차카타파하',
  folderId: folder.folderId,
  folderName: folder.name,
  folderEmoji: folder.emoji,
  createdAt: '2026-01-01T00:00:00Z',
  isOwner: true,
  actions: [
    {
      id: 1,
      title: '끝난 액션',
      completedAt: '2026-01-02T00:00:00Z',
      reminderAt: null,
      repeatUntil: null,
      repeatDays: null,
      repeatTime: null,
    },
  ],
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
        settings={{ ...defaultPreviewSettings, title, folderStyle: showFolder ? 'always' : 'off' }}
        shown
        authRevision={0}
        now={0}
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
        settings={{ ...defaultPreviewSettings, memo: true }}
        shown={false}
        detail={detail}
        authRevision={0}
        now={0}
        onOpen={vi.fn()}
      />,
    );
    const preview = container.firstElementChild;
    expect(preview?.getAttribute('data-shape')).toBe('card');
    expect(preview?.hasAttribute('inert')).toBe(true);
    expect(preview?.querySelector('.saved-preview-title')?.textContent).toBe(folder.title);
    expect(preview?.lastElementChild?.textContent).toBe('한 줄 가나다라마바사아자차카...');
  });

  it('uses the confirmed summary label and hides empty sections', () => {
    const props = {
      folder,
      othersCount: 0,
      settings: { ...defaultPreviewSettings, actions: true, memo: true },
      shown: true,
      authRevision: 0,
      now: 0,
      onOpen: vi.fn(),
    };
    const { container, rerender } = render(<SavedPreview {...props} detail={detail} />);
    expect(screen.getByRole('button', { name: '액션 보기, 액션 모두 완료' })).toBeTruthy();
    expect(screen.getByText('모두 완료').parentElement?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('button', { name: '메모 보기' })).toBeTruthy();

    rerender(<SavedPreview {...props} detail={{ ...detail, actions: [], memo: null }} />);
    expect(screen.queryByRole('button', { name: /액션 보기|메모 보기/ })).toBeNull();
    expect(container.firstElementChild?.getAttribute('data-shape')).toBe('line');
  });
});
