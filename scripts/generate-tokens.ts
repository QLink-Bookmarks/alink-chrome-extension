import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { runInNewContext } from 'node:vm';
import { parse } from 'postcss';
import ts from 'typescript';

const generated = '생성 파일. 손으로 고치지 않는다. bun run tokens:generate';
const tokensPath = 'src/styles/tokens.generated.css';
const themePath = 'src/styles/theme.generated.css';
const accentsPath = 'src/lib/theme/accents.generated.ts';

function channelArray(source: string, name: string): string[] {
  const file = ts.createSourceFile('channel.ts', source, ts.ScriptTarget.Latest, true);
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (declaration.name.getText(file) !== name || !declaration.initializer) continue;
      const initializer = declaration.initializer;
      const array = ts.isNewExpression(initializer) ? initializer.arguments?.[0] : initializer;
      if (array && ts.isArrayLiteralExpression(array)) {
        const strings = array.elements.filter(ts.isStringLiteral);
        if (strings.length === array.elements.length) return strings.map(({ text }) => text);
      }
    }
  }
  throw new Error(`Missing string array ${name}`);
}

function toPixels(value: string) {
  return value.replace(/(-?\d*\.?\d+)rem\b/g, (_, number) => `${parseFloat(number) * 16}px`);
}

function generateTokenCss(css: string, accents: string[], keys: string[]) {
  const rules = new Map<string, Map<string, string>>();
  parse(css).walkRules((rule) => {
    const variables = rules.get(rule.selector) ?? new Map<string, string>();
    rule.each((node) => {
      if (node.type === 'decl' && node.prop.startsWith('--')) {
        variables.set(node.prop, toPixels(node.value));
      }
    });
    if (variables.size) rules.set(rule.selector, variables);
  });

  const sourceSelector = (accent: string, dark: boolean) =>
    `${dark ? '.dark' : ''}:root${accent === 'gray' ? '' : `[data-accent="${accent}"]`}`;

  const blocks = accents.flatMap((accent, index) =>
    [false, true].map((dark) => {
      const accentSelector = accent === 'gray' ? '' : `[data-accent="${accent}"]`;
      const source = sourceSelector(accent, dark);
      const variables = rules.get(source);
      if (!variables) throw new Error(`Missing token block ${source}`);

      for (const key of keys) {
        const property = `--${key
          .replace(/([a-z])([A-Z])/g, '$1-$2')
          .replace(/([a-zA-Z])([0-9])/g, '$1-$2')
          .toLowerCase()}`;
        if (!variables.has(property) && !rules.get(':root')?.has(property)) {
          throw new Error(`Missing token ${property} in ${source}`);
        }
      }

      const themeSelector = dark ? '[data-theme="dark"]' : '';
      const selector = `[data-arcalinki-root]${themeSelector}${accentSelector}`;
      const declarations = [...variables].map(([key, value]) => `  ${key}: ${value};`);
      const nextAccent = accents[(index + 1) % accents.length]!;
      const nextSource = sourceSelector(nextAccent, dark);
      const nextVariables = rules.get(nextSource);
      if (!nextVariables) throw new Error(`Missing token block ${nextSource}`);
      const nextPrimary = nextVariables.get('--primary');
      if (!nextPrimary) throw new Error(`Missing token --primary in ${nextSource}`);
      declarations.push(`  --brand-gradient-end: ${nextPrimary};`);
      return `${selector} {\n${declarations.join('\n')}\n}`;
    }),
  );

  return `/* ${generated} */\n${blocks.join('\n\n')}\n`;
}

type ThemeGroup = { [key: string]: string | string[] | ThemeGroup };

function themeEntries(group: ThemeGroup, prefix = ''): [string, string][] {
  return Object.entries(group).flatMap(([name, value]): [string, string][] => {
    const key = [prefix, name === 'DEFAULT' ? '' : name].filter(Boolean).join('-');
    if (typeof value === 'string') return [[key, toPixels(value)]];
    if (Array.isArray(value)) return [[key, value.join(', ')]];
    return themeEntries(value, key);
  });
}

function generateThemeCss(config: string) {
  const module = { exports: {} };
  runInNewContext(config, {
    module,
    require(id: string) {
      if (id === 'nativewind/theme') return { hairlineWidth: () => '1px' };
      if (id === 'nativewind/preset' || id === 'tailwindcss-animate') return {};
      throw new Error(`Unsupported Tailwind config module ${id}`);
    },
  });
  // screens: no responsive layouts. keyframes/animation: accordion and skeleton only.
  // borderWidth.hairline: NativeWind only. zIndex: stacking belongs to the Shadow root.
  // content/presets/plugins: WXT entrypoints and the Tailwind 4 compiler handle these.
  const namespaces = {
    colors: 'color',
    textColor: 'text-color',
    fontSize: 'text',
    borderRadius: 'radius',
    fontFamily: 'font',
    boxShadow: 'shadow',
    spacing: 'spacing',
    minWidth: 'min-width',
    transitionDuration: 'transition-duration',
  };
  type ChannelGroup = keyof typeof namespaces;
  const { theme } = module.exports as { theme: { extend: Record<ChannelGroup, ThemeGroup> } };
  const groups = Object.keys(namespaces) as ChannelGroup[];
  const declarations = groups.flatMap((group) =>
    themeEntries(theme.extend[group]).map(
      ([name, value]) => `  --${namespaces[group]}-${name.replaceAll('.', '_')}: ${value};`,
    ),
  );
  return [
    `/* ${generated} */`,
    '@theme inline {',
    '  --text-*: initial;',
    '  --radius-*: initial;',
    '  --container-*: initial;',
    '  --breakpoint-*: initial;',
    '  --spacing: 4px;',
    ...declarations,
    '}',
    '',
    '@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));',
    '',
  ].join('\n');
}

export async function generateTokens(channel: string) {
  const readChannelFile = (file: string) => readFile(join(channel, file), 'utf8');
  const [css, config, accentsSource, varsSource] = await Promise.all([
    readChannelFile('global.css'),
    readChannelFile('tailwind.config.js'),
    readChannelFile('lib/accent.ts'),
    readChannelFile('lib/theme-vars.ts'),
  ]);
  const accents = channelArray(accentsSource, 'ACCENT_OPTIONS');
  const keys = channelArray(varsSource, 'NATIVE_VAR_KEYS');
  return new Map([
    [tokensPath, generateTokenCss(css, accents, keys)],
    [themePath, generateThemeCss(config)],
    [
      accentsPath,
      `// ${generated}\nexport const ACCENT_OPTIONS = [${accents
        .map((accent) => JSON.stringify(accent))
        .join(', ')}] as const;\nexport type AccentName = (typeof ACCENT_OPTIONS)[number];\n`,
    ],
  ]);
}

function cssDeclarations(css: string) {
  const declarations = new Map<string, string>();
  parse(css).walkDecls((declaration) => {
    const parent = declaration.parent;
    const block =
      parent?.type === 'rule' ? parent.selector : parent?.type === 'atrule' ? parent.params : '';
    declarations.set(`${block} ${declaration.prop}`.trim(), declaration.value);
  });
  return declarations;
}

function describeDifferences(path: string, committed: string, generated: string) {
  if (path.endsWith('.css')) {
    const before = cssDeclarations(committed);
    const after = cssDeclarations(generated);
    const variables = new Set([...before.keys(), ...after.keys()]);
    const changes = [...variables].filter((key) => before.get(key) !== after.get(key));
    if (changes.length) {
      return changes.map(
        (key) => `${key}: ${before.get(key) ?? '(missing)'} -> ${after.get(key) ?? '(missing)'}`,
      );
    }
  }
  const before = committed.split('\n');
  const after = generated.split('\n');
  const line = before.findIndex((value, index) => value !== after[index]);
  const index = line === -1 ? before.length : line;
  return [`line ${index + 1}: ${before[index] ?? '(missing)'} -> ${after[index] ?? '(missing)'}`];
}

export async function writeTokens(root: string, files: Map<string, string>) {
  await Promise.all(
    [...files].map(async ([path, contents]) => {
      const destination = join(root, path);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, contents);
    }),
  );
}

export async function checkTokens(root: string, files: Map<string, string>) {
  const temporary = await mkdtemp(join(tmpdir(), 'arcalinki-tokens-'));
  try {
    await writeTokens(temporary, files);
    const differences: string[] = [];
    for (const path of files.keys()) {
      const generated = await readFile(join(temporary, path));
      const committed = await readFile(join(root, path)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return Buffer.alloc(0);
      });
      if (!committed.equals(generated)) {
        differences.push(
          `${path}\n${describeDifferences(path, committed.toString(), generated.toString()).join('\n')}`,
        );
      }
    }
    if (differences.length) {
      throw new Error(
        `${differences.join('\n')}\nRun bun run tokens:generate and commit the results.`,
      );
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({
      options: {
        channel: { type: 'string', default: '../alink-channel' },
        check: { type: 'boolean' },
      },
    });
    const channel = resolve(values.channel);
    const files = await generateTokens(channel);
    if (values.check) {
      await checkTokens(process.cwd(), files);
      console.log(`Design tokens match ${channel}`);
    } else {
      await writeTokens(process.cwd(), files);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
