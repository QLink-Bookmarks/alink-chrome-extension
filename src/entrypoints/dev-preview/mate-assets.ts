import { browser, type PublicPath } from 'wxt/browser';
import {
  readCatalog,
  readMateManifest,
  type MateCharacter,
  type MateSize,
} from '@/lib/mates/manifest';
import { readIconFiles, readOverlayGeometry } from '@/lib/mates/overlays';

function assetUrl(path: string) {
  return browser.runtime.getURL(`/mates/${path}` as PublicPath);
}

async function readAsset(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(assetUrl(path), { signal });
  if (!response.ok) throw new Error(`Failed to load ${path}.`);
  return response.json();
}

async function loadImage(path: string) {
  const image = new Image();
  image.src = assetUrl(path);
  await image.decode();
  return image;
}

export async function loadMateCatalog(signal: AbortSignal) {
  const [catalog, icons, overlay] = await Promise.all([
    readAsset('catalog.json', signal),
    readAsset('icons/manifest.json', signal),
    readAsset('icons/overlay_manifest.json', signal),
  ]);
  return {
    characters: readCatalog(catalog),
    icons: readIconFiles(icons),
    overlay: readOverlayGeometry(overlay),
  };
}

type Catalog = Awaited<ReturnType<typeof loadMateCatalog>>;

export async function loadMateAssets(
  character: MateCharacter,
  size: MateSize,
  icons: Catalog['icons'],
  signal: AbortSignal,
) {
  const directory = `${character.path}/${size}`;
  const manifest = readMateManifest(
    await readAsset(`${directory}/manifest.json`, signal),
    character.id,
    size,
  );
  const [atlas, renders] = await Promise.all([
    loadImage(`${directory}/${manifest.atlas}`),
    Promise.all(
      icons.map(async ({ id, files }) => [id, await loadImage(`icons/${files[size]}`)] as const),
    ),
  ]);
  if (
    atlas.naturalWidth !== manifest.atlasColumns * size ||
    atlas.naturalHeight !== manifest.atlasRows * size
  ) {
    throw new Error('Atlas dimensions differ from the mate manifest.');
  }
  return {
    manifest,
    atlas: atlas.src,
    icons: new Map(renders.map(([id, image]) => [id, image.src])),
  };
}
