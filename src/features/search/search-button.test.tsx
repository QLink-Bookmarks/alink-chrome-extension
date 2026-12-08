import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestManageDetail, requestManageLinks } from '@/features/manage/client/manage-client';
import { ManagePanel } from '@/features/manage/manage-panel';
import type { ManageLinkEntry } from '@/features/manage/messages';
import { createSaveDraft, SaveForm } from '@/features/save/save-form';
import { useSaveOptionsQuery } from '@/features/save/use-save-options-query';
import { SearchButton } from './search-button';

const getAll = vi.hoisted(() => vi.fn<() => Promise<{ name: string; shortcut: string }[]>>());

vi.mock('wxt/browser', () => ({ browser: { commands: { getAll } } }));
vi.mock('@/features/manage/client/manage-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/manage/client/manage-client')>()),
  requestManageDetail: vi.fn(),
  requestManageLinks: vi.fn(),
}));

const entry: ManageLinkEntry = {
  linkId: 1,
  folderId: null,
  name: null,
  emoji: null,
  isShared: false,
  savedAt: '2026-01-01T00:00:00Z',
};
const page = { url: 'https://example.com', hostname: 'example.com', title: 'Example' };

function TestSaveForm({ target, onSearch }: { target: 'page' | 'link'; onSearch?: () => void }) {
  const options = useSaveOptionsQuery(false);
  return (
    <SaveForm
      page={page}
      target={target}
      draft={createSaveDraft(page.title)}
      options={options}
      unknown={false}
      saving="save"
      failed={false}
      onDraftChange={vi.fn()}
      onSubmit={vi.fn()}
      onSearch={onSearch}
    />
  );
}

beforeEach(() => {
  getAll.mockReset().mockResolvedValue([]);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SearchButton', () => {
  it.each(['Alt+Shift+F', ''])(
    'uses the assigned shortcut (%s) without adding visible text',
    async (shortcut) => {
      getAll.mockResolvedValue([{ name: 'search-links', shortcut }]);
      const onClick = vi.fn();
      render(<SearchButton onClick={onClick} />);
      const button = screen.getByRole('button', { name: '링크 검색' });

      await waitFor(() => expect(button.getAttribute('aria-keyshortcuts')).toBe(shortcut || null));
      expect(button.hasAttribute('data-search-opener')).toBe(true);
      expect(button.textContent).toBe('');
      fireEvent.click(button);
      expect(onClick).toHaveBeenCalledOnce();
    },
  );

  it.each(['page', 'link'] as const)(
    'places the enabled opener at the end of the %s save header',
    (target) => {
      const client = new QueryClient();
      const onSearch = vi.fn();
      const { rerender } = render(
        <QueryClientProvider client={client}>
          <TestSaveForm target={target} />
        </QueryClientProvider>,
      );
      expect(screen.queryByRole('button', { name: '링크 검색' })).toBeNull();
      rerender(
        <QueryClientProvider client={client}>
          <TestSaveForm target={target} onSearch={onSearch} />
        </QueryClientProvider>,
      );

      const button = screen.getByRole('button', { name: '링크 검색' });
      expect(button.parentElement?.className).toBe('save-form-header');
      expect(button.parentElement?.lastElementChild).toBe(button);
      fireEvent.click(button);
      expect(onSearch).toHaveBeenCalledOnce();
    },
  );

  it.each([1, 2])('shows the opener on the management root with %s saved links', async (count) => {
    vi.mocked(requestManageLinks).mockResolvedValue({
      status: 'ready',
      links: count === 1 ? [entry] : [entry, { ...entry, linkId: 2 }],
    });
    vi.mocked(requestManageDetail).mockResolvedValue({
      status: 'ready',
      link: {
        id: 1,
        title: page.title,
        url: page.url,
        createdAt: entry.savedAt,
        isOwner: true,
        folderId: null,
        folderName: null,
        folderEmoji: null,
        memo: null,
        todos: [],
      },
    });
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <ManagePanel
          surface="bubble"
          url={page.url}
          authRevision={0}
          openCount={1}
          drafts={{ authRevision: 0, revision: 0, links: {} }}
          onDraftsChange={vi.fn()}
          onActivity={vi.fn()}
          onAnnounce={vi.fn()}
          onOpenLink={vi.fn()}
          onClose={vi.fn()}
          onSignedOut={vi.fn()}
          onSearch={vi.fn()}
        />
      </QueryClientProvider>,
    );
    const button = await screen.findByRole('button', { name: '링크 검색' });
    if (count === 2) {
      expect(button.parentElement?.lastElementChild).toBe(button);
    } else {
      expect(button.nextElementSibling).toBe(
        screen.getByRole('button', { name: 'ALink에서 열기' }),
      );
      fireEvent.click(await screen.findByRole('button', { name: /저장된 링크 정보/ }));
      expect(screen.queryByRole('button', { name: '링크 검색' })).toBeNull();
    }
  });
});
