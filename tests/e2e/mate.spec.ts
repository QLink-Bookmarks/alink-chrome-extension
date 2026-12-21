import { cp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  chromium,
  type BrowserContext,
  type CDPSession,
  type Locator,
  type Page,
  type Worker,
} from '@playwright/test';
import smallSprite from '../../public/mates/characters/mini/32/sprite.json' with { type: 'json' };
import largeSprite from '../../public/mates/characters/mini/64/sprite.json' with { type: 'json' };
import icons from '../../public/mates/icons/icons.json' with { type: 'json' };
import { expect, test } from './extension';
import { mockOrigin, startMockApi } from './support/mock-api';

declare const chrome: typeof import('wxt/browser').browser;

const fixture = 'http://127.0.0.1:41732';
const alternate = 'http://localhost:41732';
const host = (page: Page) => page.locator('arcalinki-mate');
const stage = (page: Page) => host(page).locator('[data-mate-stage]');
const mate = (page: Page) => host(page).getByRole('button', { name: '아카링키 메이트' });
const rays = (page: Page) => host(page).locator('[data-mate-rays]');
const head = (page: Page) => host(page).locator('[data-mate-head]');
const presses = (page: Page) => host(page).locator('[data-mate-presses]');

async function registerFixture(context: BrowserContext) {
  for (const origin of [fixture, alternate]) {
    await context.route(`${origin}/**`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html>
        <style>
          html { background: white }
          #under { position: fixed; right: 0; bottom: 104px; width: 110px; height: 110px }
          #chat { position: fixed; right: 20px; bottom: 20px; width: 64px; height: 64px }
          main { height: 1800px }
        </style>
        <main>
          <button id="first">First</button><input aria-label="Input"><a id="last" href="#end">Last</a>
          <button id="under" tabindex="-1" onclick="this.dataset.clicked = +(this.dataset.clicked || 0) + 1">Under</button>
          <button id="chat" tabindex="-1">Chat</button>
          <p>Selectable page text that the mate can be dragged over.</p>
        </main>
        <script>
          document.addEventListener('keydown', (event) => {
            if (event.key === 'k' || event.key === 'Escape') document.body.dataset.shortcut = event.key;
          });
          document.addEventListener('contextmenu', (event) => { document.body.dataset.menu = String(event.defaultPrevented); });
          document.querySelector('#first').onclick = () => document.querySelector('main').requestFullscreen();
        </script>`,
      }),
    );
  }
}

async function openFixture(page: Page, context: BrowserContext) {
  await registerFixture(context);
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto(fixture);
  await expect(mate(page)).toBeVisible();
}

async function center(locator: Locator) {
  const { x, y, width, height } = (await locator.boundingBox())!;
  return { x: x + width / 2, y: y + height / 2 };
}

async function grab(page: Page) {
  const point = await center(mate(page));
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  return point;
}

async function writeSetting(
  worker: Worker,
  area: 'sync' | 'local',
  values: Record<string, unknown>,
) {
  await worker.evaluate(({ area, values }) => chrome.storage[area].set(values), { area, values });
}

async function advanceTime(cdp: CDPSession, budget: number) {
  await new Promise<void>((resolve, reject) => {
    cdp.once('Emulation.virtualTimeBudgetExpired', resolve);
    void cdp.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget }).catch(reject);
  });
}

async function findExtensionWorld(cdp: CDPSession) {
  let world: number | undefined;
  cdp.on('Runtime.executionContextCreated', ({ context }) => {
    if (context.origin.startsWith('chrome-extension://')) world = context.id;
  });
  await cdp.send('Runtime.enable');
  expect(world).toBeDefined();
  return world!;
}

async function watchStates(page: Page) {
  await stage(page).evaluate((element) => {
    const states: (string | null)[] = [];
    new MutationObserver((changes) => {
      for (const change of changes) states.push(change.oldValue);
    }).observe(element, { attributeOldValue: true, attributeFilter: ['data-state'] });
    Object.assign(element, { states });
  });
  return () => stage(page).evaluate((element) => Reflect.get(element, 'states') as string[]);
}

const savedLookTest = test.extend({ trace: 'off' });

savedLookTest(
  'tracks local saved looks and swaps the lifted badge for rays at both sizes and all rails',
  async ({ page, context, extensionId }) => {
    const mockApi = await startMockApi();
    const index = Promise.withResolvers<void>();
    mockApi.indexBehavior.beforeResponse = () => index.promise;
    const folder = { id: 1, name: 'Folder', emoji: null, isShared: false };
    mockApi.indexDatasets.set('A', {
      folders: [folder],
      links: [null, folder.id].map((folderId, i) => ({
        id: i + 1,
        url: `${fixture}/saved/${i + 1}`,
        createdAt: '2026-01-01T00:00:00Z',
        folderId,
        folderName: null,
        folderEmoji: null,
        actionCounts: { open: 0 },
      })),
    });
    try {
      await openFixture(page, context);
      const auth = await context.newPage();
      await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
      await expect(auth.getByRole('status')).toHaveText('로그인 안 됨');
      await expect(head(page)).toBeHidden();
      const login = await context.newPage();
      await login.goto(`${mockOrigin}/fixture/login?account=A`);
      await login.close();
      await auth.bringToFront();
      await auth.getByRole('button', { name: '지금 갱신' }).click();
      await expect(auth.getByRole('status')).toHaveText('로그인됨');
      await expect.poll(() => mockApi.indexRequests.length).toBeGreaterThan(0);
      await expect(head(page)).toBeHidden();
      await page.bringToFront();
      index.resolve();
      await expect(head(page)).toHaveCSS('background-image', /bookmark-plus\.png/);
      await expect(stage(page)).toHaveAttribute('data-state', 'standing');
      const requests = mockApi.requests.length;

      await page.evaluate(() => history.pushState(null, '', '/saved/1'));
      await expect(stage(page)).toHaveAttribute('data-state', 'archived_no_folder');
      await expect(head(page)).toHaveCSS('background-image', /\/check\.png/);
      await page.evaluate(() => history.replaceState(null, '', '/saved/2'));
      await expect(stage(page)).toHaveAttribute('data-state', 'archived_folder');
      await expect(head(page)).toHaveCSS('background-image', /folder-check\.png/);
      const states = await watchStates(page);
      await page.evaluate(() => history.replaceState(null, '', '#section'));
      await expect(head(page)).toHaveCSS('background-image', /folder-check\.png/);
      expect(await states()).not.toContain('standing');

      const worker = context.serviceWorkers()[0]!;
      for (const size of [32, 64]) {
        const scale = size / 32;
        const stageSize = 48 * scale;
        await writeSetting(worker, 'sync', { 'settings.mate.size': size });
        await expect(stage(page)).toHaveCSS('width', `${stageSize}px`);
        for (const [edge, x, y] of [
          ['left', 8, 8],
          ['right', 1000 - stageSize - 8, 8],
          ['top', 8, 8],
          ['bottom', 8, 700 - stageSize - 8],
        ] as const) {
          await writeSetting(worker, 'local', {
            'mate.position': { edge, anchor: 'start', px: 8, v: 1 },
          });
          await expect(stage(page)).toHaveCSS('left', `${x}px`);
          await expect(stage(page)).toHaveCSS('top', `${y}px`);
          const slot = { x: x + 12 * scale, width: 12 * scale, height: 12 * scale };
          expect(await head(page).boundingBox()).toEqual({ ...slot, y: y + 4 * scale });
          await expect(rays(page)).toBeHidden();
          await mate(page).hover();
          await expect(head(page)).toBeHidden();
          expect(await rays(page).boundingBox()).toEqual({ ...slot, y: y + 7 * scale });
          await page.mouse.move(500, 350);
          await expect(rays(page)).toBeHidden();
          await expect(head(page)).toHaveCSS(
            'background-image',
            new RegExp(`for-${size}/folder-check\\.png`),
          );
        }
      }

      await page.evaluate(() => history.back());
      await expect(head(page)).toHaveCSS('background-image', /bookmark-plus\.png/);
      expect(mockApi.requests).toHaveLength(requests);
      await auth.bringToFront();
      await auth.getByRole('button', { name: '로그아웃' }).click();
      await expect(auth.getByRole('status')).toHaveText('로그인 안 됨');
      await expect(head(page)).toBeHidden();
    } finally {
      index.resolve();
      await mockApi.close();
    }
  },
);

test('starts standing at the right rail and only the body receives pointer input', async ({
  page,
  context,
}) => {
  const network: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith(fixture) && /^https?:/.test(url)) network.push(url);
  });
  await openFixture(page, context);
  expect(await stage(page).boundingBox()).toEqual({ x: 944, y: 524, width: 48, height: 48 });
  await expect(stage(page)).toHaveAttribute('data-state', 'standing');
  await expect(mate(page)).toHaveCSS('width', '32px');
  await expect(mate(page)).toHaveCSS('background-image', /mini\/32\/atlas\.png/);
  await expect(mate(page)).toHaveCSS('image-rendering', 'pixelated');
  const { x, y } = (await stage(page).boundingBox())!;
  await page.mouse.click(x + 16, y + 8);
  await page.mouse.click(x + 42, y + 30);
  await expect(page.locator('#under')).toHaveAttribute('data-clicked', '2');
  await expect(rays(page)).toBeHidden();
  const point = await grab(page);
  await page.mouse.move(point.x + 3, point.y);
  await page.mouse.up();
  await page.mouse.dblclick(point.x, point.y);
  await expect(presses(page)).toHaveAttribute('data-mate-presses', '3');
  await expect(page.locator('#under')).toHaveAttribute('data-clicked', '2');
  await page.mouse.click(point.x, point.y, { button: 'right' });
  await expect(page.locator('body')).toHaveAttribute('data-menu', 'false');
  await expect(presses(page)).toHaveAttribute('data-mate-presses', '3');
  expect(await stage(page).boundingBox()).toEqual({ x: 944, y: 524, width: 48, height: 48 });
  expect(network).toEqual([]);
});

test('renders whole device pixels and retains rail offsets as the pixel ratio changes', async ({
  page,
  context,
}) => {
  await openFixture(page, context);
  const cdp = await context.newCDPSession(page);
  for (const deviceScaleFactor of [1.25, 1.5, 2, 1]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1000,
      height: 700,
      mobile: false,
      deviceScaleFactor,
    });
    await page.reload();
    await expect(mate(page)).toBeVisible();
    await expectPixelGrid(page, deviceScaleFactor);
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  const worker = context.serviceWorkers()[0]!;
  for (const zoom of [1.1, 1.25, 1]) {
    await worker.evaluate(async (value) => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await chrome.tabs.setZoom(tab!.id!, value);
    }, zoom);
    await expectPixelGrid(page, zoom);
  }
});

async function expectPixelGrid(page: Page, dpr: number) {
  await expect
    .poll(() =>
      mate(page).evaluate((body) => {
        const viewport = document.documentElement;
        const stage = body.parentElement!.getBoundingClientRect();
        return {
          dpr: devicePixelRatio,
          bodyPixels: Math.round(body.getBoundingClientRect().width * devicePixelRatio),
          right: viewport.clientWidth - stage.right,
          bottom: viewport.clientHeight - stage.bottom,
        };
      }),
    )
    .toEqual({
      dpr: expect.closeTo(dpr, 5),
      bodyPixels: 32 * Math.max(1, Math.round(dpr)),
      right: expect.closeTo(8, 0),
      bottom: expect.closeTo(128, 0),
    });
  await expect(mate(page)).toHaveCSS('image-rendering', 'pixelated');
}

test('shows only centered overhead rays at either size including the top rail', async ({
  page,
  context,
}) => {
  await openFixture(page, context);
  const worker = context.serviceWorkers()[0]!;
  await writeSetting(worker, 'local', {
    'mate.position': { edge: 'top', anchor: 'start', px: 100, v: 1 },
  });
  for (const size of [32, 64] as const) {
    await writeSetting(worker, 'sync', { 'settings.mate.size': size });
    await expect(mate(page)).toHaveCSS('width', `${size}px`);
    await expect(stage(page)).toHaveCSS('top', '8px');
    await mate(page).hover();
    await expect(stage(page)).toHaveAttribute('data-state', 'hover');
    await expect(mate(page)).toHaveCSS('cursor', 'grab');
    await expect(rays(page)).toBeVisible();
    await expect(rays(page)).toHaveCSS('background-image', /hover-rays-blue\.png/);
    const body = (await mate(page).boundingBox())!;
    const light = (await rays(page).boundingBox())!;
    expect(light.x + light.width / 2).toBe(body.x + body.width / 2);
    expect(light.y).toBeGreaterThan(8);
    const { animations, frames } = size === 32 ? smallSprite : largeSprite;
    const held = frames.find(({ index }) => index === animations.hover.frames.at(-1))!;
    const lightBounds = icons.icons['hover-rays-blue'].renders[size].visibleBounds;
    expect(light.y + lightBounds[3]!).toBeLessThan(body.y + held.visibleBounds[1]!);
    await expect(mate(page)).toHaveCSS('background-position', `${-held.x}px ${-held.y}px`);
    await page.mouse.move(500, 400);
    await expect(rays(page)).toBeHidden();
    await expect(stage(page)).toHaveAttribute('data-state', 'standing');
  }
});

test('captures fast drags, snaps on one axis and remembers the last rail across pages', async ({
  page,
  context,
}) => {
  await openFixture(page, context);
  const secondPage = await context.newPage();
  await secondPage.setViewportSize({ width: 1000, height: 700 });
  await secondPage.goto(alternate);
  await page.bringToFront();
  for (const drop of [
    { x: 35, y: 292, axis: 'left', rail: 8 },
    { x: 450, y: 59, axis: 'top', rail: 8 },
    { x: 480, y: 689, axis: 'top', rail: 644 },
    { x: 990, y: 654, axis: 'left', rail: 944 },
  ] as const) {
    const pointer = await grab(page);
    const before = (await stage(page).boundingBox())!;
    await page.mouse.move(drop.x, drop.y);
    await expect(stage(page)).toHaveAttribute('data-state', 'dragging');
    await expect(mate(page)).toHaveCSS('cursor', 'grabbing');
    await expect(rays(page)).toBeHidden();
    const drag = (await stage(page).boundingBox())!;
    expect(drag.x).toBe(Math.min(952, Math.max(0, before.x + drop.x - pointer.x)));
    expect(drag.y).toBe(Math.min(652, Math.max(0, before.y + drop.y - pointer.y)));
    expect(await page.evaluate(() => getSelection()?.toString())).toBe('');
    await page.mouse.up();
    await expect(stage(page)).toHaveCSS('transition-property', drop.axis);
    await expect(stage(page)).toHaveCSS('transition-duration', '0.16s');
    await expect(stage(page)).toHaveCSS(drop.axis, `${drop.rail}px`);
    if (drop.x === 35) await expect(rays(page)).toBeVisible();
    if (drop.y === 59) await expect(rays(page)).toBeHidden();
    const snapped = (await stage(page).boundingBox())!;
    expect(drop.axis === 'left' ? snapped.y : snapped.x).toBe(
      drop.axis === 'left' ? drag.y : drag.x,
    );
    await expect.poll(() => secondPage.locator('[data-mate-stage]').boundingBox()).toEqual(snapped);
  }
  await expect
    .poll(async () => {
      const point = await center(mate(page));
      const chat = (await page.locator('#chat').boundingBox())!;
      return point.x > chat.x && point.x < chat.x + chat.width && point.y > chat.y;
    })
    .toBe(true);
  const remembered = await stage(page).boundingBox();
  await page.reload();
  await expect.poll(() => stage(page).boundingBox()).toEqual(remembered);
  await page.goto(alternate);
  await page.goBack();
  await expect(host(page)).toHaveCount(1);
  await expect.poll(() => stage(page).boundingBox()).toEqual(remembered);
});

test('cancels drags on Escape, pointer cancellation and blur and clamps to a small window', async ({
  page,
  context,
}) => {
  await openFixture(page, context);
  const start = await stage(page).boundingBox();
  const cdp = await context.newCDPSession(page);
  await grab(page);
  await page.mouse.move(-140, 300);
  await expect(stage(page)).toHaveCSS('left', '0px');
  await page.keyboard.press('Escape');
  await expect(page.locator('body')).toHaveAttribute('data-shortcut', 'Escape');
  await page.mouse.up();
  await expect.poll(() => stage(page).boundingBox()).toEqual(start);
  await grab(page);
  await page.mouse.move(500, 300);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.mouse.up();
  await expect.poll(() => stage(page).boundingBox()).toEqual(start);
  const point = await center(mate(page));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: 500, y: 300 }],
  });
  await expect(stage(page)).toHaveAttribute('data-state', 'dragging');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await expect.poll(() => stage(page).boundingBox()).toEqual(start);
  await page.reload();
  await expect.poll(() => stage(page).boundingBox()).toEqual(start);
  for (const [height, top] of [
    [400, 224],
    [170, 8],
    [700, 524],
  ]) {
    await page.setViewportSize({ width: 1000, height: height! });
    await expect(stage(page)).toHaveCSS('top', `${top}px`);
  }
  await page.setViewportSize({ width: 63, height: 63 });
  await expect(stage(page)).toBeHidden();
  await page.setViewportSize({ width: 1000, height: 700 });
  await expect.poll(() => stage(page).boundingBox()).toEqual(start);
});

test('applies settings in place, detaches when turned off, and preserves page layout', async ({
  page,
  context,
}) => {
  await openFixture(page, context);
  const worker = context.serviceWorkers()[0]!;
  const initial = await stage(page).boundingBox();
  const pageLayout = () =>
    page.locator('main').evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      scrollHeight: document.documentElement.scrollHeight,
      scrollWidth: document.documentElement.scrollWidth,
    }));
  const before = await pageLayout();
  await writeSetting(worker, 'sync', { 'settings.mate.visible': false });
  await expect(host(page)).toHaveCount(0);
  expect(await pageLayout()).toEqual(before);
  await writeSetting(worker, 'sync', { 'settings.mate.visible': true });
  await expect.poll(() => stage(page).boundingBox()).toEqual(initial);
  await writeSetting(worker, 'sync', {
    'settings.mate.character': 'juni',
    'settings.mate.size': 64,
  });
  await expect(mate(page)).toHaveCSS('background-image', /juni\/64\/atlas\.png/);
  expect(await stage(page).boundingBox()).toEqual({ x: 896, y: 476, width: 96, height: 96 });
  await mate(page).hover();
  await expect(rays(page)).toHaveCSS('background-image', /hover-rays-blue\.png/);
});

test('keeps the previous sprite after a failed switch and leaves a new page untouched', async ({
  build,
}, testInfo) => {
  const extension = testInfo.outputPath('extension-with-missing-atlas');
  await cp(resolve(`.output/chrome-mv3-${build}`), extension, { recursive: true });
  await rm(resolve(extension, 'mates/characters/linky-blue/32/atlas.png'));
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const page = context.pages()[0]!;
    await openFixture(page, context);
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const waitingForWarning = () =>
      page.waitForEvent('console', {
        predicate: (message) => message.text() === 'ArcaLinki Mate: could not load sprite assets.',
      });
    const switchWarning = waitingForWarning();
    await writeSetting(worker, 'sync', { 'settings.mate.character': 'linky-blue' });
    await switchWarning;
    await expect(mate(page)).toHaveCSS('background-image', /mini\/32\/atlas\.png/);
    const loadWarning = waitingForWarning();
    await page.reload();
    await loadWarning;
    await expect(host(page)).toHaveCount(0);
    await expect(page.locator('#first')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('leaves page shortcuts and Tab order intact and exposes a named, keyboard-pressable button', async ({
  page,
  context,
}) => {
  await openFixture(page, context);
  const active = () => page.evaluate(() => document.activeElement?.id);
  await page.keyboard.press('Tab');
  expect(await active()).toBe('first');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox')).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await active()).toBe('last');
  await page.keyboard.press('Tab');
  await expect(mate(page)).toBeFocused();
  await expect(mate(page)).toHaveRole('button');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const background of ['white', 'black']) {
      await page.evaluate((color) => {
        document.documentElement.style.background = color;
      }, background);
      await expect(mate(page)).toHaveCSS('outline-color', 'rgb(23, 23, 23)');
      await expect(mate(page)).toHaveCSS('outline-width', '2px');
      await expect(mate(page)).toHaveCSS('box-shadow', 'rgb(255, 255, 255) 0px 0px 0px 2px');
    }
  }
  const scroll = await page.evaluate(() => scrollY);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(mate(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(presses(page)).toHaveAttribute('data-mate-presses', '2');
  expect(await page.evaluate(() => scrollY)).toBe(scroll);
  await page.getByRole('textbox').focus();
  await page.keyboard.press('k');
  await expect(page.locator('body')).toHaveAttribute('data-shortcut', 'k');
});

test('keeps page input focus when a keyboard reopen finishes', async ({ page, context }) => {
  await openFixture(page, context);
  const dialog = page.getByRole('dialog');
  const pageInput = page.getByRole('textbox', { name: 'Input' });
  await mate(page).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(mate(page)).toBeFocused();
  await mate(page).evaluate((button) => {
    const input = document.querySelector<HTMLInputElement>('[aria-label="Input"]')!;
    button.addEventListener('keydown', () => input.focus(), { once: true });
  });
  await page.keyboard.press('Space');
  await expect(dialog).toBeVisible();
  await expect(pageInput).toBeFocused();
  await page.keyboard.press('k');
  await expect(page.locator('body')).toHaveAttribute('data-shortcut', 'k');
});

test('hides throughout element fullscreen and returns to the same rail', async ({
  page,
  context,
}) => {
  await openFixture(page, context);
  const initial = await stage(page).boundingBox();
  await page.locator('#first').click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.tagName)).toBe('MAIN');
  await expect(stage(page)).toBeHidden();
  await page.evaluate(() => document.exitFullscreen());
  await expect.poll(() => stage(page).boundingBox()).toEqual(initial);
  await expect(stage(page)).toHaveAttribute('data-state', 'standing');
});

test('starts dragging a sleeping mate without showing a wake pose', async ({ page, context }) => {
  await openFixture(page, context);
  const cdp = await context.newCDPSession(page);
  const states = await watchStates(page);
  await advanceTime(cdp, 121_000);
  await expect(stage(page)).toHaveAttribute('data-state', 'sleep');
  const point = await center(mate(page));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: point.x - 160, y: point.y }],
  });
  await expect(stage(page)).toHaveAttribute('data-state', 'dragging');
  expect(await states()).not.toContain('wake');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
});

test('keeps Korean composition intact and treats typing as activity', async ({ page, context }) => {
  await openFixture(page, context);
  const cdp = await context.newCDPSession(page);
  await advanceTime(cdp, 119_000);
  const input = page.getByRole('textbox');
  await input.focus();
  for (const text of ['한', '한글', '한글입', '한글입력']) {
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: 'Process',
      windowsVirtualKeyCode: 229,
    });
    await cdp.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Process',
      windowsVirtualKeyCode: 229,
    });
    await advanceTime(cdp, 1_000);
    expect(await stage(page).getAttribute('data-state')).not.toBe('sleep');
  }
  await cdp.send('Input.insertText', { text: '한글입력' });
  await expect(input).toHaveValue('한글입력');
});

test('blinks on schedule, delays sleep with input and wakes on keyboard and hover', async ({
  page,
  context,
}) => {
  await openFixture(page, context);
  const cdp = await context.newCDPSession(page);
  const states = await watchStates(page);
  await advanceTime(cdp, 41_000);
  expect(
    (await states()).filter((state, i, list) => state === 'blink' && list[i - 1] !== 'blink')
      .length,
  ).toBeGreaterThanOrEqual(2);
  await advanceTime(cdp, 78_000);
  await page.mouse.move(320, 340);
  await advanceTime(cdp, 2_000);
  expect(await stage(page).getAttribute('data-state')).not.toBe('sleep');
  await advanceTime(cdp, 119_000);
  await expect(stage(page)).toHaveAttribute('data-state', 'sleep');
  const asleep = smallSprite.frames.find(
    ({ index }) => index === smallSprite.animations.sleep.frames.at(-1),
  )!;
  await expect(mate(page)).toHaveCSS('background-position', `${-asleep.x}px ${-asleep.y}px`);
  await advanceTime(cdp, 40_000);
  await expect(stage(page)).toHaveAttribute('data-state', 'sleep');
  await page.keyboard.press('k');
  await advanceTime(cdp, 1_000);
  expect(await states()).toContain('wake');
  await expect(stage(page)).toHaveAttribute('data-state', 'standing');
  await advanceTime(cdp, 121_000);
  const point = await center(mate(page));
  await page.mouse.move(point.x, point.y);
  await expect(stage(page)).toHaveAttribute('data-state', 'wake');
  await advanceTime(cdp, 1_000);
  await expect(stage(page)).toHaveAttribute('data-state', 'hover');
  await expect(rays(page)).toBeVisible();
});

test('wakes when the page scrolls without a key or pointer event', async ({ page, context }) => {
  await openFixture(page, context);
  const cdp = await context.newCDPSession(page);
  const contextId = await findExtensionWorld(cdp);
  await cdp.send('Runtime.evaluate', {
    contextId,
    expression:
      'const now = performance.now.bind(performance); performance.now = () => now() + 121000;',
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(stage(page)).toHaveAttribute('data-state', 'sleep');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const states = await watchStates(page);
  await page.evaluate(() => scrollTo(0, 100));
  await expect(stage(page)).toHaveAttribute('data-state', 'standing');
  expect(await states()).toContain('wake');
});

test('resumes standing and sleeping poses without catching up after document visibility changes', async ({
  page,
  context,
}) => {
  await openFixture(page, context);
  const cdp = await context.newCDPSession(page);
  const contextId = await findExtensionWorld(cdp);
  async function setHidden(hidden: boolean) {
    await cdp.send('Runtime.evaluate', {
      contextId,
      expression: `Object.defineProperty(document, 'hidden', { value: ${hidden}, configurable: true }); document.dispatchEvent(new Event('visibilitychange'));`,
    });
  }
  await setHidden(true);
  await advanceTime(cdp, 180_000);
  await setHidden(false);
  await expect(stage(page)).toHaveAttribute('data-state', 'standing');
  await advanceTime(cdp, 119_000);
  expect(await stage(page).getAttribute('data-state')).not.toBe('sleep');
  await advanceTime(cdp, 2_000);
  await expect(stage(page)).toHaveAttribute('data-state', 'sleep');
  await setHidden(true);
  await advanceTime(cdp, 180_000);
  await setHidden(false);
  await expect(stage(page)).toHaveAttribute('data-state', 'sleep');
  await page.mouse.move(100, 100);
  await advanceTime(cdp, 1_000);
  await expect(stage(page)).toHaveAttribute('data-state', 'standing');
});

test('uses final or static poses and immediate docking in reduced motion', async ({
  page,
  context,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openFixture(page, context);
  const cdp = await context.newCDPSession(page);
  const states = await watchStates(page);
  await advanceTime(cdp, 45_000);
  expect(await states()).not.toContain('blink');
  const point = await grab(page);
  const held = smallSprite.frames.find(
    ({ index }) => index === smallSprite.animations.hover.frames.at(-1),
  )!;
  await expect(mate(page)).toHaveCSS('background-position', `${-held.x}px ${-held.y}px`);
  await page.mouse.move(point.x - 300, point.y);
  const dragging = smallSprite.frames.find(
    ({ index }) => index === smallSprite.animations.dragging.frames[0],
  )!;
  const dragPosition = `${-dragging.x}px ${-dragging.y}px`;
  await expect(mate(page)).toHaveCSS('background-position', dragPosition);
  await advanceTime(cdp, 600);
  await expect(mate(page)).toHaveCSS('background-position', dragPosition);
  await page.mouse.up();
  await expect(stage(page)).toHaveCSS('transition-duration', '0s');
  await page.mouse.move(100, 100);
  await advanceTime(cdp, 120_100);
  await expect(stage(page)).toHaveAttribute('data-state', 'sleep');
  const asleep = smallSprite.frames.find(
    ({ index }) => index === smallSprite.animations.sleep.frames.at(-1),
  )!;
  await expect(mate(page)).toHaveCSS('background-position', `${-asleep.x}px ${-asleep.y}px`);
  await page.keyboard.press('k');
  await advanceTime(cdp, 10);
  await expect(stage(page)).toHaveAttribute('data-state', 'standing');
  expect(await states()).not.toContain('wake');
});

test('changes drag playback when reduced motion toggles without reloading', async ({
  page,
  context,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openFixture(page, context);
  const point = await grab(page);
  await page.mouse.move(point.x - 300, point.y);
  const frame = smallSprite.frames.find(
    ({ index }) => index === smallSprite.animations.dragging.frames[0],
  )!;
  const first = `${-frame.x}px ${-frame.y}px`;
  await expect(mate(page)).toHaveCSS('background-position', first);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(mate(page)).not.toHaveCSS('background-position', first);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(mate(page)).toHaveCSS('background-position', first);
  await page.mouse.up();
  await expect(stage(page)).toHaveCSS('transition-duration', '0s');
});
