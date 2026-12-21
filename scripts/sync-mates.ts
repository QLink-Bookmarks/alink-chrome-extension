import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { mateNames, normalizeMateId } from '../src/features/mate/mate-names';
import { readCatalog } from '../src/lib/mates/manifest';
import { readIconFiles } from '../src/lib/mates/overlays';

const referenceFiles = ['README.md', 'ARCALINKI_Mate_Sprite_Spec.md', 'animation_contract.json'];
const sourceManifestNames = { sprite: 'manifest.json', icons: 'manifest.json' };
const bundleManifestNames = { sprite: 'sprite.json', icons: 'icons.json' };
const renamedMates: Readonly<Record<string, string>> = {
  에이: mateNames.linky,
  책: mateNames.booky,
  컴퓨터: mateNames.bitty,
  고슴도치: mateNames.hoggy,
  준: mateNames.juni,
  민: mateNames.mini,
};

export function renamePackageMates(text: string) {
  return text
    .replaceAll(/jang(jun|min)/g, '$1')
    .replaceAll(/장(준|민)/g, '$1')
    .replaceAll(
      /("(?:id|family)"\s*:\s*"|characters\/)([a-z0-9-]+)/g,
      (_match, prefix: string, id: string) => prefix + normalizeMateId(id),
    )
    .replaceAll(
      /^(\|\s*)([a-z0-9-]+)(?=\s*\|.*\|\s*characters\/)/gm,
      (_match, prefix: string, id: string) => prefix + normalizeMateId(id),
    )
    .replaceAll(
      /("displayName"\s*:\s*")([^"\s]+)(?="|\s)/g,
      (match, prefix: string, name: string) =>
        Object.hasOwn(renamedMates, name) ? prefix + renamedMates[name] : match,
    );
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
}

export async function listMateBundleFiles(root: string, names = bundleManifestNames) {
  const iconManifest = `icons/${names.icons}`;
  const characters = readCatalog(await readJson(join(root, 'catalog.json')));
  const icons = readIconFiles(await readJson(join(root, iconManifest)));
  return [
    'catalog.json',
    iconManifest,
    'icons/overlay_manifest.json',
    ...characters.flatMap(({ path, sizes }) =>
      sizes.flatMap((size) => [`${path}/${size}/atlas.png`, `${path}/${size}/${names.sprite}`]),
    ),
    ...icons.flatMap(({ files }) => [`icons/${files[32]}`, `icons/${files[64]}`]),
  ];
}

export async function syncMates(
  source: string,
  assetRoot = resolve('public/mates'),
  referenceRoot = resolve('references/mate-sprite'),
) {
  if ([assetRoot, referenceRoot].some((root) => root === source || source.startsWith(root + '/'))) {
    throw new Error('The mate package must be outside the destination directories.');
  }
  const assets = await listMateBundleFiles(source, sourceManifestNames);
  for (const file of [...assets, ...referenceFiles]) {
    if (!(await stat(join(source, file))).isFile())
      throw new Error(`Expected a package file: ${file}.`);
  }
  await Promise.all([
    rm(assetRoot, { recursive: true, force: true }),
    rm(referenceRoot, { recursive: true, force: true }),
  ]);
  for (const [root, files] of [
    [assetRoot, assets],
    [referenceRoot, referenceFiles],
  ] as const) {
    for (const file of files) {
      const bundleFile =
        file === `icons/${sourceManifestNames.icons}`
          ? `icons/${bundleManifestNames.icons}`
          : file.replace(/\/manifest\.json$/, `/${bundleManifestNames.sprite}`);
      const destination = join(root, renamePackageMates(bundleFile));
      await mkdir(dirname(destination), { recursive: true });
      if (file.endsWith('.png')) {
        await copyFile(join(source, file), destination);
      } else {
        const options = await resolveConfig(destination);
        const sourceText = await readFile(join(source, file), 'utf8');
        await writeFile(
          destination,
          await format(renamePackageMates(sourceText), { ...options, filepath: destination }),
        );
      }
    }
  }
}

if (import.meta.main) {
  const [flag, source, ...rest] = process.argv.slice(2);
  try {
    if (flag !== '--package' || !source || rest.length) {
      throw new Error('Usage: bun run sync-mates --package <path>');
    }
    await syncMates(resolve(source));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
