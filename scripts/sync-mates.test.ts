import { expect, test } from 'vitest';
import catalog from '../public/mates/catalog.json';
import { mateNames } from '../src/features/mate/mate-names';
import { renamePackageMates } from './sync-mates';

const originalNames = {
  a: '에이',
  book: '책',
  computer: '컴퓨터',
  hedgehog: '고슴도치',
  jun: '장준',
  min: '장민',
};
const accentNames = { pink: ' 분홍', blue: ' 파랑', gray: ' 회색', original: '' };
const manifests = import.meta.glob<{ displayName: string }>(
  '../public/mates/characters/*/*/manifest.json',
  { eager: true, import: 'default' },
);

test('uses the confirmed mate names in every bundled variant and when resyncing the package', () => {
  expect(mateNames).toEqual({
    a: '링키',
    book: '부키',
    computer: '비티',
    hedgehog: '호기',
    jun: '주니',
    min: '미니',
    circle: '없음',
  });
  for (const character of catalog.characters) {
    const { id, family, accent, displayName, path, sizes } = character;
    const familyName = family as keyof typeof originalNames;
    const suffix = accentNames[accent as keyof typeof accentNames];
    const expected = mateNames[familyName] + suffix;
    expect(displayName).toBe(expected);
    for (const size of sizes) {
      expect(manifests[`../public/mates/${path}/${size}/manifest.json`]?.displayName).toBe(
        expected,
      );
    }
    const original = {
      id: family === 'jun' || family === 'min' ? `jang${id}` : id,
      displayName: originalNames[familyName] + suffix,
    };
    expect(JSON.parse(renamePackageMates(JSON.stringify(original)))).toEqual({ id, displayName });
  }
});
