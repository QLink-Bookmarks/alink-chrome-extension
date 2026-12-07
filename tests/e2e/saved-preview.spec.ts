import type { BrowserContext, Page } from '@playwright/test';
import { previewKeys } from '../../src/features/preview/preview-settings';
import {
  dialog,
  expect,
  mate,
  mockOrigin,
  stage,
  test,
  themeColor,
  worker,
} from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

const fixture = `${mockOrigin}/fixture/page/saved-preview`;
const savedTitle = '가나다라마바사아자차카타';
const titlePreview = '가나다라마바사아자차...';
const folder = { id: 2, name: '레시피', emoji: '🍳', isShared: true };
const preview = (page: Page) => page.locator('.saved-preview');
const head = (page: Page) => preview(page).locator('.saved-preview-head');
const badge = (page: Page) => stage(page).locator('[data-mate-head]');

test.use({ trace: 'off' });

async function signIn(context: BrowserContext, extensionId: string) {
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login?account=A`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.getByRole('button', { name: '지금 갱신' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  await auth.close();
}

function savedLink(id: number, folderId: number | null = null, title?: string) {
  const link = {
    id,
    url: fixture,
    createdAt: `2026-01-0${id}T00:00:00Z`,
    folderId,
    folderName: null,
    folderEmoji: null,
    todoCounts: { open: 0 },
  };
  return title ? { ...link, detail: { ...link, title, todos: [] } } : link;
}

test('updates the one-line options and accessible name in both open tabs without a detail request', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [savedLink(1), savedLink(2, folder.id, savedTitle)],
    folders: [folder],
  });
  await signIn(context, extensionId);
  const other = await context.newPage();
  await page.goto(fixture);
  await other.goto(fixture);
  for (const tab of [page, other]) {
    await expect(head(tab)).toBeVisible();
    await expect(head(tab)).toHaveText(`${titlePreview}🍳레시피외 1개`);
    await expect(preview(tab)).toHaveCSS('height', '24px');
    await expect(preview(tab)).toHaveCSS(
      'background-color',
      await themeColor(preview(tab), '--popover'),
    );
    await expect(preview(tab)).toHaveCSS(
      'border-top-color',
      await themeColor(preview(tab), '--border'),
    );
    await expect(preview(tab).locator('.saved-preview-dot')).toHaveCSS('width', '6px');
    await expect(preview(tab).locator('.saved-preview-shared')).toBeVisible();
  }

  const background = await worker(context);
  for (const [title, showFolder, shape, text] of [
    [false, true, 'line', '🍳레시피외 1개'],
    [true, false, 'line', titlePreview],
    [false, false, 'dot', ''],
  ] as const) {
    await background.evaluate((values) => chrome.storage.sync.set(values), {
      [previewKeys.title]: title,
      [previewKeys.folder]: showFolder,
    });
    for (const tab of [page, other]) {
      await expect(preview(tab)).toHaveAttribute('data-shape', shape);
      await expect(head(tab)).toHaveText(text);
      await expect(head(tab)).toHaveAccessibleName(
        `저장됨, ${savedTitle}, 공유 폴더 레시피, 외 1개`,
      );
      if (shape === 'dot') await expect(preview(tab)).toHaveCSS('width', '24px');
    }
  }

  await background.evaluate(
    (key) => chrome.storage.sync.set({ [key]: false }),
    previewKeys.visible,
  );
  for (const tab of [page, other]) {
    await expect(preview(tab)).toHaveCount(0);
    await expect(stage(tab)).toHaveAttribute('data-state', 'archived_folder');
    await expect(badge(tab)).toHaveCSS('background-image', /folder-check/);
  }
  await background.evaluate((keys) => chrome.storage.sync.remove(keys), Object.values(previewKeys));
  await page.reload();
  await expect(head(page)).toHaveText(`${titlePreview}🍳레시피외 1개`);
  await page.evaluate(() => history.pushState(null, '', '/fixture/page/unsaved'));
  await expect(preview(page)).toHaveCount(0);
  await page.evaluate((path) => history.pushState(null, '', path), fixture);
  await expect(head(page)).toHaveText(`${titlePreview}🍳레시피외 1개`);
  expect(
    mockApi.manageRequests.filter(({ path }) => /^\/api\/(links\/\d+|todos)/.test(path)),
  ).toEqual([]);
});

test('rebuilds the previous index once and shows no saved preview or pose while it loads', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [savedLink(1, null, savedTitle)],
    folders: [],
  });
  await signIn(context, extensionId);
  await page.goto(fixture);
  await expect(head(page)).toHaveText(`${titlePreview}🗂️미분류`);
  const background = await worker(context);
  await background.evaluate(async () => {
    const { urlIndex } = await chrome.storage.local.get('urlIndex');
    await chrome.storage.local.set({ urlIndex: { ...(urlIndex as object), version: 1 } });
  });

  const pending = Promise.withResolvers<void>();
  const listRequests = () => mockApi.indexRequests.filter(({ path }) => path === '/api/links');
  const beforeUpgrade = listRequests().length;
  mockApi.indexBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links' ? pending.promise : Promise.resolve();
  const cdp = await context.newCDPSession(page);
  try {
    await cdp.send('ServiceWorker.enable');
    await cdp.send('ServiceWorker.stopAllWorkers');
    await page.reload();
    await expect.poll(() => listRequests().length).toBe(beforeUpgrade + 1);
    await expect(mate(page)).toBeVisible();
    await expect(preview(page)).toHaveCount(0);
    await expect(badge(page)).toBeHidden();
    await expect(stage(page)).toHaveAttribute('data-state', 'standing');
    pending.resolve();
    await expect(head(page)).toHaveText(`${titlePreview}🗂️미분류`);
    await page.reload();
    await expect(head(page)).toHaveText(`${titlePreview}🗂️미분류`);
    expect(listRequests()).toHaveLength(beforeUpgrade + 1);
    expect(
      mockApi.manageRequests.filter(({ path }) => /^\/api\/(links\/\d+|todos)/.test(path)),
    ).toEqual([]);
  } finally {
    pending.resolve();
    await cdp.detach();
  }
});

test('opens the info screen with a click or the dot with Space and restores mate focus', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [savedLink(1)], folders: [] });
  await signIn(context, extensionId);
  await page.goto(fixture);
  await expect(head(page)).toBeVisible();
  const tabCount = context.pages().length;
  const back = dialog(page).getByRole('button', { name: '뒤로' });
  await head(page).click();
  await expect(dialog(page)).toHaveAccessibleName('저장된 링크 정보');
  await expect(preview(page)).toBeHidden();
  await expect(preview(page)).toHaveAttribute('inert', '');
  await back.click();
  await expect(dialog(page)).toHaveAccessibleName('Link 1');
  await page.keyboard.press('Escape');
  await expect(mate(page)).toBeFocused();
  await expect(head(page)).toBeVisible();

  const background = await worker(context);
  await background.evaluate((values) => chrome.storage.sync.set(values), {
    [previewKeys.title]: false,
    [previewKeys.folder]: false,
  });
  await expect(preview(page)).toHaveAttribute('data-shape', 'dot');
  await page.keyboard.press('Tab');
  await expect(head(page)).toBeFocused();
  await expect(head(page)).toHaveCSS('outline-width', '3px');
  await expect(head(page)).toHaveCSS('outline-color', await themeColor(head(page), '--ring'));
  await page.keyboard.press('Space');
  await expect(dialog(page)).toHaveAccessibleName('저장된 링크 정보');
  expect(context.pages()).toHaveLength(tabCount);
  await expect(head(page)).not.toBeFocused();
});

test('keeps the info entry through the picker and keeps the ordinary mate entry at the menu', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [savedLink(1), savedLink(2, folder.id)],
    folders: [folder],
  });
  await signIn(context, extensionId);
  await page.goto(fixture);
  await head(page).click();
  await expect(dialog(page)).toHaveAccessibleName('유사한 링크가 2개 있어요.');
  await dialog(page)
    .getByRole('button', { name: /미분류/ })
    .click();
  await expect(dialog(page)).toHaveAccessibleName('저장된 링크 정보');
  await expect(dialog(page).getByRole('textbox', { name: '제목' })).toHaveValue('Link 1');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveAccessibleName('Link 1');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveAccessibleName('유사한 링크가 2개 있어요.');
  await page.keyboard.press('Escape');
  await expect(mate(page)).toBeFocused();

  await mate(page).click();
  await expect(dialog(page)).toHaveAccessibleName('유사한 링크가 2개 있어요.');
  await dialog(page)
    .getByRole('button', { name: /레시피/ })
    .click();
  await expect(dialog(page)).toHaveAccessibleName('Link 2');
});

test('hovers the head, lets the page scroll, and removes the preview from Tab in a small viewport', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [savedLink(1)], folders: [] });
  await signIn(context, extensionId);
  await page.goto(fixture);
  await head(page).hover();
  await expect(head(page)).toHaveCSS('background-color', await themeColor(head(page), '--accent'));
  await expect(head(page)).toHaveCSS('cursor', 'pointer');
  await page.mouse.wheel(0, 250);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(preview(page)).toHaveCSS('transition-duration', '0s');
  await page.setViewportSize({ width: 63, height: 63 });
  await expect(preview(page)).toBeHidden();
  await expect(preview(page)).toHaveAttribute('inert', '');
  await page.getByRole('textbox', { name: 'Text' }).focus();
  await page.keyboard.press('Tab');
  await expect(head(page)).not.toBeFocused();
});

test('preserves text contrast and a shadow-free surface across themes and accents', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [savedLink(1), savedLink(2, folder.id, savedTitle)],
    folders: [folder],
  });
  await signIn(context, extensionId);
  await page.goto(fixture);
  const background = await worker(context);
  for (const accent of ['gray', 'pink', 'blue']) {
    await background.evaluate(
      (accent) => chrome.storage.sync.set({ 'settings.mate.character': `a-${accent}` }),
      accent,
    );
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      const themed = page.locator(
        `[data-theme="${theme}"][data-accent="${accent}"] .saved-preview`,
      );
      await expect(themed).toBeVisible();
      await expect(themed).toHaveCSS('box-shadow', 'none');
      const ratios = await themed.evaluate((element) => {
        const luminance = (color: string) => {
          const [red, green, blue] = color.match(/[\d.]+/g)!.map((channel) => {
            const value = Number(channel) / 255;
            return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
        };
        const background = luminance(getComputedStyle(element).backgroundColor);
        return Array.from(
          element.querySelectorAll(
            '.saved-preview-title, .saved-preview-name, .saved-preview-more',
          ),
          (text) => {
            const foreground = luminance(getComputedStyle(text).color);
            return (
              (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05)
            );
          },
        );
      });
      expect(ratios).toHaveLength(3);
      for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5);
    }
  }
});
