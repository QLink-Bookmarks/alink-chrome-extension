// @vitest-environment node
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { devKey } from '../wxt.config';

const run = promisify(execFile);
const script = resolve('scripts/store-verify-copy.ts');
const bundlePath = '.output/chrome-mv3-production';
const zipPath = '.output/arcalinki-chrome-extension-test-chrome.zip';
const manifest = JSON.stringify({ manifest_version: 3 });
const archive = Buffer.from('existing ZIP bytes');
let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'arcalinki-store-copy-test-'));
  await mkdir(join(root, bundlePath), { recursive: true });
  await writeFile(join(root, bundlePath, 'manifest.json'), manifest);
  await writeFile(join(root, bundlePath, 'background.js'), 'background');
  await writeFile(join(root, zipPath), archive);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function expectSourceUnchanged() {
  expect(await readFile(join(root, bundlePath, 'manifest.json'), 'utf8')).toBe(manifest);
  expect(await readFile(join(root, bundlePath, 'background.js'), 'utf8')).toBe('background');
  expect(await readdir(join(root, bundlePath))).toEqual(['background.js', 'manifest.json']);
  expect(await readFile(join(root, zipPath))).toEqual(archive);
}

test('prints the extension ID and adds the key to the copy alone', async () => {
  const key = 'store-key.txt';
  await writeFile(join(root, key), devKey);
  const { stdout } = await run('bun', [script, '--', '--key', key], { cwd: root });
  expect(stdout.trim()).toBe('obnlnmdeecgcafhkdcgkidhgjhmaleik');
  const copy = join(root, 'output/store-verify');
  const copiedManifest = JSON.parse(await readFile(join(copy, 'manifest.json'), 'utf8'));
  expect(copiedManifest.manifest_version).toBe(3);
  expect(copiedManifest.key === devKey).toBe(true);
  expect(await readFile(join(copy, 'background.js'), 'utf8')).toBe('background');
  await expectSourceUnchanged();
});

test.each([
  ['missing.txt', 'Could not read the public key file.'],
  ['invalid.txt', 'Invalid public key.'],
])('rejects %s without creating a copy', async (key, reason) => {
  await writeFile(join(root, 'invalid.txt'), Buffer.from('invalid').toString('base64'));
  await expect(run('bun', [script, '--key', key], { cwd: root })).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringContaining(reason),
  });
  await expect(readdir(join(root, 'output'))).rejects.toMatchObject({ code: 'ENOENT' });
  await expectSourceUnchanged();
});
