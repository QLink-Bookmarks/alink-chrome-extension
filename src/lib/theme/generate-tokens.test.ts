// @vitest-environment node
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { checkTokens, generateTokens, writeTokens } from '../../../scripts/generate-tokens';

let root: string;
let channel: string;
const tokenPath = 'src/styles/tokens.generated.css';
const selectors = [
  ':root',
  '.dark:root',
  ':root[data-accent="pink"]',
  '.dark:root[data-accent="pink"]',
  ':root[data-accent="blue"]',
  '.dark:root[data-accent="blue"]',
];
const style = selectors
  .map((selector) => `${selector} { --primary: 12 34% 56%; --radius: 0.875rem; }`)
  .join('\n');

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'alink-token-test-'));
  channel = join(root, 'channel');
  await mkdir(join(channel, 'lib'), { recursive: true });
  await Promise.all([
    writeFile(join(channel, 'global.css'), style),
    writeFile(
      join(channel, 'tailwind.config.js'),
      `
      module.exports = { theme: { extend: {
        colors: { primary: 'hsl(var(--primary))' },
        fontSize: { base: '0.8125rem' },
        borderRadius: {}, fontFamily: {}, boxShadow: {}, spacing: {}, minWidth: {},
        transitionDuration: {}, textColor: {},
      } } };
    `,
    ),
    writeFile(
      join(channel, 'lib/accent.ts'),
      'export const ACCENT_OPTIONS = ["gray", "pink", "blue"];',
    ),
    writeFile(
      join(channel, 'lib/theme-vars.ts'),
      'const NATIVE_VAR_KEYS = new Set<string>(["primary"]);',
    ),
  ]);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

test('generates identical bytes twice and converts rem at 16px', async () => {
  const first = await generateTokens(channel);
  await writeTokens(root, first);
  await expect(checkTokens(root, await generateTokens(channel))).resolves.toBeUndefined();
  expect(await readFile(join(root, tokenPath), 'utf8')).toContain('--radius: 14px;');
  const all = [...first.values()].join('\n');
  expect(all).toContain('--text-base: 13px;');
  expect(all).not.toMatch(/\drem\b/);
});

test('reports the variable and both values when channel colors drift', async () => {
  await writeTokens(root, await generateTokens(channel));
  await writeFile(join(channel, 'global.css'), style.replace('12 34% 56%', '98 76% 54%'));
  await expect(checkTokens(root, await generateTokens(channel))).rejects.toThrow(
    '--primary: 12 34% 56% -> 98 76% 54%',
  );
});

test('reports missing light or dark accent blocks', async () => {
  const missing = '.dark:root[data-accent="blue"]';
  await writeFile(
    join(channel, 'global.css'),
    style
      .split('\n')
      .filter((line) => !line.startsWith(missing))
      .join('\n'),
  );
  await expect(generateTokens(channel)).rejects.toThrow(`Missing token block ${missing}`);
});

test('reports missing native variables by CSS property name', async () => {
  await writeFile(
    join(channel, 'lib/theme-vars.ts'),
    'const NATIVE_VAR_KEYS = new Set(["chart1"]);',
  );
  await expect(generateTokens(channel)).rejects.toThrow('Missing token --chart-1');
});
