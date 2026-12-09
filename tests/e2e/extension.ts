import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { chromium, test as base } from '@playwright/test';

type Build = 'e2e' | 'development' | 'production';

export const test = base.extend<{ build: Build; extensionId: string }>({
  build: ['e2e', { option: true }],
  context: async ({ build, locale }, use, testInfo) => {
    const directory = resolve(`.output/chrome-mv3-${build}`);
    const executablePath =
      locale && process.platform === 'darwin' ? testInfo.outputPath('chromium') : undefined;
    if (executablePath) {
      await mkdir(dirname(executablePath), { recursive: true });
      await writeFile(
        executablePath,
        '#!/bin/sh\nexec "$ALINK_TEST_CHROMIUM" -AppleLanguages "($LANGUAGE)" "$@"\n',
        { mode: 0o700 },
      );
    }
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      executablePath,
      headless: true,
      ignoreDefaultArgs: executablePath ? ['about:blank'] : undefined,
      env: locale
        ? { ...process.env, LANGUAGE: locale, ALINK_TEST_CHROMIUM: chromium.executablePath() }
        : undefined,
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
