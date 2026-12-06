import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const backgroundImports = {
  regex: '(^|/)(background|lib/api)([./]|$)',
  message: 'Use the feature message client outside the background worker.',
};

export default tseslint.config(
  {
    ignores: [
      '.wxt/',
      '.output/',
      '.channel/',
      'output/',
      'coverage/',
      'test-results/',
      'playwright-report/',
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  { files: ['**/*.tsx'], ...reactHooks.configs.flat.recommended },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/entrypoints/background.ts', 'src/**/background/**', 'src/lib/api/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [backgroundImports] }],
    },
  },
  {
    files: ['src/lib/**/*.{ts,tsx}'],
    ignores: ['src/**/background/**', 'src/lib/api/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [backgroundImports, { ...backgroundImports, regex: '^(\\.\\.?/)+api(/|$)' }],
        },
      ],
    },
  },
);
