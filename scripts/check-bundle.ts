import { readdir, readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { crc32, inflateRawSync } from 'node:zlib';
import { parse } from 'postcss';
import ts from 'typescript';
import { name, version } from '../package.json';
import { devKey } from '../wxt.config';
import { iconSizes, pngDimensions } from './generate-icons';
import { listMateBundleFiles } from './sync-mates';

const allowedPermissions = ['storage', 'contextMenus'];
const allowedCommands = {
  'save-page': {
    suggested_key: { default: 'Alt+Shift+S', mac: 'Alt+Shift+S' },
    description: '현재 페이지 저장',
  },
  'save-link-under-cursor': {
    suggested_key: { default: 'Alt+Shift+L', mac: 'Alt+Shift+L' },
    description: '커서 아래 링크 저장',
  },
  'search-links': {
    suggested_key: { default: 'Alt+Shift+F', mac: 'Alt+Shift+F' },
    description: '링크 검색',
  },
};
const allowedHostPermissions = ['https://api.archivelink.app/*'];
const allowedMatches = ['<all_urls>'];
const allowedWebResources = [
  'mates/characters/*/32/atlas.png',
  'mates/icons/for-32/hover-rays-blue.png',
  'mates/icons/for-32/hover-rays-gray.png',
  'mates/icons/for-32/hover-rays-pink.png',
  'mates/icons/for-32/bookmark-plus.png',
  'mates/icons/for-32/check.png',
  'mates/icons/for-32/folder-check.png',
  'mates/icons/for-32/saving-chain.png',
  'mates/icons/for-32/error.png',
  'mates/characters/*/64/atlas.png',
  'mates/icons/for-64/hover-rays-blue.png',
  'mates/icons/for-64/hover-rays-gray.png',
  'mates/icons/for-64/hover-rays-pink.png',
  'mates/icons/for-64/bookmark-plus.png',
  'mates/icons/for-64/check.png',
  'mates/icons/for-64/folder-check.png',
  'mates/icons/for-64/saving-chain.png',
  'mates/icons/for-64/error.png',
];
const forbiddenDirectories = new Set(['strips', 'frames', 'composed', 'production']);
const locales = ['en', 'ko'];
const iconPaths = Object.fromEntries(iconSizes.map((size) => [size, `icons/${size}.png`]));
const developmentEntrypoint = /dev-(?:auth|preview|isolation)/;
const developmentAddress =
  /dev\.(?:api\.)?archivelink\.app|:\/\/(?:localhost|127\.0\.0\.1)(?![\w.-])/i;

interface StoreManifest {
  manifest_version?: number;
  version?: string;
  name?: string;
  description?: string;
  default_locale?: string;
  icons?: unknown;
  action?: { default_icon?: unknown };
  permissions?: string[];
  commands?: unknown;
  host_permissions?: string[];
  web_accessible_resources?: {
    resources?: string[];
    matches?: string[];
    use_dynamic_url?: boolean;
  }[];
  content_scripts?: {
    matches?: string[];
    all_frames?: boolean;
    run_at?: string;
    js?: string[];
    css?: string[];
  }[];
}

async function checkStoreMetadata(root: string, manifest: StoreManifest, errors: string[]) {
  if (manifest.version !== version)
    errors.push(`Manifest version must match package.json (${version}).`);
  if (manifest.default_locale !== 'en') errors.push('default_locale must be en.');
  if (manifest.name !== '__MSG_extensionName__')
    errors.push('Manifest name must be __MSG_extensionName__.');
  if (manifest.description !== '__MSG_extensionDescription__') {
    errors.push('Manifest description must be __MSG_extensionDescription__.');
  }
  for (const [field, value] of [
    ['icons', manifest.icons],
    ['action.default_icon', manifest.action?.default_icon],
  ]) {
    if (!isDeepStrictEqual(value, iconPaths)) {
      errors.push(`${field} must list exactly the 16, 32, 48 and 128px store icons.`);
    }
  }
  for (const size of iconSizes) {
    const path = `icons/${size}.png`;
    const dimensions = await readFile(join(root, path))
      .then(pngDimensions)
      .catch(() => undefined);
    if (dimensions?.width !== size || dimensions.height !== size) {
      errors.push(`${path} must be a ${size}×${size}px PNG.`);
    }
  }

  const localeEntries = await readdir(join(root, '_locales'), { withFileTypes: true }).catch(
    () => [],
  );
  if (
    !isDeepStrictEqual(
      localeEntries
        .filter((entry) => entry.isDirectory())
        .map(({ name }) => name)
        .sort(),
      locales,
    )
  ) {
    errors.push('_locales must contain exactly the en and ko folders.');
  }
  for (const locale of locales) {
    const path = `_locales/${locale}/messages.json`;
    try {
      const messages = JSON.parse(await readFile(join(root, path), 'utf8'));
      for (const [key, limit] of [
        ['extensionName', 75],
        ['extensionDescription', 132],
      ] as const) {
        const message: unknown = messages?.[key]?.message;
        if (typeof message !== 'string' || !message.trim() || [...message].length > limit) {
          errors.push(`${path}: ${key} must have a message of 1 to ${limit} characters.`);
        }
      }
    } catch {
      errors.push(`${path} must be a readable locale JSON file.`);
    }
  }
}

function readZipDirectory(zip: Buffer) {
  const end = zip.lastIndexOf(Buffer.from('504b0506', 'hex'));
  if (end < 0 || end + 22 > zip.length || end + 22 + zip.readUInt16LE(end + 20) !== zip.length) {
    throw new Error('Missing ZIP end of central directory.');
  }
  const count = zip.readUInt16LE(end + 10);
  const start = zip.readUInt32LE(end + 16);
  if (
    zip.readUInt32LE(end + 4) !== 0 ||
    zip.readUInt16LE(end + 8) !== count ||
    start + zip.readUInt32LE(end + 12) !== end
  ) {
    throw new Error('Invalid ZIP central directory bounds.');
  }

  const entries = [];
  let offset = start;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || zip.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('Invalid ZIP central directory entry.');
    }
    const nameEnd = offset + 46 + zip.readUInt16LE(offset + 28);
    const next = nameEnd + zip.readUInt16LE(offset + 30) + zip.readUInt16LE(offset + 32);
    if (next > end) throw new Error('Truncated ZIP central directory entry.');
    entries.push({
      name: zip.toString('utf8', offset + 46, nameEnd),
      method: zip.readUInt16LE(offset + 10),
      crc: zip.readUInt32LE(offset + 16),
      compressedSize: zip.readUInt32LE(offset + 20),
      size: zip.readUInt32LE(offset + 24),
      header: zip.readUInt32LE(offset + 42),
    });
    offset = next;
  }
  if (offset !== end) throw new Error('ZIP central directory entry count does not match.');
  return { entries, start };
}

async function checkZip(path: string, root: string, files: Set<string>, errors: string[]) {
  const zip = await readFile(path);
  const { entries, start } = readZipDirectory(zip);
  const names = new Set(entries.map(({ name }) => name));
  if (!names.has('manifest.json')) errors.push('ZIP must contain manifest.json at its root.');
  for (const file of files) {
    if (!names.has(file)) errors.push(`Missing ZIP entry ${file}.`);
  }
  for (const entry of entries) {
    const { name, method, crc, compressedSize, size, header } = entry;
    if (!names.delete(name)) errors.push(`Duplicate ZIP entry ${name}.`);
    if (name.endsWith('/manifest.json')) errors.push(`Unexpected nested manifest in ZIP: ${name}.`);
    if (!files.has(name)) {
      errors.push(`Unexpected ZIP entry ${name}.`);
      continue;
    }

    const expected = await readFile(join(root, name));
    if (crc !== crc32(expected) || size !== expected.length) {
      errors.push(`ZIP entry ${name} has a different CRC32 or size from the bundle.`);
      continue;
    }
    if (header + 30 > start || zip.readUInt32LE(header) !== 0x04034b50) {
      errors.push(`ZIP entry ${name} has an invalid local header.`);
      continue;
    }
    const nameEnd = header + 30 + zip.readUInt16LE(header + 26);
    const dataStart = nameEnd + zip.readUInt16LE(header + 28);
    const dataEnd = dataStart + compressedSize;
    if (
      dataEnd > start ||
      zip.toString('utf8', header + 30, nameEnd) !== name ||
      zip.readUInt16LE(header + 8) !== method
    ) {
      errors.push(`ZIP entry ${name} does not match its local header.`);
      continue;
    }
    try {
      const compressed = zip.subarray(dataStart, dataEnd);
      const contents =
        method === 8
          ? inflateRawSync(compressed, { maxOutputLength: Math.max(size, 1) })
          : compressed;
      if ((method !== 0 && method !== 8) || !contents.equals(expected)) {
        errors.push(`ZIP entry ${name} has different contents from the bundle.`);
      }
    } catch {
      errors.push(`ZIP entry ${name} could not be decompressed.`);
    }
  }
}

function cssInScript(source: string) {
  const styles: string[] = [];
  const script = ts.createSourceFile(
    'content.js',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  function visit(node: ts.Node) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (/^(\s|\/\*[\s\S]*?\*\/)*(?:@|[.:#*[]|\w)[^{}]*\{[^]*\}/.test(node.text)) {
        styles.push(node.text);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(script);
  return styles;
}

export async function checkBundle(
  root: string,
  fallbackCss: string,
  mateFiles?: string[],
  zipPath?: string,
) {
  const errors: string[] = [];
  let manifest: StoreManifest = {};
  try {
    manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8')) ?? {};
  } catch {
    errors.push('The bundle must contain a readable manifest.json.');
  }
  if (manifest.manifest_version !== 3) errors.push('The manifest must use version 3.');
  if (JSON.stringify(manifest.permissions) !== JSON.stringify(allowedPermissions)) {
    errors.push(`permissions must be exactly ${JSON.stringify(allowedPermissions)}.`);
  }
  if (!isDeepStrictEqual(manifest.commands, allowedCommands)) {
    errors.push(`commands must be exactly ${JSON.stringify(allowedCommands)}.`);
  }
  if (JSON.stringify(manifest.host_permissions) !== JSON.stringify(allowedHostPermissions)) {
    errors.push(`host_permissions must be exactly ${JSON.stringify(allowedHostPermissions)}.`);
  }
  for (const key of Object.keys(manifest)) {
    if (key === 'key' || key === 'content_security_policy' || key.startsWith('optional_')) {
      errors.push(`Unexpected manifest key ${key}.`);
    }
  }
  await checkStoreMetadata(root, manifest, errors);

  const [webResources] = manifest.web_accessible_resources ?? [];
  if (
    manifest.web_accessible_resources?.length !== 1 ||
    !webResources ||
    Object.keys(webResources).length !== 3 ||
    JSON.stringify(webResources.resources) !== JSON.stringify(allowedWebResources) ||
    JSON.stringify(webResources.matches) !== JSON.stringify(allowedMatches) ||
    webResources.use_dynamic_url !== true
  ) {
    errors.push(
      'Expected only mate atlas, hover rays and head badge resources, using dynamic URLs.',
    );
  }

  const [content] = manifest.content_scripts ?? [];
  if (
    manifest.content_scripts?.length !== 1 ||
    !content ||
    JSON.stringify(content.matches) !== JSON.stringify(allowedMatches) ||
    (content.all_frames !== undefined && content.all_frames !== false) ||
    content.run_at !== 'document_idle' ||
    content.css?.length ||
    !content.js?.length
  ) {
    errors.push(
      'Expected one top-frame content script at document_idle, matching <all_urls>, without document CSS.',
    );
  }

  const files = new Set<string>();
  const scripts = new Set(content?.js ?? []);
  const stylesheets = new Map<string, string>();
  const scriptStyles = new Map<string, string[]>();
  const expectedMateFiles = new Set(mateFiles?.map((path) => `mates/${path}`));
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    const parts = join(entry.parentPath, entry.name)
      .slice(root.length + 1)
      .split(sep);
    const directories = entry.isDirectory() ? parts : parts.slice(0, -1);
    const path = parts.join('/');
    if (
      directories.some((name) => forbiddenDirectories.has(name)) ||
      parts.some((name) => name.startsWith('.')) ||
      entry.name.startsWith('preview') ||
      /^dev-.*\.html$/.test(entry.name) ||
      developmentEntrypoint.test(path) ||
      entry.name.endsWith('.map')
    ) {
      errors.push(`Unexpected bundle path ${path}.`);
    }
    if (mateFiles && parts[0] === 'mates' && !entry.isDirectory()) {
      if (!entry.isFile() || !expectedMateFiles.delete(path))
        errors.push(`Unexpected mate file ${path}.`);
    }
    if (!entry.isFile()) continue;
    if (parts.length > 1 && entry.name === 'manifest.json') {
      errors.push(`Unexpected nested manifest in bundle: ${path}.`);
    }
    files.add(path);
    if (!/\.(?:js|html|css|json)$/i.test(path)) continue;
    const source = await readFile(join(root, path), 'utf8');
    if (/\bsourceMappingURL\s*=/.test(source)) errors.push(`${path}: source map reference.`);
    if (developmentAddress.test(source)) errors.push(`${path}: development server address.`);
    if (source.includes(devKey)) errors.push(`${path}: development public key.`);
    if (developmentEntrypoint.test(source)) errors.push(`${path}: development entry point.`);
    if (path.endsWith('.css')) stylesheets.set(path, source);
    if (scripts.delete(path)) scriptStyles.set(path, cssInScript(source));
  }
  for (const path of expectedMateFiles) errors.push(`Missing mate file ${path}.`);
  for (const path of scripts) errors.push(`Missing content script ${path}.`);

  const properties = new Set<string>();
  parse(fallbackCss).walkDecls(/^--/, ({ prop }) => {
    properties.add(prop);
  });
  function checkCss(path: string, css: string) {
    if (/\d(?:\.\d+)?rem\b/i.test(css)) errors.push(`${path}: CSS contains a rem unit.`);
    for (const match of css.matchAll(/@property\s+(--[\w-]+)/g)) {
      const property = match[1];
      if (property && !properties.has(property))
        errors.push(`${path}: missing Shadow fallback for @property ${property}.`);
    }
  }

  for (const [path, css] of stylesheets) checkCss(path, css);
  for (const [path, sources] of scriptStyles) {
    for (const css of sources) checkCss(path, css);
  }
  if (zipPath) {
    try {
      await checkZip(zipPath, root, files, errors);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (errors.length) throw new Error([...new Set(errors)].join('\n'));
}

if (import.meta.main) {
  try {
    const zipPath = process.argv.includes('--zip')
      ? resolve(`.output/${name}-${version}-chrome.zip`)
      : undefined;
    await checkBundle(
      resolve('.output/chrome-mv3-production'),
      await readFile('src/styles/shadow-properties.generated.css', 'utf8'),
      await listMateBundleFiles('public/mates'),
      zipPath,
    );
    console.log('Store manifest and bundle checks passed.');
    if (zipPath) console.log('Store ZIP matches the production bundle.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
