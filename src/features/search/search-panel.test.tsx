import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestSearchLinks } from './client/search-client';
import type { SearchLink, SearchLinksResult } from './messages';
import { SearchPanel } from './search-panel';

vi.mock('./client/search-client', () => ({ requestSearchLinks: vi.fn() }));

const request = vi.mocked(requestSearchLinks);
const scrollIntoView = vi.fn();

function link(linkId: number, title: string): SearchLink {
  return {
    linkId,
    title,
    url: 'https://example.com/recipe',
    folderName: null,
    folderEmoji: null,
    snippet: null,
  };
}

function page(links: SearchLink[], nextCursor: string | null = null, hasNext = !!nextCursor) {
  return { status: 'ready', links, nextCursor, hasNext } as const satisfies SearchLinksResult;
}

function mountPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const onOpen = vi.fn();
  const onExpand = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <SearchPanel
        surface="bubble"
        authRevision={1}
        openCount={1}
        onBack={vi.fn()}
        onOpen={onOpen}
        onSignedOut={vi.fn()}
        onExpand={onExpand}
      />
    </QueryClientProvider>,
  );
  return { input: screen.getByRole<HTMLInputElement>('combobox'), onOpen, onExpand };
}

async function advance(ms: number) {
  await act(async () => vi.advanceTimersByTimeAsync(ms));
  await act(async () => vi.advanceTimersByTimeAsync(0));
}

beforeEach(() => {
  vi.useFakeTimers();
  request.mockReset();
  scrollIntoView.mockClear();
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    value: scrollIntoView,
  });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('SearchPanel', () => {
  it('does not request blank input and debounces each completed keyword', async () => {
    request.mockResolvedValue(page([link(1, 'Pasta')]));
    const { input } = mountPanel();
    expect(document.activeElement).toBe(input);
    expect(input.maxLength).toBe(200);
    expect(input.getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id);
    expect(screen.getByRole('status').textContent).toBe('');

    fireEvent.change(input, { target: { value: '   ' } });
    await advance(350);
    expect(request).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: ' p ' } });
    await advance(299);
    expect(request).not.toHaveBeenCalled();
    await advance(1);
    expect(request).toHaveBeenCalledExactlyOnceWith('p', undefined);

    fireEvent.change(input, { target: { value: 'pa' } });
    await advance(150);
    fireEvent.change(input, { target: { value: ' pasta ' } });
    await advance(301);
    expect(request.mock.calls).toEqual([
      ['p', undefined],
      ['pasta', undefined],
    ]);
    expect(screen.getByRole('option', { name: 'Pasta' })).toBeTruthy();

    fireEvent.change(input, { target: { value: '   ' } });
    expect(screen.queryByRole('option')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('');
    await advance(350);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('searches after a pause during Hangul composition and ignores composing arrows and Enter', async () => {
    request.mockResolvedValue(page([link(1, '한글 문서')]));
    const { input, onOpen } = mountPanel();

    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: '한ㄱ' } });
    await advance(150);
    fireEvent.change(input, { target: { value: ' 한글 ' } });
    await advance(299);
    expect(request).not.toHaveBeenCalled();
    await advance(1);
    expect(request).toHaveBeenCalledExactlyOnceWith('한글', undefined);

    const row = screen.getByRole('option', { name: '한글 문서' });
    fireEvent.keyDown(input, { key: 'ArrowDown', isComposing: true });
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    fireEvent.pointerMove(row);
    expect(input.getAttribute('aria-activedescendant')).toBe(row.id);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onOpen).not.toHaveBeenCalled();

    fireEvent.compositionEnd(input);
    await advance(301);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('keeps previous rows and their highlights while the next keyword is pending', async () => {
    const recipe = {
      ...link(1, 'Pasta recipes and PASTA tips'),
      folderName: '요리',
      snippet: {
        text: 'Introduction to slow cooking and then red beans for dinner',
        highlights: [{ start: 38, end: 47 }],
      },
    };
    const pending = Promise.withResolvers<SearchLinksResult>();
    request.mockResolvedValueOnce(page([recipe])).mockReturnValueOnce(pending.promise);
    const { input, onExpand } = mountPanel();
    fireEvent.change(input, { target: { value: 'pasta' } });
    await advance(301);

    const row = screen.getByRole('option', { name: recipe.title });
    expect(within(row).getByText('요리')).toBeTruthy();
    expect(within(row).getByText('example.com')).toBeTruthy();
    expect([...row.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual([
      'Pasta',
      'PASTA',
      'red beans',
    ]);
    expect(row.querySelector('.search-snippet')?.textContent).toBe(
      '…and then red beans for dinner',
    );
    expect(screen.getByRole('status').textContent).toBe('링크 1개를 찾았어요');
    expect(onExpand).toHaveBeenCalledOnce();

    fireEvent.change(input, { target: { value: 'slow dinner' } });
    await advance(301);
    expect(row.querySelector('mark')?.textContent).toBe('Pasta');
    expect(input.parentElement?.querySelector('.save-spinner')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('');
    await advance(1000);
    expect(screen.getByRole('status').textContent).toBe('검색 중…');

    pending.resolve(page([]));
    await advance(1);
    expect(screen.queryByRole('option')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe("'slow dinner'에 맞는 링크가 없어요");
    expect(input.parentElement?.querySelector('.save-spinner')).toBeNull();
    expect(input.closest('.search-panel')?.getAttribute('data-expanded')).toBe('true');
  });

  it('keeps the latest results when an older request finishes later', async () => {
    const earlier = Promise.withResolvers<SearchLinksResult>();
    request.mockReturnValueOnce(earlier.promise).mockResolvedValueOnce(page([link(2, 'Rice')]));
    const { input } = mountPanel();
    fireEvent.change(input, { target: { value: 'pasta' } });
    await advance(301);
    fireEvent.change(input, { target: { value: 'rice' } });
    await advance(301);
    expect(screen.getByRole('option', { name: 'Rice' })).toBeTruthy();

    earlier.resolve(page([link(1, 'Pasta')]));
    await advance(1);
    expect(screen.getAllByRole('option').map(({ textContent }) => textContent)).toEqual([
      '🗂️Rice미분류· example.com',
    ]);
  });

  it('keeps an empty result associated with its keyword until the next reply', async () => {
    const pending = Promise.withResolvers<SearchLinksResult>();
    request.mockResolvedValueOnce(page([])).mockReturnValueOnce(pending.promise);
    const { input } = mountPanel();
    const status = screen.getByRole('status');
    fireEvent.change(input, { target: { value: 'pasta' } });
    await advance(301);
    expect(status.textContent).toBe("'pasta'에 맞는 링크가 없어요");

    fireEvent.change(input, { target: { value: 'pasta recipes' } });
    expect(status.textContent).toBe("'pasta'에 맞는 링크가 없어요");
    await advance(301);
    expect(status.textContent).toBe("'pasta'에 맞는 링크가 없어요");

    pending.resolve(page([link(1, 'Pasta recipes')]));
    await advance(1);
    expect(status.textContent).toBe('링크 1개를 찾았어요');
    expect(screen.getByRole('option', { name: 'Pasta recipes' })).toBeTruthy();
  });

  it.each(['Enter', 'the same trimmed input', 'a replacement keyword'])(
    'retries a first-page failure through %s',
    async (retry) => {
      request
        .mockResolvedValueOnce({ status: 'failed' })
        .mockResolvedValueOnce(page([link(1, 'Recipe')]));
      const { input } = mountPanel();
      fireEvent.change(input, { target: { value: 'pasta' } });
      await advance(301);
      expect(screen.getByRole('status').textContent).toBe('링크를 불러오지 못했어요');

      if (retry === 'Enter') fireEvent.keyDown(input, { key: 'Enter' });
      else
        fireEvent.change(input, {
          target: { value: retry === 'the same trimmed input' ? ' pasta ' : 'rice' },
        });
      await advance(301);
      expect(request.mock.calls).toEqual([
        ['pasta', undefined],
        [retry === 'a replacement keyword' ? 'rice' : 'pasta', undefined],
      ]);
      expect(screen.getByRole('option', { name: 'Recipe' })).toBeTruthy();
    },
  );

  it('moves and clears the active row through the keyboard without moving input focus', async () => {
    const first = link(1, 'Pasta');
    request.mockResolvedValue(page([first, link(2, 'Pasta tips')]));
    const { input, onOpen } = mountPanel();
    fireEvent.change(input, { target: { value: 'pasta' } });
    await advance(301);
    const firstRow = screen.getByRole('option', { name: 'Pasta' });
    const secondRow = screen.getByRole('option', { name: 'Pasta tips' });

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-activedescendant')).toBe(firstRow.id);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-activedescendant')).toBe(secondRow.id);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onOpen).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(first);
    fireEvent.change(input, { target: { value: 'pastaa' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it.each(['repeated', 'missing'])(
    'stops at a %s cursor and advances to the new row on ArrowDown',
    async (cursorState) => {
      const cursor = '+/='.repeat(167);
      request
        .mockResolvedValueOnce(page([link(9, 'First'), link(2, 'Second')], cursor))
        .mockResolvedValueOnce(
          page([link(7, 'Third')], cursorState === 'repeated' ? cursor : null, true),
        );
      const { input } = mountPanel();
      fireEvent.change(input, { target: { value: 'pasta' } });
      await advance(301);
      expect(screen.getByRole('status').textContent).toBe('링크 2개 이상을 찾았어요');
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      await advance(1);

      const thirdRow = screen.getByRole('option', { name: 'Third' });
      expect(input.getAttribute('aria-activedescendant')).toBe(thirdRow.id);
      expect(
        screen.getAllByRole('option').map((row) => row.querySelector('.search-title')?.textContent),
      ).toEqual(['First', 'Second', 'Third']);
      expect(screen.getByRole('status').textContent).toBe('링크 3개를 찾았어요');
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      await advance(1);
      expect(request.mock.calls).toEqual([
        ['pasta', undefined],
        ['pasta', cursor],
      ]);
    },
  );
});
