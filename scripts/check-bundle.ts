import { readdir, readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'postcss';
import ts from 'typescript';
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

interface StoreManifest {
  manifest_version?: number;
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

export async function checkBundle(root: string, fallbackCss: string, mateFiles?: string[]) {
  const manifest: StoreManifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  const errors: string[] = [];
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
    if (key === 'content_security_policy' || key.startsWith('optional_')) {
      errors.push(`Unexpected manifest key ${key}.`);
    }
  }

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

  const cssFiles = [];
  const expectedMateFiles = new Set(mateFiles?.map((path) => `mates/${path}`));
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    const parts = join(entry.parentPath, entry.name)
      .slice(root.length + 1)
      .split(sep);
    const directories = entry.isDirectory() ? parts : parts.slice(0, -1);
    if (
      directories.some((name) => forbiddenDirectories.has(name)) ||
      entry.name.startsWith('preview') ||
      /^dev-.*\.html$/.test(entry.name)
    ) {
      errors.push(`Unexpected bundle path ${parts.join('/')}.`);
    }
    if (entry.isFile() && entry.name.endsWith('.css')) cssFiles.push(parts.join('/'));
    if (mateFiles && parts[0] === 'mates' && !entry.isDirectory()) {
      const path = parts.join('/');
      if (!entry.isFile() || !expectedMateFiles.delete(path))
        errors.push(`Unexpected mate file ${path}.`);
    }
  }
  for (const path of expectedMateFiles) errors.push(`Missing mate file ${path}.`);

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

  for (const path of cssFiles) checkCss(path, await readFile(join(root, path), 'utf8'));
  for (const path of content?.js ?? []) {
    const styles = cssInScript(await readFile(join(root, path), 'utf8'));
    for (const css of styles) checkCss(path, css);
  }
  if (errors.length) throw new Error([...new Set(errors)].join('\n'));
}

if (import.meta.main) {
  try {
    await checkBundle(
      resolve('.output/chrome-mv3-production'),
      await readFile('src/styles/shadow-properties.generated.css', 'utf8'),
      await listMateBundleFiles('public/mates'),
    );
    console.log('Store manifest and bundle checks passed.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
