// @vitest-environment node
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { checkBundle } from './check-bundle';

let root: string;
const manifest = {
  manifest_version: 3,
  permissions: ['storage'],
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
  root = await mkdtemp(join(tmpdir(), 'alink-bundle-test-'));
  await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest));
  await writeFile(join(root, 'content.js'), 'const css = ":host { display: block }";');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

test('accepts the expected store permissions and fallback properties', async () => {
  await writeFile(
    join(root, 'app.css'),
    '@property --tw-ring-shadow { syntax: "*"; inherits: false; }',
  );
  await expect(checkBundle(root, fallback)).resolves.toBeUndefined();
});

test('rejects an extra permission', async () => {
  await writeFile(
    join(root, 'manifest.json'),
    JSON.stringify({ ...manifest, permissions: ['storage', 'tabs'] }),
  );
  await expect(checkBundle(root, fallback)).rejects.toThrow(
    'permissions must be exactly ["storage"]',
  );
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
