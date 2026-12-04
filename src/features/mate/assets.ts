import { browser, type PublicPath } from 'wxt/browser';
import catalog from '../../../public/mates/catalog.json';
import icons from '../../../public/mates/icons/manifest.json';
import overlay from '../../../public/mates/icons/overlay_manifest.json';
import { readCatalog, readMateManifest, type MateSize } from '@/lib/mates/manifest';
import { readIconFiles } from '@/lib/mates/overlays';
import { readStageLayouts } from '@/lib/mates/stage-layout';

const characters = readCatalog(catalog);
const characterIds = new Set(characters.map(({ id }) => id));
const iconFiles = readIconFiles(icons);
const layouts = readStageLayouts(overlay);
const manifests = import.meta.glob('../../../public/mates/characters/*/*/manifest.json', {
  eager: true,
  import: 'default',
});

export function readMateSettings(character: unknown, size: unknown, visible: unknown) {
  return {
    character: typeof character === 'string' && characterIds.has(character) ? character : 'a-pink',
    size: size === 64 ? (64 as const) : (32 as const),
    visible: visible !== false,
  };
}

async function loadImage(path: string) {
  const image = new Image();
  image.src = browser.runtime.getURL(`/mates/${path}` as PublicPath);
  await image.decode();
  return image;
}

export async function loadMateAssets(id: string, size: MateSize) {
  const character = characters.find((entry) => entry.id === id)!;
  const directory = `${character.path}/${size}`;
  const manifest = readMateManifest(
    manifests[`../../../public/mates/${directory}/manifest.json`],
    id,
    size,
  );
  const accent = catalog.characters.find((entry) => entry.id === id)?.accent;
  const rayId = `hover-rays-${accent === 'original' ? 'blue' : accent}`;
  const rays = iconFiles.find((icon) => icon.id === rayId)!;
  const [atlas, hoverRays] = await Promise.all([
    loadImage(`${directory}/${manifest.atlas}`),
    loadImage(`icons/${rays.files[size]}`),
  ]);
  if (
    atlas.naturalWidth !== manifest.atlasColumns * size ||
    atlas.naturalHeight !== manifest.atlasRows * size
  ) {
    throw new Error('Atlas dimensions differ from the mate manifest.');
  }
  return {
    manifest,
    layout: layouts[size],
    atlas: atlas.src,
    hoverRays: hoverRays.src,
  };
}

export type MateAssets = Awaited<ReturnType<typeof loadMateAssets>>;
