import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { __unstable__loadDesignSystem, compile } from '@tailwindcss/node';
import { parse } from 'postcss';

const input = '@import "tailwindcss" source(none);';
const base = process.cwd();
const design = await __unstable__loadDesignSystem(input, { base });
const compiler = await compile(input, { base, onDependency() {} });
const css = compiler.build(design.getClassList().map(([name]) => name));
const properties = new Map<string, string>();
parse(css).walkAtRules('property', (rule) => {
  const initial = rule.nodes?.find((node) => node.type === 'decl' && node.prop === 'initial-value');
  properties.set(rule.params, initial?.type === 'decl' ? initial.value : 'initial');
});

const declarations = [...properties].sort(([left], [right]) =>
  left < right ? -1 : Number(left !== right),
);
await writeFile(
  resolve('src/styles/shadow-properties.generated.css'),
  [
    '/* 생성 파일. 손으로 고치지 않는다. bun run shadow:generate */',
    '@layer base {',
    '  :host,',
    '  *,',
    '  ::before,',
    '  ::after,',
    '  ::backdrop {',
    ...declarations.map(([property, value]) => `    ${property}: ${value};`),
    '  }',
    '}',
    '',
  ].join('\n'),
);
