import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'wxt';

const extensionNames = { en: 'ALink Mate', ko: 'ALink 메이트' };

export default defineConfig({
  srcDir: 'src',
  imports: false,
  browser: 'chrome',
  manifestVersion: 3,
  outDirTemplate: '{{browser}}-mv{{manifestVersion}}-{{mode}}',
  manifest: {
    name: '__MSG_extensionName__',
    default_locale: 'en',
    version: '0.1.0',
    permissions: ['storage'],
    web_accessible_resources: [
      {
        resources: [32, 64].flatMap((size) => [
          `mates/characters/*/${size}/atlas.png`,
          ...['blue', 'gray', 'pink'].map(
            (accent) => `mates/icons/for-${size}/hover-rays-${accent}.png`,
          ),
        ]),
        matches: ['<all_urls>'],
        use_dynamic_url: true,
      },
    ],
  },
  vite: () => ({ plugins: [react(), tailwindcss()] }),
  hooks: {
    'build:publicAssets': (_wxt, files) => {
      for (const [locale, message] of Object.entries(extensionNames)) {
        files.push({
          relativeDest: `_locales/${locale}/messages.json`,
          contents: JSON.stringify({ extensionName: { message } }),
        });
      }
    },
    'entrypoints:resolved': (wxt, entrypoints) => {
      if (wxt.config.mode === 'production') {
        const storeEntrypoints = entrypoints.filter(({ name }) => !name.startsWith('dev-'));
        entrypoints.splice(0, entrypoints.length, ...storeEntrypoints);
      }
    },
  },
});
