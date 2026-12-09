import { afterEach, expect, test, vi } from 'vitest';
import sprite32 from '../../../public/mates/characters/a-pink/32/manifest.json';
import sprite64 from '../../../public/mates/characters/a-pink/64/manifest.json';
import { loadMateAssets, readMateSettings } from './assets';

vi.mock('wxt/browser', () => ({
  browser: { runtime: { getURL: (path: string) => `chrome-extension://fixture${path}` } },
}));

afterEach(() => vi.unstubAllGlobals());

test('defaults missing and unknown settings and accepts circle and both uncolored characters', () => {
  const defaults = { character: 'a-pink', size: 32, visible: true };
  expect(readMateSettings(undefined, undefined, undefined)).toEqual(defaults);
  expect(readMateSettings('../a-blue', '64', null)).toEqual(defaults);
  for (const character of ['jun', 'min', 'circle']) {
    expect(readMateSettings(character, 64, false)).toEqual({ character, size: 64, visible: false });
  }
});

test.each([32, 64] as const)('keeps the circle the same size with the %i setting', async (size) => {
  vi.stubGlobal('Image', undefined);
  expect(await loadMateAssets('circle', size)).toEqual({
    kind: 'circle',
    manifest: { id: 'circle', frameSize: size },
    layout: { stageSize: 24, rects: { body: [4, 4, 16, 16] } },
  });
});

test.each([
  { sprite: sprite32, size: 32 },
  { sprite: sprite64, size: 64 },
] as const)('decodes every head badge at $size pixels', async ({ sprite, size }) => {
  const decoded: string[] = [];
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      naturalWidth = sprite.atlasColumns * sprite.frameSize;
      naturalHeight = sprite.atlasRows * sprite.frameSize;
      decode() {
        decoded.push(this.src);
        return Promise.resolve();
      }
    },
  );
  const assets = await loadMateAssets('a-pink', size);
  if (assets.kind !== 'sprite') throw new Error('Expected sprite assets.');
  const { atlas, hoverRays, headBadges } = assets;
  const origin = 'chrome-extension://fixture/mates';
  const icons = `${origin}/icons/for-${size}`;
  expect(atlas).toBe(`${origin}/characters/a-pink/${size}/atlas.png`);
  expect(hoverRays).toBe(`${icons}/hover-rays-pink.png`);
  expect(headBadges).toEqual({
    'bookmark-plus': `${icons}/bookmark-plus.png`,
    check: `${icons}/check.png`,
    'folder-check': `${icons}/folder-check.png`,
    'saving-chain': `${icons}/saving-chain.png`,
    error: `${icons}/error.png`,
  });
  expect(decoded).toEqual([atlas, hoverRays, ...Object.values(headBadges)]);
});
