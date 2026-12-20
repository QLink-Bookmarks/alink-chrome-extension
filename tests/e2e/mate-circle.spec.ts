import type { Page } from '@playwright/test';
import {
  dialog,
  expect,
  mate,
  mockOrigin,
  popupUrl,
  stage,
  test,
  themeColor,
  worker,
} from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

const fixture = `${mockOrigin}/fixture/page/circle`;
const circle = (page: Page) => mate(page).locator('.mate-circle');
const save = (page: Page) => dialog(page).getByRole('button', { name: '저장', exact: true });

test.use({ trace: 'off' });

test('updates open tabs and the popup, and uses the full 24px area for hover, press and drag', async ({
  page,
  context,
  extensionId,
}) => {
  const service = await worker(context);
  const another = await context.newPage();
  const popup = await context.newPage();
  for (const tab of [page, another]) {
    await tab.setViewportSize({ width: 1000, height: 700 });
    await tab.goto(fixture);
    await expect(stage(tab)).toHaveAttribute('data-kind', 'sprite');
  }
  await popup.goto(popupUrl(extensionId));
  await expect(popup.locator('.popup-portrait')).toHaveCSS('background-image', /mini\/32\/atlas/);
  await page.bringToFront();
  await page.getByRole('textbox', { name: 'Text' }).focus();
  await page.keyboard.press('Tab');
  await expect(mate(page)).toBeFocused();
  const focusRing = await mate(page).evaluate((element) => {
    const { boxShadow, outline } = getComputedStyle(element);
    return { boxShadow, outline };
  });
  expect(focusRing.boxShadow).not.toBe('none');
  await service.evaluate(() =>
    chrome.storage.sync.set({ 'settings.mate.character': 'circle', 'settings.mate.size': 64 }),
  );
  for (const tab of [page, another]) {
    await expect(circle(tab)).toHaveAttribute('data-dot', 'idle');
    await expect(circle(tab)).toHaveCSS('width', '16px');
    await expect(mate(tab)).toHaveAccessibleName('아카링키 메이트');
    await expect(mate(tab)).toHaveCSS('width', '24px');
    await expect(mate(tab)).toHaveCSS('height', '24px');
    await expect(mate(tab)).toHaveCSS('background-image', 'none');
    await expect(stage(tab).locator('[data-mate-head], [data-mate-rays]')).toHaveCount(2);
    await expect(stage(tab).locator('[data-mate-head]')).toBeHidden();
    await expect(stage(tab).locator('[data-mate-rays]')).toBeHidden();
  }
  const portrait = popup.locator('.popup-portrait .mate-circle');
  await expect(portrait).toBeVisible();
  await expect(portrait).toHaveCSS('width', '16px');
  await expect(popup.locator('html')).toHaveAttribute('data-accent', 'gray');
  await expect(mate(page)).toBeFocused();
  await expect(mate(page)).toHaveCSS('outline', focusRing.outline);
  await expect(mate(page)).toHaveCSS('box-shadow', focusRing.boxShadow);

  await page.bringToFront();
  const bounds = (await mate(page).boundingBox())!;
  const start = { x: bounds.x + 2, y: bounds.y + 12 };
  await page.mouse.move(start.x, start.y);
  await expect(circle(page)).toHaveCSS('border-color', await themeColor(circle(page), '--ring'));
  await page.mouse.click(start.x, start.y);
  await expect(dialog(page)).toBeVisible();
  await expect(
    page
      .locator('[data-akalinki-root]')
      .filter({ has: dialog(page) })
      .last(),
  ).toHaveAttribute('data-accent', 'gray');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(3, 220);
  await expect(stage(page)).toHaveAttribute('data-state', 'dragging');
  await page.mouse.up();
  await expect(stage(page)).toHaveCSS('left', '8px');
  await expect(stage(page)).toHaveCSS('transition-duration', '0s');
  await expect(stage(another)).toHaveCSS('left', '8px');
  const docked = await mate(page).boundingBox();
  await page.reload();
  await expect.poll(() => mate(page).boundingBox()).toEqual(docked);

  await service.evaluate(() =>
    chrome.storage.sync.set({ 'settings.mate.character': 'linky-blue' }),
  );
  await expect(popup.locator('.popup-portrait')).toHaveCSS(
    'background-image',
    /linky-blue\/32\/atlas/,
  );
  await expect(mate(page)).toHaveCSS('background-image', /linky-blue\/64\/atlas/);
  await expect(stage(page)).toHaveCSS('left', '8px');

  await service.evaluate(() => chrome.storage.sync.set({ 'settings.mate.character': 'circle' }));
  await expect(circle(page)).toHaveAttribute('data-dot', 'idle');
  const cdp = await context.newCDPSession(page);
  const idle = new Promise<void>((resolve) =>
    cdp.once('Emulation.virtualTimeBudgetExpired', resolve),
  );
  await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget: 121_000 });
  await idle;
  await expect(circle(page)).toHaveAttribute('data-dot', 'idle');
  await expect(stage(page)).toHaveAttribute('data-state', 'standing');
  await cdp.detach();
});

test('shows saving, error and saved dots and retains the saved preview without sprite overlays', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [], folders: [] });
  const failure = Promise.withResolvers<number>();
  const success = Promise.withResolvers<void>();
  let attempts = 0;
  mockApi.saveBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links'
      ? ++attempts === 1
        ? failure.promise
        : success.promise
      : Promise.resolve();
  const service = await worker(context);
  await service.evaluate(() => chrome.storage.sync.set({ 'settings.mate.character': 'circle' }));
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login?account=A`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.getByRole('button', { name: '지금 갱신' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  try {
    await page.goto(fixture);
    await page.bringToFront();
    await expect(circle(page)).toHaveAttribute('data-dot', 'idle');
    await mate(page).click();
    await save(page).click();
    await expect.poll(() => attempts).toBe(1);
    await expect(circle(page)).toHaveAttribute('data-dot', 'saving');
    await expect(stage(page).locator('[data-mate-head]')).toBeHidden();
    failure.resolve(500);
    await expect(circle(page)).toHaveAttribute('data-dot', 'error');
    await expect(dialog(page).getByRole('alert')).toBeVisible();
    await expect(circle(page)).toHaveAttribute('data-dot', 'idle');

    await save(page).click();
    await expect.poll(() => attempts).toBe(2);
    await expect(circle(page)).toHaveAttribute('data-dot', 'saving');
    success.resolve();
    await expect(circle(page)).toHaveAttribute('data-dot', 'saved');
    await expect(page.locator('.saved-preview')).toBeVisible();
    await expect(stage(page).locator('[data-mate-head]')).toBeHidden();

    await page.reload();
    await expect(circle(page)).toHaveAttribute('data-dot', 'saved');
    await expect(page.locator('.saved-preview')).toBeVisible();
  } finally {
    failure.resolve(500);
    success.resolve();
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`meets 3:1 dot contrast on bright and dark pages in the ${theme} theme`, async ({
    page,
    context,
  }) => {
    const service = await worker(context);
    await service.evaluate(() => chrome.storage.sync.set({ 'settings.mate.character': 'circle' }));
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(fixture);
    await expect(page.locator('[data-akalinki-root]').filter({ has: stage(page) })).toHaveAttribute(
      'data-theme',
      theme,
    );
    const ratios = await circle(page).evaluate(async (element) => {
      const sphere = getComputedStyle(element);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 16;
      const pixels = canvas.getContext('2d')!;
      const dots = ['idle', 'saving', 'saved', 'error'];

      function luminance([red = 0, green = 0, blue = 0]: Uint8ClampedArray) {
        const linear = (channel: number) => {
          const srgb = channel / 255;
          return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
      }

      const results: { page: string; dot: string; ratio: number }[] = [];
      for (const background of ['#ffffff', '#121212']) {
        document.documentElement.style.backgroundColor = background;
        const pageColor = getComputedStyle(document.documentElement).backgroundColor;
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><foreignObject width="16" height="16">
          <div xmlns="http://www.w3.org/1999/xhtml" style="width:16px;height:16px;background:${pageColor}">
            <div style="width:16px;height:16px;box-sizing:border-box;border:1px solid transparent;background-color:${sphere.backgroundColor};background-image:${sphere.backgroundImage}"></div>
          </div></foreignObject></svg>`;
        const sample = new Image();
        sample.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
        await sample.decode();
        pixels.drawImage(sample, 0, 0);
        const surface = luminance(pixels.getImageData(8, 8, 1, 1).data);
        for (const dot of dots) {
          (element as HTMLElement).dataset.dot = dot;
          pixels.fillStyle = getComputedStyle(element, '::after').backgroundColor;
          pixels.fillRect(0, 0, 1, 1);
          const foreground = luminance(pixels.getImageData(0, 0, 1, 1).data);
          results.push({
            page: background,
            dot,
            ratio: (Math.max(foreground, surface) + 0.05) / (Math.min(foreground, surface) + 0.05),
          });
        }
      }
      return results;
    });
    for (const { page: background, dot, ratio } of ratios) {
      expect(ratio, `${theme} ${dot} on ${background}`).toBeGreaterThanOrEqual(3);
    }
  });
}
