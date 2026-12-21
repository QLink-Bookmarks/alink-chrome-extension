import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { chromium, test as base } from '@playwright/test';

type Build = 'e2e' | 'development' | 'production';

export const test = base.extend<{ build: Build; extensionId: string; extensionLocale?: string }>({
  build: ['e2e', { option: true }],
  extensionLocale: [undefined, { option: true }],
  context: async ({ build, extensionLocale }, use, testInfo) => {
    const directory = resolve(`.output/chrome-mv3-${build}`);
    const executablePath =
      extensionLocale && process.platform === 'darwin'
        ? testInfo.outputPath('chromium')
        : undefined;
    if (executablePath) {
      await mkdir(dirname(executablePath), { recursive: true });
      await writeFile(
        executablePath,
        '#!/bin/sh\nexec "$ARCALINKI_TEST_CHROMIUM" -AppleLanguages "($LANGUAGE)" "$@"\n',
        { mode: 0o700 },
      );
    }
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      executablePath,
      headless: true,
      ignoreDefaultArgs: executablePath ? ['about:blank'] : undefined,
      env: extensionLocale
        ? {
            ...process.env,
            LANGUAGE: extensionLocale,
            ARCALINKI_TEST_CHROMIUM: chromium.executablePath(),
          }
        : undefined,
      args: [
        `--disable-extensions-except=${directory}`,
        `--load-extension=${directory}`,
        ...(extensionLocale ? [`--lang=${extensionLocale}`] : []),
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
