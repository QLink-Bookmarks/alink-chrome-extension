import type { BrowserContext, Page } from '@playwright/test';
import { expect, test as extensionTest } from '../extension';
import { mockOrigin, startMockApi } from './mock-api';

export const webOrigin = 'https://dev.archivelink.app';
export const mate = (page: Page) => page.locator('[data-mate-body]');
export const stage = (page: Page) => page.locator('[data-mate-stage]');
export const dialog = (page: Page) => page.getByRole('dialog');
export const login = (page: Page) => page.getByRole('button', { name: 'ALink 로그인' });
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
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>ALink</title>' }),
  );
}

export { expect, mockOrigin };
