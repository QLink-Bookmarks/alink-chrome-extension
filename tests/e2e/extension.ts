import { resolve } from 'node:path';
import { chromium, test as base } from '@playwright/test';

type Build = 'e2e' | 'development' | 'production';

export const test = base.extend<{ build: Build; extensionId: string }>({
  build: ['e2e', { option: true }],
  context: async ({ build, locale }, use) => {
    const directory = resolve(`.output/chrome-mv3-${build}`);
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: [
        `--disable-extensions-except=${directory}`,
        `--load-extension=${directory}`,
        ...(locale ? [`--lang=${locale}`] : []),
      ],
    });
    try {
      await use(context);
    } finally {
      await context.close();
    }
  },
  extensionId: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(new URL(worker.url()).hostname);
  },
});

export { expect } from '@playwright/test';
