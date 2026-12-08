import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { mateNames } from '../src/features/mate/mate-names';
import { readCatalog } from '../src/lib/mates/manifest';
import { readIconFiles } from '../src/lib/mates/overlays';

const referenceFiles = ['README.md', 'ALINK_Mate_Sprite_Spec.md', 'animation_contract.json'];
const renamedMates: Readonly<Record<string, string>> = {
  에이: mateNames.a,
  책: mateNames.book,
  컴퓨터: mateNames.computer,
  고슴도치: mateNames.hedgehog,
  준: mateNames.jun,
  민: mateNames.min,
};

export function renamePackageMates(text: string) {
  return text
    .replaceAll(/jang(jun|min)/g, '$1')
    .replaceAll(/장(준|민)/g, '$1')
    .replaceAll(
      /("displayName"\s*:\s*")([^"\s]+)(?="|\s)/g,
      (match, prefix: string, name: string) =>
        Object.hasOwn(renamedMates, name) ? prefix + renamedMates[name] : match,
    );
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
}

export async function listMateBundleFiles(root: string) {
  const characters = readCatalog(await readJson(join(root, 'catalog.json')));
  const icons = readIconFiles(await readJson(join(root, 'icons/manifest.json')));
  return [
    'catalog.json',
    'icons/manifest.json',
    'icons/overlay_manifest.json',
    ...characters.flatMap(({ path, sizes }) =>
      sizes.flatMap((size) => [`${path}/${size}/atlas.png`, `${path}/${size}/manifest.json`]),
    ),
    ...icons.flatMap(({ files }) => [`icons/${files[32]}`, `icons/${files[64]}`]),
  ];
}

async function syncMates(source: string) {
  const assetRoot = resolve('public/mates');
  const referenceRoot = resolve('references/mate-sprite');
  if ([assetRoot, referenceRoot].some((root) => root === source || source.startsWith(root + '/'))) {
    throw new Error('The mate package must be outside the destination directories.');
  }
  const assets = await listMateBundleFiles(source);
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
      const destination = join(root, renamePackageMates(file));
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
