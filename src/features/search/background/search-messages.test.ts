import { beforeEach, expect, it, vi } from 'vitest';
import { ApiHttpError, AuthRequiredError } from '@/lib/api/api-error';
import { searchLinks, searchOpenLink } from '../messages';
import { registerSearchMessages } from './search-messages';

const mocks = vi.hoisted(() => ({
  register: vi.fn(),
  page: vi.fn(),
  linkUrl: vi.fn(),
  createTab: vi.fn(),
}));
vi.mock('wxt/browser', () => ({ browser: { tabs: { create: mocks.createTab } } }));
vi.mock('@/features/auth/background/router', () => ({ registerMessageHandler: mocks.register }));
vi.mock('./search-api', () => ({ getSearchPage: mocks.page, getSearchLinkUrl: mocks.linkUrl }));

const tab = { id: 10, windowId: 3, index: 2 };
const url = 'https://example.com/saved';
const page = { links: [], nextCursor: null, hasNext: false };

function handler(
  type: string,
): (input: Record<string, unknown>, sender?: { tab?: typeof tab }) => Promise<unknown> {
  return mocks.register.mock.calls.find(([registered]) => registered === type)?.[1];
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.page.mockResolvedValue(page);
  mocks.linkUrl.mockResolvedValue(url);
  registerSearchMessages();
});

it.each([
  ['  가  ', undefined, '가'],
  [` ${'😀'.repeat(100)} `, 'A'.repeat(2048), '😀'.repeat(100)],
  ['검색', 'A'.repeat(496) + '+/8=', '검색'],
])(
  'passes only the trimmed keyword and original cursor to search',
  async (query, cursor, keyword) => {
    expect(
      await handler(searchLinks)(
        { type: searchLinks, query, cursor, title: 'Current page', url },
        { tab },
      ),
    ).toEqual({ status: 'ready', ...page });
    expect(mocks.page).toHaveBeenCalledExactlyOnceWith(keyword, cursor);
  },
);

it.each([
  {},
  { query: null },
  { query: 1 },
  { query: '   ' },
  { query: '😀'.repeat(100) + '가' },
  { query: 'a\u0000b' },
  { query: '\n검색' },
  { query: '검\t색' },
  { query: '검\u0085색' },
  { query: '검\u2028색' },
  { query: '검\u2029색' },
  { query: '검색', cursor: null },
  { query: '검색', cursor: 1 },
  { query: '검색', cursor: '' },
  { query: '검색', cursor: 'A'.repeat(2049) },
])('rejects invalid search input without making a request (%j)', async (input) => {
  expect(await handler(searchLinks)({ type: searchLinks, ...input })).toEqual({ status: 'failed' });
  expect(mocks.page).not.toHaveBeenCalled();
});

it.each([
  [new AuthRequiredError(), 'signed-out'],
  [new ApiHttpError(400, 'SERVER_ERROR'), 'failed'],
])('returns only the status when search fails (%s)', async (error, status) => {
  mocks.page.mockRejectedValue(error);
  expect(await handler(searchLinks)({ type: searchLinks, query: '검색' })).toEqual({ status });
});

it('uses the member detail URL and opens the tab beside the sender', async () => {
  expect(
    await handler(searchOpenLink)(
      { type: searchOpenLink, linkId: 7, url: 'https://example.com/other' },
      { tab },
    ),
  ).toEqual({ status: 'opened' });
  expect(mocks.linkUrl).toHaveBeenCalledExactlyOnceWith(7);
  expect(mocks.createTab).toHaveBeenCalledExactlyOnceWith({
    url,
    windowId: 3,
    index: 3,
    openerTabId: 10,
  });
});

it.each([undefined, '7', 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
  'rejects an invalid link ID (%s) without reading detail or opening a tab',
  async (linkId) => {
    expect(await handler(searchOpenLink)({ type: searchOpenLink, linkId }, { tab })).toEqual({
      status: 'failed',
    });
    expect(mocks.linkUrl).not.toHaveBeenCalled();
    expect(mocks.createTab).not.toHaveBeenCalled();
  },
);

it('rejects an open request without a sender tab', async () => {
  expect(await handler(searchOpenLink)({ type: searchOpenLink, linkId: 7 }, {})).toEqual({
    status: 'failed',
  });
  expect(mocks.linkUrl).not.toHaveBeenCalled();
  expect(mocks.createTab).not.toHaveBeenCalled();
});

it.each([
  [new AuthRequiredError(), 'signed-out'],
  [new ApiHttpError(403), 'failed'],
  [new ApiHttpError(404), 'failed'],
])('maps detail errors without opening a tab (%s)', async (error, status) => {
  mocks.linkUrl.mockRejectedValue(error);
  expect(await handler(searchOpenLink)({ type: searchOpenLink, linkId: 7 }, { tab })).toEqual({
    status,
  });
  expect(mocks.createTab).not.toHaveBeenCalled();
});

it('returns failed when Chrome rejects tab creation', async () => {
  mocks.createTab.mockRejectedValue(new Error('Cannot open tab'));
  expect(await handler(searchOpenLink)({ type: searchOpenLink, linkId: 7 }, { tab })).toEqual({
    status: 'failed',
  });
});
