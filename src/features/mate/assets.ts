import { browser, type PublicPath } from 'wxt/browser';
import catalog from '../../../public/mates/catalog.json';
import icons from '../../../public/mates/icons/icons.json';
import overlay from '../../../public/mates/icons/overlay_manifest.json';
import { readCatalog, readMateManifest, type MateSize } from '@/lib/mates/manifest';
import { readIconFiles } from '@/lib/mates/overlays';
import { readStageLayouts } from '@/lib/mates/stage-layout';
import { normalizeMateId } from './mate-names';

const characters = readCatalog(catalog);
const characterIds = new Set(characters.map(({ id }) => id));
const iconFiles = readIconFiles(icons);
const layouts = readStageLayouts(overlay);
const manifests = import.meta.glob('../../../public/mates/characters/*/*/sprite.json', {
  eager: true,
  import: 'default',
});

export const circlePreviewDurationsMs = {
  saving: 1_280,
  success: 1_500,
  saved: 3_000,
  error: 600,
} as const;

export const defaultMateCharacter = 'mini';

export function readMateSettings(character: unknown, size: unknown, visible: unknown) {
  const id = typeof character === 'string' ? normalizeMateId(character) : defaultMateCharacter;
  return {
    character: id === 'circle' || characterIds.has(id) ? id : defaultMateCharacter,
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
  if (id === 'circle') {
    return {
      kind: 'circle',
      manifest: { id: 'circle', frameSize: size },
      layout: { stageSize: 24, rects: { body: [4, 4, 16, 16] } },
    } as const;
  }

  const character = characters.find((entry) => entry.id === id)!;
  const directory = `${character.path}/${size}`;
  const manifest = readMateManifest(
    manifests[`../../../public/mates/${directory}/sprite.json`],
    id,
    size,
  );
  const accent = catalog.characters.find((entry) => entry.id === id)?.accent;
  const rayId = `hover-rays-${accent === 'original' ? 'blue' : accent}`;
  const rays = iconFiles.find((icon) => icon.id === rayId)!;
  const [atlas, hoverRays, bookmarkPlus, check, folderCheck, savingChain, error] =
    await Promise.all([
      loadImage(`${directory}/${manifest.atlas}`),
      loadImage(`icons/${rays.files[size]}`),
      loadImage(`icons/for-${size}/bookmark-plus.png`),
      loadImage(`icons/for-${size}/check.png`),
      loadImage(`icons/for-${size}/folder-check.png`),
      loadImage(`icons/for-${size}/saving-chain.png`),
      loadImage(`icons/for-${size}/error.png`),
    ]);
  if (
    atlas.naturalWidth !== manifest.atlasColumns * size ||
    atlas.naturalHeight !== manifest.atlasRows * size
  ) {
    throw new Error('Atlas dimensions differ from the mate manifest.');
  }
  return {
    kind: 'sprite' as const,
    manifest,
    layout: layouts[size],
    atlas: atlas.src,
    hoverRays: hoverRays.src,
    headBadges: {
      'bookmark-plus': bookmarkPlus.src,
      check: check.src,
      'folder-check': folderCheck.src,
      'saving-chain': savingChain.src,
      error: error.src,
    },
  };
}

export type MateAssets = Awaited<ReturnType<typeof loadMateAssets>>;
