import type { BrowserContext, Locator, Page } from '@playwright/test';
import type { MatePosition } from '../../src/features/mate/position';
import { dialog, expect, mate, mockOrigin, stage, test, worker } from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

const fixture = `${mockOrigin}/fixture/page/saved-liner`;
const liner = (page: Page) => page.locator('.saved-liner[data-surface="mate"], .saved-preview');
const status = (page: Page) => page.locator('.saved-liner-description[role="status"]');
const head = (page: Page) => stage(page).locator('[data-mate-head]');
const saveButton = (page: Page) => dialog(page).getByRole('button', { name: '저장', exact: true });
const folder = { id: 2, name: '레시피', emoji: '🍳', isShared: true };

test.use({ trace: 'off' });

async function signIn(context: BrowserContext, extensionId: string) {
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login?account=A`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.getByRole('button', { name: '지금 갱신' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  return auth;
}

function storedLink(folderId: number | null, id = 1) {
  return {
    id,
    url: fixture,
    createdAt: `2026-01-0${id}T00:00:00Z`,
    folderId,
    folderName: null,
    folderEmoji: null,
    todoCounts: { open: 0 },
  };
}

async function bounds(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

test('shows one silent preview while saved, hovering and asleep', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [storedLink(null)], folders: [] });
  await signIn(context, extensionId);
  await page.goto(fixture);
  await page.bringToFront();
  const line = liner(page);
  await expect(line).toBeVisible();
  await expect(line).toHaveText('Link 1🗂️미분류');
  await expect(line.locator('button')).toHaveAccessibleName('저장됨, Link 1, 미분류');
  await expect(line).not.toHaveAttribute('title');
  await expect(line.locator('button, a, [tabindex]')).toHaveCount(1);
  await expect(line).toHaveCSS('box-shadow', 'none');
  await expect(line).toHaveCSS('transition-duration', '0.12s, 0.12s');
  await expect(status(page)).toBeEmpty();
  const requestCount = mockApi.requests.length;

  await mate(page).hover();
  await expect(stage(page).locator('[data-mate-rays]')).toBeVisible();
  await expect(line).toBeVisible();
  await mate(page).focus();
  await expect(mate(page)).toHaveAccessibleDescription('저장됨, 미분류');
  await expect(mate(page)).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(mate(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(dialog(page)).toHaveCount(0);
  await expect(line).toBeVisible();

  const { x, y, width, height } = await bounds(line);
  await page.evaluate(
    ({ x, y, width, height }) => {
      const button = document.createElement('button');
      button.textContent = '아래 페이지 버튼';
      Object.assign(button.style, {
        position: 'fixed',
        left: `${x}px`,
        top: `${y}px`,
        width: `${width}px`,
        height: `${height}px`,
      });
      document.body.append(button);
    },
    { x, y, width, height },
  );
  await expect(line).toHaveCSS('pointer-events', 'auto');
  expect(
    await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.localName, {
      x: x + width / 2,
      y: y + height / 2,
    }),
  ).toBe('alink-mate');
  await line.hover();

  const cdp = await context.newCDPSession(page);
  const timeElapsed = new Promise<void>((resolve) =>
    cdp.once('Emulation.virtualTimeBudgetExpired', resolve),
  );
  await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget: 121_000 });
  await timeElapsed;
  await expect(stage(page)).toHaveAttribute('data-state', 'sleep');
  await expect(line).toBeVisible();
  await expect(status(page)).toBeEmpty();
  expect(mockApi.requests).toHaveLength(requestCount);
  await cdp.detach();
});

test('positions both sizes on all rails and preserves the shared label and count in every theme', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const longName = '긴 공유 폴더 이름 '.repeat(18).trim();
  mockApi.indexDatasets.set('A', {
    links: [storedLink(null), storedLink(folder.id, 2)],
    folders: [{ ...folder, name: longName }],
  });
  await signIn(context, extensionId);
  await page.setViewportSize({ width: 900, height: 600 });
  await page.goto(fixture);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const line = liner(page);
  await expect(line).toBeVisible();
  await expect(line).toHaveCSS('transition-duration', '0s');
  await expect(line).toHaveCSS('height', '24px');
  await expect(line).toHaveCSS('width', '300px');
  await expect(line.locator('.saved-preview-emoji + svg + .saved-preview-name')).toHaveText(
    longName,
  );
  await expect(mate(page)).toHaveAccessibleDescription(`저장됨, 공유 폴더 ${longName}, 외 1개`);
  const name = line.locator('.saved-preview-name');
  await expect(name).toHaveCSS('text-overflow', 'ellipsis');
  expect(await name.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await expect(line.locator('.saved-preview-more')).toHaveText('외 1개');
  await expect(line.locator('.saved-preview-more')).toBeInViewport();

  const background = await worker(context);
  for (const size of [32, 64]) {
    await background.evaluate(
      (size) => chrome.storage.sync.set({ 'settings.mate.size': size }),
      size,
    );
    await expect(mate(page)).toHaveCSS('width', `${size}px`);
    for (const edge of ['left', 'right', 'top', 'bottom'] as const) {
      const position = { edge, anchor: 'start', px: 120, v: 1 } satisfies MatePosition;
      await background.evaluate(
        (position) => chrome.storage.local.set({ 'mate.position': position }),
        position,
      );
      await expect(stage(page)).toHaveCSS(
        edge === 'left' || edge === 'right' ? 'top' : 'left',
        '120px',
      );
      const farEdge = edge === 'right' || edge === 'bottom';
      const span = edge === 'right' ? 900 : 600;
      await expect(stage(page)).toHaveCSS(
        edge === 'left' || edge === 'right' ? 'left' : 'top',
        `${farEdge ? span - size * 1.5 - 8 : 8}px`,
      );
      const side = edge === 'top' ? 'below' : 'above';
      await expect(line).toHaveAttribute('data-side', side);
      const box = await bounds(line);
      const anchor = await bounds(side === 'above' ? head(page) : mate(page));
      expect(
        side === 'above' ? anchor.y - box.y - box.height : box.y - anchor.y - anchor.height,
      ).toBe(4);
      expect(box.x).toBeGreaterThanOrEqual(8);
      expect(box.x + box.width).toBeLessThanOrEqual(892);
      expect(box.y).toBeGreaterThanOrEqual(8);
      expect(box.y + box.height).toBeLessThanOrEqual(592);
    }
  }
  await background.evaluate(() =>
    chrome.storage.local.set({ 'mate.position': { edge: 'right', anchor: 'start', px: 8, v: 1 } }),
  );
  await expect(line).toHaveAttribute('data-side', 'below');
  await page.setViewportSize({ width: 820, height: 600 });
  await expect(line).toHaveCSS('left', '512px');

  for (const accent of ['gray', 'pink', 'blue']) {
    await background.evaluate(
      (accent) => chrome.storage.sync.set({ 'settings.mate.character': `linky-${accent}` }),
      accent,
    );
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      const themed = page.locator(
        `[data-theme="${theme}"][data-accent="${accent}"] .saved-preview`,
      );
      await expect(themed).toBeVisible();
      await expect(themed).toHaveCSS('border-top-width', '1px');
      const colors = await themed.evaluate((element) => {
        const { color, backgroundColor, borderColor } = getComputedStyle(element);
        return [color, backgroundColor, borderColor];
      });
      expect(new Set(colors).size).toBe(3);
    }
  }
});

test('hides during a drag, restores on drop or cancellation, and follows mate visibility and logout', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [storedLink(null)], folders: [] });
  const auth = await signIn(context, extensionId);
  await page.setViewportSize({ width: 900, height: 600 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(fixture);
  await page.bringToFront();
  const line = liner(page);
  await expect(line).toBeVisible();
  const before = await bounds(line);
  for (const cancelled of [true, false]) {
    const body = await bounds(mate(page));
    await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2);
    await page.mouse.down();
    await page.mouse.move(80, 120);
    await expect(line).toBeHidden();
    if (cancelled) await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(line).toBeVisible();
    if (cancelled) expect(await bounds(line)).toEqual(before);
    else expect((await bounds(line)).x).toBe(8);
  }

  await page.evaluate(() => {
    document.querySelector('main')!.addEventListener('click', (event) => {
      void (event.currentTarget as HTMLElement).requestFullscreen();
    });
  });
  await page.locator('main').click({ position: { x: 450, y: 200 } });
  await expect(stage(page)).toBeHidden();
  await expect(line).toBeHidden();
  await page.evaluate(() => document.exitFullscreen());
  await expect(line).toBeVisible();

  const background = await worker(context);
  await background.evaluate(() => chrome.storage.sync.set({ 'settings.mate.visible': false }));
  await expect(line).toHaveCount(0);
  await background.evaluate(() => chrome.storage.sync.set({ 'settings.mate.visible': true }));
  await expect(line).toBeVisible();
  await auth.getByRole('button', { name: '로그아웃' }).click();
  await expect(line).toHaveCount(0);
  await expect(mate(page)).not.toHaveAttribute('aria-describedby');
  await page.bringToFront();
  await mate(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(line).toBeHidden();
});

test('shows the selected folder on success, restores focus with its description and updates other tabs silently', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const detail = Promise.withResolvers<void>();
  mockApi.indexBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links/1' ? detail.promise : Promise.resolve();
  mockApi.indexDatasets.set('A', { links: [], folders: [folder] });
  await signIn(context, extensionId);
  const other = await context.newPage();
  await other.goto(fixture);
  await expect(head(other)).toHaveCSS('background-image', /bookmark-plus/);
  try {
    await page.goto(fixture);
    await page.bringToFront();
    await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
    await mate(page).focus();
    await page.keyboard.press('Enter');
    await dialog(page)
      .getByRole('button', { name: /^폴더,/ })
      .click();
    await dialog(page).getByRole('option', { name: folder.name }).click();
    await saveButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toHaveCount(0);
    await expect(mate(page)).toBeFocused();
    await expect(mate(page)).toHaveCSS('outline-style', 'solid');
    await expect(mate(page)).toHaveAccessibleDescription('저장됨, 레시피');
    await expect(liner(page)).toHaveText('Link fixtu...🍳레시피');
    await expect(status(page)).toBeEmpty();
    await expect(head(page)).toHaveCSS('background-image', /folder-check/);
    await expect(liner(other)).toHaveCount(0);
    detail.resolve();
    await expect(page.locator('.archived-pill')).toHaveCount(0);
    for (const tab of [page, other]) {
      await expect(liner(tab)).toBeVisible();
      await expect(liner(tab).locator('.saved-preview-shared')).toBeVisible();
      await expect(mate(tab)).toHaveAccessibleDescription('저장됨, 공유 폴더 레시피');
      await expect(status(tab)).toBeEmpty();
    }
    await other.reload();
    await expect(liner(other)).toBeVisible();
    await expect(status(other)).toBeEmpty();
  } finally {
    detail.resolve();
  }
});

test('announces an uncategorized success once after the form has been closed', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const save = Promise.withResolvers<void>();
  mockApi.saveBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links' ? save.promise : Promise.resolve();
  await signIn(context, extensionId);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    await page.goto(fixture);
    await page.bringToFront();
    await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
    await mate(page).click();
    await saveButton(page).click();
    await expect(head(page)).toHaveCSS('background-image', /saving-chain/);
    await page.keyboard.press('Escape');
    const outside = page.getByRole('textbox', { name: 'Text' });
    await outside.focus();
    save.resolve();
    await expect(status(page)).toHaveText('저장됨, 미분류');
    await expect(status(page)).toHaveCSS('clip-path', 'inset(50%)');
    await expect(outside).toBeFocused();
    await expect(liner(page)).toHaveText('Link fixtu...🗂️미분류');
    await expect(stage(page)).toHaveAttribute('data-state', 'archived_no_folder');
    await expect(head(page)).toHaveCSS('background-image', /\/check\.png/);
    await expect(status(page)).toBeEmpty();
    await expect(page.locator('.archived-pill')).toHaveCount(0);
    await expect(liner(page)).toBeVisible();
  } finally {
    save.resolve();
  }
});

test('keeps the line hidden behind an edited form when the index finds the page', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const index = Promise.withResolvers<void>();
  let collecting = true;
  mockApi.indexBehavior.beforeResponse = (url) => {
    if (collecting && url.pathname === '/api/links') return index.promise;
    return Promise.resolve();
  };
  mockApi.indexDatasets.set('A', { links: [storedLink(null)], folders: [] });
  await signIn(context, extensionId);
  try {
    await page.goto(fixture);
    await page.bringToFront();
    await expect(mate(page)).toHaveAttribute('aria-haspopup', 'dialog');
    await mate(page).click();
    await expect(dialog(page)).toContainText('저장 여부를 확인하고 있어요');
    await dialog(page).getByRole('textbox', { name: '제목' }).fill('고쳐 둔 제목');
    collecting = false;
    index.resolve();
    await expect(liner(page)).toHaveAttribute('data-shown', 'false');
    await expect(liner(page)).toBeHidden();
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(liner(page)).toBeVisible();
    await expect(status(page)).toBeEmpty();
    await page.evaluate(() => history.pushState(null, '', '/fixture/page/unsaved'));
    await expect(liner(page)).toHaveCount(0);
    await expect(mate(page)).not.toHaveAttribute('aria-describedby');
  } finally {
    index.resolve();
  }
});
