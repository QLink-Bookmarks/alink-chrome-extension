// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';
import {
  decodePng,
  generateIcons,
  loadArchivedFolderFrame,
  validateFixedStoreIcon,
} from './generate-icons';

describe('store icons', () => {
  test('match the generated archived_folder pixels at 16, 32 and 48px', async () => {
    const icons = await generateIcons();
    expect(icons.map(({ size }) => size)).toEqual([16, 32, 48]);
    for (const { size, image } of icons) {
      const committed = decodePng(await readFile(`public/icons/${size}.png`));
      expect(committed).toEqual(image);
    }
  });

  test('keep the archived_folder frame colors with nearest-neighbor scaling', async () => {
    for (const { image, sourceSize, factor } of await generateIcons()) {
      if (factor < 1) continue;
      expect(Number.isInteger(factor)).toBe(true);
      const source = await loadArchivedFolderFrame(sourceSize);
      const colors = new Set<number>();
      for (let offset = 0; offset < source.pixels.length; offset += 4) {
        colors.add(source.pixels.readUInt32BE(offset));
      }
      const added = new Set<number>();
      for (let offset = 0; offset < image.pixels.length; offset += 4) {
        if (image.pixels[offset + 3] === 0) continue;
        const color = image.pixels.readUInt32BE(offset);
        if (!colors.has(color)) added.add(color);
      }
      expect(added.size).toBe(0);
    }
  });

  test('preserve the exact supplied 128px RGBA PNG bytes', async () => {
    const png = await readFile('public/icons/128.png');
    const image = decodePng(png);
    expect(image.width).toBe(128);
    expect(image.height).toBe(128);
    expect(() => validateFixedStoreIcon(png)).not.toThrow();
    expect(() => validateFixedStoreIcon(Buffer.concat([png, Buffer.alloc(1)]))).toThrow(
      'byte for byte',
    );
  });
});
