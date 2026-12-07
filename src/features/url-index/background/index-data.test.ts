import { describe, expect, it } from 'vitest';
import {
  addLink,
  indexKey,
  listLinks,
  lookupKey,
  sortLinks,
  type LinkFields,
  type UrlIndex,
} from './index-data';

const url = 'https://example.com/path?a=1&b=2';
const first = '2026-01-01T00:00:00Z';
const next = '2026-01-01T00:00:00.000001Z';

function build(links: Partial<LinkFields>[]): UrlIndex {
  const index: UrlIndex = {
    version: 2,
    accountId: 'test',
    builtAt: 0,
    serverVersion: null,
    folders: {},
    entries: {},
  };
  links.forEach((link, i) =>
    addLink(
      index,
      {
        id: i + 1,
        url,
        title: `Link ${i + 1}`,
        folderId: i + 1,
        folderName: 'Folder',
        folderEmoji: '📂',
        createdAt: first,
        ...link,
      },
      i,
    ),
  );
  for (const entries of Object.values(index.entries)) sortLinks(entries);
  return index;
}

function lookup(index: UrlIndex, address = url) {
  return lookupKey(index, indexKey(address));
}

it('lists all links in index order, including links with the same folder and timestamp', () => {
  const index = build([{ folderId: 1 }, { folderId: null, createdAt: next }, { folderId: 1 }]);
  index.folders[1]!.isShared = true;
  const shared = { folderId: 1, name: 'Folder', emoji: '📂', isShared: true, savedAt: first };
  expect(listLinks(index, indexKey(`${url}&utm_source=campaign#heading`))).toEqual([
    { linkId: 2, folderId: null, name: null, emoji: null, isShared: false, savedAt: next },
    { linkId: 3, ...shared },
    { linkId: 1, ...shared },
  ]);
  expect(listLinks(index, indexKey('https://example.com/other'))).toEqual([]);
});

describe('saved URL lookup', () => {
  it('selects the latest folder and returns the others from newest to oldest', () => {
    const links = [{}, { createdAt: next }, { createdAt: '2026-01-01T00:00:00.000002Z' }];
    expect(lookup(build(links.slice(0, 2)))).toMatchObject({
      primary: { folderId: 2 },
      others: [{ folderId: 1 }],
    });
    expect(lookup(build(links))).toMatchObject({
      primary: { folderId: 3 },
      others: [{ folderId: 2 }, { folderId: 1 }],
      openActions: 3,
    });
  });

  it('counts a folder with duplicate links once and uses the larger ID on a timestamp tie', () => {
    expect(lookup(build([{ folderId: 1 }, { folderId: 1 }]))).toMatchObject({
      primary: { folderId: 1, linkId: 2 },
      others: [],
    });
    expect(lookup(build([{}, {}]))).toMatchObject({
      primary: { folderId: 2, linkId: 2 },
      others: [{ folderId: 1, linkId: 1 }],
    });
  });

  it('returns the saved title of each folder representative', () => {
    const index = build([
      { folderId: 1, title: 'Older link' },
      { folderId: 1, title: 'Other folder representative', createdAt: next },
      { folderId: 2, title: 'Primary link', createdAt: next },
    ]);
    expect(lookup(index)).toMatchObject({
      primary: { linkId: 3, title: 'Primary link' },
      others: [{ linkId: 2, title: 'Other folder representative' }],
    });
  });

  it('trims titles and stores at most 40 whole graphemes', () => {
    const title = `${'가'.repeat(39)}👩‍💻`;
    const index = build([{ title: `  ${title}나  ` }, { title: '  Short title  ' }]);
    expect(lookup(index)).toMatchObject({
      primary: { title: 'Short title' },
      others: [{ title }],
    });
  });

  it('groups uncategorized links and falls back to metadata supplied with a link', () => {
    expect(lookup(build([{}, { folderId: null, createdAt: next }]))).toMatchObject({
      primary: { folderId: null, name: null, emoji: null, isShared: false, linkId: 2 },
      others: [{ folderId: 1, name: 'Folder', emoji: '📂', isShared: false }],
    });
  });

  it('matches tracking, fragment, slash, host case and query order variants', () => {
    expect(
      lookup(build([{}]), ' HTTPS://EXAMPLE.COM/path/?b=2&utm_source=x&a=1&fbclid=y#top '),
    ).toMatchObject({ status: 'saved' });
  });

  it.each([
    'http://example.com/path?a=1&b=2',
    'https://www.example.com/path?a=1&b=2',
    'chrome://settings/',
    'file:///a.html',
    'https://example.com/?x={1}',
    'invalid',
  ])('answers not saved for %s', (address) => {
    expect(lookup(build([{}]), address)).toEqual({ status: 'not-saved' });
  });

  it('skips invalid stored URLs and accepts long addresses and raw Korean paths', () => {
    const long = `https://example.com/${'a'.repeat(2100)}`;
    const korean = 'https://example.com/한글';
    const index = build([
      { url: 'unreadable' },
      { url: 'ftp://example.com' },
      { url: long },
      { url: korean },
    ]);
    expect(Object.keys(index.entries)).toEqual([long, korean]);
    for (const address of [long, korean])
      expect(lookup(index, address)).toMatchObject({ status: 'saved' });
  });
});
