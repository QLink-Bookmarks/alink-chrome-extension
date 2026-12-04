import { expect, test } from 'vitest';
import { readMateSettings } from './assets';

test('defaults missing and unknown settings and accepts both uncolored characters', () => {
  const defaults = { character: 'a-pink', size: 32, visible: true };
  expect(readMateSettings(undefined, undefined, undefined)).toEqual(defaults);
  expect(readMateSettings('../a-blue', '64', null)).toEqual(defaults);
  for (const character of ['jun', 'min']) {
    expect(readMateSettings(character, 64, false)).toEqual({ character, size: 64, visible: false });
  }
});
