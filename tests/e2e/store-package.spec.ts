import { expect, test } from './extension';

declare const chrome: typeof import('wxt/browser').browser;

for (const [locale, name, description] of [
  [
    'en-US',
    'ALink Mate',
    'An AI-organized bookmark archive that stays easy to find, even when you forget the title.',
  ],
  ['ko', '링크 메이트 – ALink', '제목 까먹어도 찾기 쉬운, AI가 정리해주는 북마크 아카이브'],
] as const) {
  test.describe(`store package (${locale})`, () => {
    test.use({ build: 'production', extensionLocale: locale, locale });

    test('shows the localized name and description and opens the four store icons without errors', async ({
      page,
      extensionId,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      const response = await page.goto(`chrome-extension://${extensionId}/popup.html`);
      expect(response?.ok()).toBe(true);
      await expect(page.locator('main')).toBeVisible();
      const extension = await page.evaluate(async () => ({
        name: chrome.runtime.getManifest().name,
        description: chrome.runtime.getManifest().description,
        title: await chrome.action.getTitle({}),
        language: chrome.i18n.getUILanguage(),
      }));
      expect(extension.language).toBe(locale);
      expect(extension.name).toBe(name);
      expect(extension.description).toBe(description);
      expect(extension.title).toBe(name);

      for (const size of [16, 32, 48, 128] as const) {
        const dimensions = await page.evaluate(async (size) => {
          const icon = new Image();
          icon.src = chrome.runtime.getURL(`/icons/${size}.png`);
          await icon.decode();
          return [icon.naturalWidth, icon.naturalHeight];
        }, size);
        expect(dimensions).toEqual([size, size]);
      }
      expect(errors).toEqual([]);
    });
  });
}
