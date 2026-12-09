// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';
import { decodePng, generateIcons, loadStandingFrame } from './generate-icons';

describe('store icons', () => {
  test('match the generated standing-frame pixels at every size', async () => {
    for (const { size, image } of await generateIcons()) {
      const committed = decodePng(await readFile(`public/icons/${size}.png`));
      expect(committed).toEqual(image);
    }
  });

  test('keep the standing-frame colors when enlarged', async () => {
    for (const { image, sourceSize, factor } of await generateIcons()) {
      if (factor < 1) continue;
      expect(Number.isInteger(factor)).toBe(true);
      const source = await loadStandingFrame(sourceSize);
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

  test('keep the 128px artwork inside the centered 96px square', async () => {
    const { pixels } = decodePng(await readFile('public/icons/128.png'));
    let outerPixels = 0;
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        if (x >= 16 && x < 112 && y >= 16 && y < 112) continue;
        if (pixels.readUInt8((y * 128 + x) * 4 + 3) > 0) outerPixels++;
      }
    }
    expect(outerPixels).toBe(0);
  });
});
