// @vitest-environment node
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';
import catalog from '../public/mates/catalog.json';
import { mateNames } from '../src/features/mate/mate-names';
import { listMateBundleFiles, renamePackageMates, syncMates } from './sync-mates';

const sourceMates = {
  linky: { family: 'a', displayName: '에이' },
  booky: { family: 'book', displayName: '책' },
  bitty: { family: 'computer', displayName: '컴퓨터' },
  hoggy: { family: 'hedgehog', displayName: '고슴도치' },
  juni: { family: 'jangjun', displayName: '장준' },
  mini: { family: 'jangmin', displayName: '장민' },
};
const accentNames = { pink: ' 분홍', blue: ' 파랑', gray: ' 회색', original: '' };
const manifests = import.meta.glob<{ id: string; family: string; displayName: string }>(
  '../public/mates/characters/*/*/sprite.json',
  { eager: true, import: 'default' },
);

test('uses the confirmed mate names in every bundled variant and when resyncing the package', () => {
  expect(mateNames).toEqual({
    linky: '링키',
    booky: '부키',
    bitty: '비티',
    hoggy: '호기',
    juni: '주니',
    mini: '미니',
    circle: '없음',
  });
  for (const character of catalog.characters) {
    const { id, family, accent, displayName, path, sizes } = character;
    const familyName = family as keyof typeof sourceMates;
    const suffix = accentNames[accent as keyof typeof accentNames];
    const expected = mateNames[familyName] + suffix;
    expect(displayName).toBe(expected);
    for (const size of sizes) {
      expect(manifests[`../public/mates/${path}/${size}/sprite.json`]).toMatchObject({
        id,
        family,
        displayName,
      });
    }
    const source = sourceMates[familyName];
    const original = {
      id: id.replace(family, source.family),
      family: source.family,
      displayName: source.displayName + suffix,
    };
    expect(JSON.parse(renamePackageMates(JSON.stringify(original)))).toEqual({
      id,
      family,
      displayName,
    });
  }
});

test('syncs source manifests and character folders into the bundle names', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'arcalinki-sync-mates-test-'));
  const source = join(workspace, 'source');
  const assets = join(workspace, 'assets');
  const references = join(workspace, 'references');
  const character = {
    id: 'a-pink',
    family: 'a',
    displayName: '에이 분홍',
    path: 'characters/a-pink',
    sizes: [32, 64],
  };
  const icons = {
    schemaVersion: 1,
    icons: {
      check: { renders: { 32: { file: 'for-32/check.png' }, 64: { file: 'for-64/check.png' } } },
    },
  };
  const files = {
    'catalog.json': JSON.stringify({ schemaVersion: 1, characters: [character] }),
    'characters/a-pink/32/manifest.json': JSON.stringify(character),
    'characters/a-pink/64/manifest.json': JSON.stringify(character),
    'characters/a-pink/32/atlas.png': '32px atlas',
    'characters/a-pink/64/atlas.png': '64px atlas',
    'icons/manifest.json': JSON.stringify(icons),
    'icons/overlay_manifest.json': '{}',
    'icons/for-32/check.png': '32px icon',
    'icons/for-64/check.png': '64px icon',
    'README.md': '# Source package',
    'ARCALINKI_Mate_Sprite_Spec.md': '# Sprite specification',
    'animation_contract.json': '{}',
  };
  try {
    for (const [file, content] of Object.entries(files)) {
      const path = join(source, file);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
    }
    await syncMates(source, assets, references);
    const bundled = await listMateBundleFiles(assets);
    expect(await readdir(join(assets, 'characters'))).toEqual(['linky-pink']);
    for (const size of character.sizes) {
      const directory = `characters/linky-pink/${size}`;
      expect((await readdir(join(assets, directory))).sort()).toEqual(['atlas.png', 'sprite.json']);
      expect(bundled).toContain(`${directory}/sprite.json`);
      expect(JSON.parse(await readFile(join(assets, directory, 'sprite.json'), 'utf8'))).toEqual({
        ...character,
        id: 'linky-pink',
        family: 'linky',
        displayName: '링키 분홍',
        path: 'characters/linky-pink',
      });
    }
    expect(bundled).toContain('icons/icons.json');
    expect(bundled).toContain('icons/overlay_manifest.json');
    expect(await readdir(join(assets, 'icons'))).not.toContain('manifest.json');
    expect(JSON.parse(await readFile(join(assets, 'icons/icons.json'), 'utf8'))).toEqual(icons);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
