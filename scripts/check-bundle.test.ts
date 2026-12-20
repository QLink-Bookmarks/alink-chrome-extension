// @vitest-environment node
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { version } from '../package.json';
import { devKey } from '../wxt.config';
import { checkBundle } from './check-bundle';
import { iconSizes } from './generate-icons';

let workspace: string;
let root: string;
let zipPath: string;
const icons = Object.fromEntries(iconSizes.map((size) => [size, `icons/${size}.png`]));
const manifest = {
  manifest_version: 3,
  version,
  name: '__MSG_extensionName__',
  description: '__MSG_extensionDescription__',
  default_locale: 'ko',
  icons,
  action: { default_icon: icons },
  permissions: ['storage', 'contextMenus'],
  commands: {
    'save-page': {
      suggested_key: { default: 'Alt+Shift+S', mac: 'Alt+Shift+S' },
      description: '현재 페이지 저장',
    },
    'save-link-under-cursor': {
      suggested_key: { default: 'Alt+Shift+L', mac: 'Alt+Shift+L' },
      description: '커서 아래 링크 저장',
    },
    'search-links': {
      suggested_key: { default: 'Alt+Shift+F', mac: 'Alt+Shift+F' },
      description: '링크 검색',
    },
  },
  host_permissions: ['https://api.archivelink.app/*'],
  web_accessible_resources: [
    {
      resources: [
        'mates/characters/*/32/atlas.png',
        'mates/icons/for-32/hover-rays-blue.png',
        'mates/icons/for-32/hover-rays-gray.png',
        'mates/icons/for-32/hover-rays-pink.png',
        'mates/icons/for-32/bookmark-plus.png',
        'mates/icons/for-32/check.png',
        'mates/icons/for-32/folder-check.png',
        'mates/icons/for-32/saving-chain.png',
        'mates/icons/for-32/error.png',
        'mates/characters/*/64/atlas.png',
        'mates/icons/for-64/hover-rays-blue.png',
        'mates/icons/for-64/hover-rays-gray.png',
        'mates/icons/for-64/hover-rays-pink.png',
        'mates/icons/for-64/bookmark-plus.png',
        'mates/icons/for-64/check.png',
        'mates/icons/for-64/folder-check.png',
        'mates/icons/for-64/saving-chain.png',
        'mates/icons/for-64/error.png',
      ],
      matches: ['<all_urls>'],
      use_dynamic_url: true,
    },
  ],
  content_scripts: [
    { matches: ['<all_urls>'], all_frames: false, run_at: 'document_idle', js: ['content.js'] },
  ],
};
const fallback = ':host, * { --tw-ring-shadow: 0 0 #0000; }';

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'arcalinki-bundle-test-'));
  root = join(workspace, 'bundle');
  zipPath = join(workspace, 'store.zip');
  await mkdir(join(root, 'icons'), { recursive: true });
  await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest));
  await writeFile(join(root, 'content.js'), 'const css = ":host { display: block }";');
  for (const path of Object.values(icons)) {
    await writeFile(join(root, path), await readFile(join('public', path)));
  }
  const directory = join(root, '_locales', 'ko');
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, 'messages.json'),
    JSON.stringify({
      extensionName: { message: '링크 메이트 – ArcaLinki' },
      extensionDescription: { message: '제목 까먹어도 찾기 쉬운, AI가 정리해주는 북마크 아카이브' },
    }),
  );
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

test('accepts the expected store permissions, commands and fallback properties', async () => {
  await writeFile(
    join(root, 'app.css'),
    '@property --tw-ring-shadow { syntax: "*"; inherits: false; }',
  );
  await expect(checkBundle(root, fallback)).resolves.toBeUndefined();
});

test('rejects an extra permission', async () => {
  await writeFile(
    join(root, 'manifest.json'),
    JSON.stringify({ ...manifest, permissions: [...manifest.permissions, 'tabs'] }),
  );
  await expect(checkBundle(root, fallback)).rejects.toThrow(
    'permissions must be exactly ["storage","contextMenus"]',
  );
});

test.each([
  ['a missing command', { 'save-page': manifest.commands['save-page'] }],
  ['an action command', { ...manifest.commands, _execute_action: {} }],
  [
    'a different default key',
    {
      ...manifest.commands,
      'save-page': {
        ...manifest.commands['save-page'],
        suggested_key: { ...manifest.commands['save-page'].suggested_key, default: 'Alt+Shift+P' },
      },
    },
  ],
  [
    'a different Mac key',
    {
      ...manifest.commands,
      'save-link-under-cursor': {
        ...manifest.commands['save-link-under-cursor'],
        suggested_key: { default: 'Alt+Shift+L', mac: 'Alt+Shift+K' },
      },
    },
  ],
  [
    'a different description',
    {
      ...manifest.commands,
      'save-page': { ...manifest.commands['save-page'], description: '' },
    },
  ],
])('rejects %s', async (_name, commands) => {
  await writeFile(join(root, 'manifest.json'), JSON.stringify({ ...manifest, commands }));
  await expect(checkBundle(root, fallback)).rejects.toThrow('commands must be exactly');
});

test.each([
  'mates/catalog.json',
  'mates/icons/for-32/dots-pink.png',
  'mates/icons/for-64/selection-blue.png',
])('rejects exposing %s', async (resource) => {
  const [entry] = manifest.web_accessible_resources;
  await writeFile(
    join(root, 'manifest.json'),
    JSON.stringify({
      ...manifest,
      web_accessible_resources: [{ ...entry, resources: [...entry!.resources, resource] }],
    }),
  );
  await expect(checkBundle(root, fallback)).rejects.toThrow(
    'Expected only mate atlas, hover rays and head badge resources',
  );
});

test('rejects development pages and source sprite folders', async () => {
  await writeFile(join(root, 'dev-preview.html'), '');
  await mkdir(join(root, 'mates/example/strips'), { recursive: true });
  await expect(checkBundle(root, fallback)).rejects.toThrow(
    /dev-preview\.html[\s\S]*mates\/example\/strips/,
  );
});

test('rejects rem in a content script CSS string and in a stylesheet', async () => {
  await writeFile(join(root, 'content.js'), 'const css = `:host { padding: 1rem }`;');
  await writeFile(join(root, 'page.css'), 'html { font-size: 1rem }');
  await expect(checkBundle(root, fallback)).rejects.toThrow(
    /page\.css:.*rem[\s\S]*content\.js:.*rem/,
  );
});

test('reports inline CSS properties without a fallback', async () => {
  await writeFile(
    join(root, 'content.js'),
    'const css = "@property --tw-unknown { syntax: \'*\'; }";',
  );
  await expect(checkBundle(root, fallback)).rejects.toThrow(
    'missing Shadow fallback for @property --tw-unknown',
  );
});

test.each([
  [{ key: 'fixed-key' }, 'Unexpected manifest key key.'],
  [{ version: '9.0.0' }, 'Manifest version must match package.json'],
  [{ name: '링크 메이트 – ArcaLinki' }, 'Manifest name must be __MSG_extensionName__'],
  [
    { description: 'Short description' },
    'Manifest description must be __MSG_extensionDescription__',
  ],
  [{ default_locale: 'en' }, 'default_locale must be ko'],
  [{ icons: { 16: 'icons/16.png' } }, 'icons must list exactly'],
  [
    { action: { default_icon: { ...icons, 64: 'icons/64.png' } } },
    'action.default_icon must list exactly',
  ],
] as const)('rejects invalid manifest metadata (%s)', async (change, reason) => {
  await writeFile(join(root, 'manifest.json'), JSON.stringify({ ...manifest, ...change }));
  await expect(checkBundle(root, fallback)).rejects.toThrow(reason);
});

test('rejects an icon whose PNG dimensions differ from its name', async () => {
  await writeFile(join(root, 'icons/48.png'), await readFile(join(root, 'icons/32.png')));
  await expect(checkBundle(root, fallback)).rejects.toThrow('icons/48.png must be a 48×48px PNG');
});

test.each(['en', 'fr'])('rejects the extra %s locale folder', async (locale) => {
  await mkdir(join(root, '_locales', locale));
  await expect(checkBundle(root, fallback)).rejects.toThrow(
    '_locales must contain only the ko folder',
  );
});

test('rejects a missing Korean locale folder', async () => {
  await rm(join(root, '_locales', 'ko'), { recursive: true });
  await expect(checkBundle(root, fallback)).rejects.toThrow(
    '_locales must contain only the ko folder',
  );
});

test.each([
  ['extensionName', '이'.repeat(76), 75],
  ['extensionDescription', '설'.repeat(133), 132],
  ['extensionDescription', '', 132],
] as const)('rejects out-of-range localized %s strings (%#)', async (field, message, limit) => {
  const path = join(root, '_locales', 'ko', 'messages.json');
  const messages = JSON.parse(await readFile(path, 'utf8'));
  await writeFile(path, JSON.stringify({ ...messages, [field]: { message } }));
  await expect(checkBundle(root, fallback)).rejects.toThrow(
    `${field} must have a message of 1 to ${limit}`,
  );
});

test.each(['content.js.map', '.env', 'dev-auth.html', 'chunks/dev-isolation.js'])(
  'rejects a bundle with %s',
  async (file) => {
    if (file.startsWith('chunks/')) await mkdir(join(root, 'chunks'));
    await writeFile(join(root, file), '');
    await expect(checkBundle(root, fallback)).rejects.toThrow(`Unexpected bundle path ${file}`);
  },
);

test('rejects a nested manifest even when the bundle has a root manifest', async () => {
  const file = 'mates/icons/manifest.json';
  await mkdir(join(root, 'mates/icons'), { recursive: true });
  await writeFile(join(root, file), '{}');
  await expect(checkBundle(root, fallback)).rejects.toThrow(
    `Unexpected nested manifest in bundle: ${file}.`,
  );
});

test.each([
  ['a source map reference', 'app.js', '//# sourceMappingURL=inline', 'source map reference'],
  [
    'the development API',
    'app.js',
    '"https://dev.api.archivelink.app"',
    'development server address',
  ],
  ['the development app', 'page.html', 'https://dev.archivelink.app', 'development server address'],
  ['a localhost URL', 'app.css', 'url(http://localhost:1234)', 'development server address'],
  ['a loopback URL', 'app.json', '"https://127.0.0.1/path"', 'development server address'],
  ['a development entry point', 'app.js', '"dev-preview"', 'development entry point'],
  ['the development public key', 'app.js', JSON.stringify(devKey), 'development public key'],
])('rejects %s in text assets', async (_label, file, source, reason) => {
  await writeFile(join(root, file), source);
  await expect(checkBundle(root, fallback)).rejects.toThrow(`${file}: ${reason}`);
});

test('ignores the word localhost in library code', async () => {
  await writeFile(join(root, 'app.js'), 'const host = "localhost";');
  await expect(checkBundle(root, fallback)).resolves.toBeUndefined();
});

async function bundleFiles() {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const path = join(entry.parentPath, entry.name);
        return { name: path.slice(root.length + 1), content: await readFile(path) };
      }),
  );
}

async function writeZip(files: Awaited<ReturnType<typeof bundleFiles>>) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const { name, content } of files) {
    const filename = Buffer.from(name);
    const checksum = crc32(content);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt32LE(checksum, 14);
    header.writeUInt32LE(content.length, 18);
    header.writeUInt32LE(content.length, 22);
    header.writeUInt16LE(filename.length, 26);
    local.push(header, filename, content);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt32LE(checksum, 16);
    entry.writeUInt32LE(content.length, 20);
    entry.writeUInt32LE(content.length, 24);
    entry.writeUInt16LE(filename.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, filename);
    offset += header.length + filename.length + content.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  await writeFile(zipPath, Buffer.concat([...local, directory, end]));
}

test('accepts a ZIP matching the production bundle', async () => {
  await writeFile(join(root, 'icons/overlay_manifest.json'), '{}');
  await writeZip(await bundleFiles());
  await expect(checkBundle(root, fallback, undefined, zipPath)).resolves.toBeUndefined();
});

test('rejects a nested manifest even when the ZIP has a root manifest', async () => {
  const name = 'mates/characters/linky-pink/32/manifest.json';
  await writeZip([...(await bundleFiles()), { name, content: Buffer.from('{}') }]);
  await expect(checkBundle(root, fallback, undefined, zipPath)).rejects.toThrow(
    `Unexpected nested manifest in ZIP: ${name}.`,
  );
});

test('rejects a ZIP with the manifest in a subdirectory', async () => {
  const files = (await bundleFiles()).map((file) =>
    file.name === 'manifest.json' ? { ...file, name: 'nested/manifest.json' } : file,
  );
  await writeZip(files);
  await expect(checkBundle(root, fallback, undefined, zipPath)).rejects.toThrow(
    /at its root[\s\S]*Missing ZIP entry manifest.json[\s\S]*Unexpected ZIP entry nested\/manifest.json/,
  );
});

test('rejects a ZIP with an extra file', async () => {
  await writeZip([...(await bundleFiles()), { name: 'extra.html', content: Buffer.alloc(0) }]);
  await expect(checkBundle(root, fallback, undefined, zipPath)).rejects.toThrow(
    'Unexpected ZIP entry extra.html',
  );
});

test('rejects a ZIP file with a CRC32 different from the bundle', async () => {
  const files = await bundleFiles();
  const script = files.find(({ name }) => name === 'content.js')!;
  script.content = Buffer.alloc(script.content.length);
  await writeZip(files);
  await expect(checkBundle(root, fallback, undefined, zipPath)).rejects.toThrow(
    'ZIP entry content.js has a different CRC32',
  );
});

test('rejects changed file contents even when the ZIP directory CRC32 still matches', async () => {
  const files = await bundleFiles();
  const script = files.find(({ name }) => name === 'content.js')!;
  await writeZip(files);
  const zip = await readFile(zipPath);
  const data = zip.indexOf(script.content);
  zip[data] = zip.readUInt8(data) ^ 0xff;
  await writeFile(zipPath, zip);
  await expect(checkBundle(root, fallback, undefined, zipPath)).rejects.toThrow(
    'ZIP entry content.js has different contents',
  );
});
