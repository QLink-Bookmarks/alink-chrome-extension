import { beforeEach, expect, it, vi } from 'vitest';
import { getSearchLinkUrl, getSearchPage } from './search-api';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/lib/api/api-client', () => ({ apiRequest: mocks.request }));

beforeEach(() => vi.resetAllMocks());

it('requests ten links by similarity and follows the server cursor without reordering results', async () => {
  const cursor = 'A'.repeat(496) + '+/8=';
  const first = {
    id: 1,
    title: 'First match',
    url: 'https://example.com/first',
    folderName: 'Team',
    folderEmoji: '📂',
    contentSnippet: { text: 'First match', highlights: [{ start: 6, end: 11 }], extra: 'omit' },
    tags: ['omit'],
  };
  const second = { id: 8, title: 'Second match', url: 'https://example.com/second' };
  mocks.request
    .mockResolvedValueOnce({ contents: [first, second], hasNext: true, nextCursor: cursor })
    .mockResolvedValueOnce({ contents: [], hasNext: false });

  const page = await getSearchPage('match');
  expect(page).toEqual({
    links: [
      {
        linkId: 1,
        title: first.title,
        url: first.url,
        folderName: first.folderName,
        folderEmoji: first.folderEmoji,
        snippet: { text: 'First match', highlights: [{ start: 6, end: 11 }] },
      },
      {
        linkId: 8,
        title: second.title,
        url: second.url,
        folderName: null,
        folderEmoji: null,
        snippet: null,
      },
    ],
    nextCursor: cursor,
    hasNext: true,
  });
  expect(await getSearchPage('match', page.nextCursor!)).toEqual({
    links: [],
    nextCursor: null,
    hasNext: false,
  });
  expect(mocks.request.mock.calls).toEqual([
    [
      '/api/links',
      { query: { query: 'match', orderKey: 'similarity', size: 10, cursor: undefined } },
    ],
    ['/api/links', { query: { query: 'match', orderKey: 'similarity', size: 10, cursor } }],
  ]);
});

it.each([
  [true, 'https://example.com/owner#anchor'],
  [false, 'http://example.com/shared?utm_source=saved'],
])(
  'reads the original HTTP(S) address from member detail with isOwner=%s',
  async (isOwner, url) => {
    mocks.request.mockResolvedValue({ isOwner, url });
    await expect(getSearchLinkUrl(7)).resolves.toBe(url);
    expect(mocks.request).toHaveBeenCalledExactlyOnceWith('/api/links/7');
  },
);

it.each([
  { url: 'https://example.com/public' },
  { isOwner: true, url: 'javascript:void(0)' },
  { isOwner: false, url: 'https://' },
  { isOwner: true, url: null },
])('rejects detail that cannot supply a member HTTP(S) address (%j)', async (detail) => {
  mocks.request.mockResolvedValue(detail);
  await expect(getSearchLinkUrl(7)).rejects.toMatchObject({ status: 404 });
});
