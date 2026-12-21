import type { BrowserContext, Locator, Page } from '@playwright/test';
import { expect, test as extensionTest } from '../extension';
import { mockOrigin, startMockApi } from './mock-api';

export const webOrigin = 'https://dev.archivelink.app';
export const mate = (page: Page) => page.locator('[data-mate-body]');
export const stage = (page: Page) => page.locator('[data-mate-stage]');
export const dialog = (page: Page) => page.getByRole('dialog');
export const login = (page: Page) => page.getByRole('button', { name: 'ArcaLinki 로그인' });
export const title = '메이트가 기다리고 있어요';
export const failedTitle = '로그인 상태를 확인하지 못했어요';
export const checking = '로그인 상태를 확인하고 있어요';
export const popupUrl = (id: string) => `chrome-extension://${id}/popup.html`;

export const test = extensionTest.extend<{
  initialRefresh: { delay?: number; behavior?: string };
  mockApi: Awaited<ReturnType<typeof startMockApi>>;
}>({
  initialRefresh: [{}, { option: true }],
  mockApi: [
    async ({ initialRefresh }, use) => {
      const api = await startMockApi();
      api.behavior.refreshDelay = initialRefresh.delay ?? 0;
      api.behavior.refresh = initialRefresh.behavior ?? 'ok';
      try {
        await use(api);
      } finally {
        await api.close();
      }
    },
    { auto: true },
  ],
});

export async function openPage(page: Page) {
  await page.goto(`${mockOrigin}/fixture/page/bubble`);
  await expect(mate(page)).toHaveAttribute('aria-haspopup', 'dialog');
}

export async function worker(context: BrowserContext) {
  return context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker');
}

export async function mockWeb(context: BrowserContext) {
  await context.route(`${webOrigin}/**`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>ArcaLinki</title>' }),
  );
}

export function themeColor(control: Locator, token: string, opacity?: number) {
  return control.evaluate(
    (element, { token, opacity }) => {
      const swatch = document.createElement('span');
      const color = `hsl(var(${token}))`;
      swatch.style.color =
        opacity === undefined ? color : `color-mix(in oklab, ${color} ${opacity}%, transparent)`;
      element.after(swatch);
      const value = getComputedStyle(swatch).color;
      swatch.remove();
      return value;
    },
    { token, opacity },
  );
}

export async function expectSaveInputFocus(control: Locator) {
  await expect(control).toBeFocused();
  await expect(control).toHaveCSS('border-top-color', await themeColor(control, '--ring'));
  const halo = await themeColor(control, '--primary', 15);
  await expect
    .poll(() => control.evaluate((element) => getComputedStyle(element).boxShadow))
    .toContain(`${halo} 0px 0px 0px 3px`);
}

export { expect, mockOrigin };
