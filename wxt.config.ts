import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'wxt';

const extensionNames = { en: 'ALink Mate', ko: 'ALink 메이트' };
const savePageDescription = '현재 페이지 저장';
const saveLinkUnderCursorDescription = '커서 아래 링크 저장';
const searchLinksDescription = '링크 검색';
const devKey =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAxmSqLzIJxE309SfueewT0UmhPSBosIk3D4Yq/wLB6ldOK+JDcLgm+No7+aM+IBUQlY6dc5flm9NwEKZJpaVMe9C2GokwslhvRXL0LyLTaWtb/F6CkNFj9ugW87Bo1PL7CjqT2Ypkz2a6G4rzKTGqB5vSpfTSnlbvpxbcaYsBoqzX7APpox6Z/KRWq1V7T88C/e2vgVXz8LWXypcZsXXIzjzCFrUhfShzXsIAlRQoKxAZ099bW76lJlfdGvY6429DkdPGSqs63kqPneQAB01OsfXnO9hljD4yHL43f6SWYkHgTfz0aRL8xUAh3QYey5zBgEmwMslaU31+pH4lSQRzsQIDAQAB';

export default defineConfig({
  srcDir: 'src',
  imports: false,
  browser: 'chrome',
  manifestVersion: 3,
  outDirTemplate: '{{browser}}-mv{{manifestVersion}}-{{mode}}',
  manifest: ({ mode }) => ({
    name: '__MSG_extensionName__',
    default_locale: 'en',
    version: '0.1.0',
    permissions: ['storage', 'contextMenus'],
    commands: {
      'save-page': {
        suggested_key: { default: 'Alt+Shift+S', mac: 'Alt+Shift+S' },
        description: savePageDescription,
      },
      'save-link-under-cursor': {
        suggested_key: { default: 'Alt+Shift+L', mac: 'Alt+Shift+L' },
        description: saveLinkUnderCursorDescription,
      },
      'search-links': {
        suggested_key: { default: 'Alt+Shift+F', mac: 'Alt+Shift+F' },
        description: searchLinksDescription,
      },
    },
    host_permissions: [`${new URL(process.env.WXT_API_BASE_URL!).origin}/*`],
    ...(mode === 'production' ? {} : { key: devKey }),
    web_accessible_resources: [
      {
        resources: [32, 64].flatMap((size) => [
          `mates/characters/*/${size}/atlas.png`,
          ...['blue', 'gray', 'pink'].map(
            (accent) => `mates/icons/for-${size}/hover-rays-${accent}.png`,
          ),
          ...['bookmark-plus', 'check', 'folder-check', 'saving-chain', 'error'].map(
            (badge) => `mates/icons/for-${size}/${badge}.png`,
          ),
        ]),
        matches: ['<all_urls>'],
        use_dynamic_url: true,
      },
    ],
  }),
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
