import type { BrowserContext, Page } from '@playwright/test';
import { previewKeys } from '../../src/features/preview/preview-settings';
import { settingsKeys } from '../../src/features/settings/settings-keys';
import {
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

const fixture = `${mockOrigin}/fixture/page/settings-mate`;
const options = (id: string) => `chrome-extension://${id}/options.html#mate`;
const radioGroup = (page: Page, name: string) =>
  page.getByRole('radiogroup', { name, exact: true });
const figure = (page: Page) => page.locator('.settings-mate-stage');
const player = (page: Page) => figure(page).locator('.settings-stage-player');
const body = (page: Page) => figure(page).getByRole('button');
const badge = (page: Page) => figure(page).locator('.settings-stage-head');
const play = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function choose(page: Page, group: string, name: string) {
  await radioGroup(page, group).getByRole('radio', { name, exact: true }).locator('..').click();
}

async function writeSettings(context: BrowserContext, values: Record<string, unknown>) {
  await (await worker(context)).evaluate((next) => chrome.storage.sync.set(next), values);
}

function contrast(foreground: string, ...backgrounds: string[]) {
  const channels = (color: string) => color.match(/[\d.]+/g)!.map(Number);
  const background = backgrounds
    .map(channels)
    .reduce((below, above) =>
      below
        .slice(0, 3)
        .map((channel, index) => channel * (1 - (above[3] ?? 1)) + above[index]! * (above[3] ?? 1)),
    );
  const luminance = (rgb: number[]) =>
    rgb
      .slice(0, 3)
      .map((channel) => channel / 255)
      .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
      .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index]!, 0);
  const values = [luminance(channels(foreground)), luminance(background)];
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
}

test.use({ trace: 'off' });

test('shows loading before restoring settings and defaults invalid saved values without writing', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const invalid = {
    [settingsKeys.character]: 'unknown',
    [settingsKeys.size]: 48,
    [settingsKeys.display]: 'unknown',
    [settingsKeys.hiddenSites]: ['http://invalid.test'],
  };
  await writeSettings(context, invalid);
  await page.addInitScript(({ theme, enabled }) => {
    const wait = new Promise<void>((resolve) =>
      window.addEventListener('release-settings', () => resolve(), { once: true }),
    );
    chrome.storage.sync.get = new Proxy(chrome.storage.sync.get, {
      async apply(target, receiver, args) {
        if (args[0] !== theme && args[0] !== enabled) await wait;
        return Reflect.apply(target, receiver, args);
      },
    });
  }, settingsKeys);
  const requests = mockApi.requests.length;
  await page.goto(options(extensionId));
  await expect(figure(page)).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('[aria-busy="true"] .settings-skeleton')).toHaveCount(7);
  await expect(play(page, '저장 중')).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new Event('release-settings')));
  await expect(
    radioGroup(page, '메이트 고르기').getByRole('radio', { name: '미니' }),
  ).toBeChecked();
  await expect(radioGroup(page, '메이트 크기').getByRole('radio', { name: '작게' })).toBeChecked();
  await expect(radioGroup(page, '표시 방식').getByRole('radio', { name: '항상' })).toBeChecked();
  await expect(page.getByText('숨긴 사이트가 없어요')).toBeVisible();
  await expect(figure(page)).toHaveAttribute('aria-busy', 'false');
  expect(await (await worker(context)).evaluate(() => chrome.storage.sync.get())).toEqual(invalid);
  expect(mockApi.requests.slice(requests)).toEqual([]);
});

test('plays and interrupts the real poses without changing storage or another tab', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const web = await context.newPage();
  const auth = await context.newPage();
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await expect(auth.getByRole('status')).toHaveText('로그인 안 됨');
  await auth.close();
  await web.goto(fixture);
  await expect(mate(web)).toBeVisible();
  const originalMate = await mate(web).boundingBox();
  const service = await worker(context);
  const before = await service.evaluate(async () => ({
    sync: await chrome.storage.sync.get(),
    position: await chrome.storage.local.get('mate.position'),
  }));
  const prior = mockApi.requests.length;
  await page.clock.install();
  await page.goto(options(extensionId));
  await page.bringToFront();
  await expect(player(page)).toHaveAttribute('data-state', 'standing');
  const bounds = (await body(page).boundingBox())!;
  expect(bounds.width).toBe(32);
  expect(bounds.y + bounds.height).toBe(
    (await figure(page).locator('.settings-stage-floor').boundingBox())!.y,
  );
  await expect(figure(page).locator(':not(.sr-only).settings-stage-size')).toHaveText(
    '32px · 실제 크기',
  );
  await expect(figure(page)).toHaveText('32px · 실제 크기서 있기');

  await page.getByRole('link', { name: '일반' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('switch', { name: '메이트', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(body(page)).toBeFocused();
  await expect(player(page)).toHaveAttribute('data-state', 'hover');
  await expect(badge(page)).toHaveAttribute('data-image', 'hover-rays');
  await page.keyboard.press('Enter');
  await expect(player(page)).toHaveAttribute('data-state', 'active');
  await page.clock.runFor(500);
  await expect(player(page)).toHaveAttribute('data-state', 'standing');

  await body(page).hover();
  await expect(body(page)).toHaveCSS('cursor', 'pointer');
  await expect(player(page)).toHaveAttribute('data-state', 'hover');
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 74, bounds.y - 30);
  await expect(player(page)).toHaveAttribute('data-state', 'dragging');
  await expect(body(page)).toHaveCSS('cursor', 'grabbing');
  expect((await body(page).boundingBox())!.x).toBeGreaterThan(bounds.x);
  await page.mouse.up();
  await expect.poll(() => body(page).boundingBox()).toEqual(bounds);
  await body(page).click();
  await expect(player(page)).toHaveAttribute('data-state', 'active');
  await page.clock.runFor(500);
  await expect(player(page)).toHaveAttribute('data-state', 'standing');

  for (const [label, pose, image, duration] of [
    ['저장 중', 'saving', 'saving-chain', 1280],
    ['저장 성공', 'archive_success', 'folder-check', 2240],
    ['오류', 'error', 'error', 600],
    ['잠들기', 'sleep', '', 2860],
  ] as const) {
    await play(page, label).click();
    await expect(play(page, label)).toHaveAttribute('aria-pressed', 'true');
    await expect(figure(page).locator('[aria-live]')).toHaveText(`${label} 재생 중`);
    await expect(player(page)).toHaveAttribute('data-state', pose);
    await expect(badge(page)).toHaveAttribute('data-image', image);
    await expect(play(page, label === '오류' ? '저장 중' : '오류')).toBeDisabled();
    if (label === '저장 성공') {
      await page.clock.runFor(740);
      await expect(player(page)).toHaveAttribute('data-state', 'archived_folder');
      await page.clock.runFor(duration - 740);
    } else await page.clock.runFor(duration + 1);
    await expect(player(page)).toHaveAttribute('data-state', 'standing');
    await expect(figure(page).locator('[aria-live]')).toHaveText('서 있기');
  }

  await play(page, '저장됨').click();
  const sample = figure(page).locator('.saved-preview');
  await expect(sample).toBeVisible();
  await expect(sample).toHaveAttribute('inert', '');
  await expect(sample).toContainText('레시피');
  const target = (await sample.boundingBox())!;
  await page.mouse.click(target.x + 4, target.y + 4);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.clock.runFor(3000);
  await expect(sample).toHaveCount(0);
  await play(page, '저장 중').click();
  await body(page).hover();
  await expect(player(page)).toHaveAttribute('data-state', 'hover');
  await expect(play(page, '저장 중')).toHaveAttribute('aria-pressed', 'false');
  expect(
    await service.evaluate(async () => ({
      sync: await chrome.storage.sync.get(),
      position: await chrome.storage.local.get('mate.position'),
    })),
  ).toEqual(before);
  expect(await mate(web).boundingBox()).toEqual(originalMate);
  await expect(stage(web)).toHaveAttribute('data-state', 'standing');
  expect(mockApi.requests.slice(prior)).toEqual([]);
});

test('selects mates, colors and sizes by mouse and keyboard across already open surfaces', async ({
  page,
  context,
  extensionId,
}) => {
  const tabs = await Promise.all([context.newPage(), context.newPage()]);
  const popup = await context.newPage();
  const otherSettings = await context.newPage();
  for (const tab of tabs) {
    await tab.goto(fixture);
    await expect(mate(tab)).toBeVisible();
  }
  await popup.goto(popupUrl(extensionId));
  await otherSettings.goto(options(extensionId));
  await page.goto(options(extensionId));
  await page.bringToFront();
  const picker = radioGroup(page, '메이트 고르기');
  const chips = radioGroup(page, '메이트 색');
  const sizes = radioGroup(page, '메이트 크기');
  const radios = picker.getByRole('radio');
  await expect(radios).toHaveCount(7);
  for (const [index, name] of ['미니', '주니', '링키', '비티', '부키', '호기', '없음'].entries()) {
    await expect(radios.nth(index)).toHaveAccessibleName(name);
  }
  await expect(picker.getByRole('radio', { name: '미니' })).toBeChecked();
  await expect(chips).toHaveCount(0);
  await expect(picker).toHaveCSS('grid-template-rows', '76px 76px');
  await expect(picker.getByRole('radio', { name: '없음' }).locator('..')).toHaveCSS(
    'height',
    '160px',
  );
  await choose(page, '메이트 고르기', '링키');
  await expect(body(page)).toHaveAccessibleName('링키');
  await page.getByRole('link', { name: '일반' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('switch', { name: '메이트', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(body(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(chips.getByRole('radio', { name: '분홍' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(chips.getByRole('radio', { name: '파랑' })).toBeChecked();
  await expect(chips.getByRole('radio', { name: '파랑' })).toBeFocused();
  await expect(
    chips.getByRole('radio', { name: '파랑' }).locator('xpath=following-sibling::span'),
  ).toHaveCSS('outline-width', '2px');
  await picker.getByRole('radio', { name: '링키' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(picker.getByRole('radio', { name: '비티' })).toBeChecked();
  await page.keyboard.press('ArrowRight');
  const book = picker.getByRole('radio', { name: '부키' });
  await expect(book).toBeChecked();
  const tile = book.locator('xpath=following-sibling::div');
  await expect(tile).toHaveCSS('outline-style', 'dashed');
  await expect(tile).toHaveCSS('border-top-width', '2px');
  await expect(tile.locator('svg')).toBeVisible();
  await sizes.getByRole('radio', { name: '작게' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(sizes.getByRole('radio', { name: '크게' })).toBeChecked();
  await expect(body(page)).toHaveCSS('background-image', /booky-blue\/64\/atlas/);
  await expect(body(otherSettings)).toHaveCSS('background-image', /booky-blue\/64\/atlas/);
  for (const tab of tabs)
    await expect(mate(tab)).toHaveCSS('background-image', /booky-blue\/64\/atlas/);
  await expect(popup.locator('.popup-portrait')).toHaveCSS(
    'background-image',
    /booky-blue\/32\/atlas/,
  );
  for (const tab of [page, otherSettings, popup])
    await expect(tab.locator('html')).toHaveAttribute('data-accent', 'gray');
  await mate(tabs[0]!).click();
  await expect(tabs[0]!.getByRole('dialog').locator('..')).toHaveAttribute('data-accent', 'gray');

  for (const name of ['주니', '미니', '없음']) {
    await choose(page, '메이트 고르기', name);
    await expect(chips).toHaveCount(0);
  }
  await expect(sizes).toHaveCount(0);
  await expect(play(page, '잠들기')).toHaveCount(0);
  await expect(body(page).locator('.mate-circle')).toHaveCSS('width', '16px');
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'gray');
  for (const tab of tabs) await expect(mate(tab).locator('.mate-circle')).toBeVisible();
  await expect(popup.locator('.popup-portrait .mate-circle')).toBeVisible();
  await choose(page, '메이트 고르기', '호기');
  await expect(chips.getByRole('radio', { name: '분홍' })).toBeChecked();
  await expect(sizes.getByRole('radio', { name: '크게' })).toBeChecked();
  await expect(play(page, '잠들기')).toBeVisible();
});

test('switches display mode, restores just one host and scrolls long hidden-site lists', async ({
  page,
  context,
  extensionId,
}) => {
  const web = await context.newPage();
  await web.goto(fixture);
  await expect(mate(web)).toBeVisible();
  const longHost = `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.test`;
  const hosts = [
    longHost,
    ...Array.from({ length: 7 }, (_, index) => `example${index}.test`),
    new URL(fixture).hostname,
  ];
  await writeSettings(context, { [settingsKeys.hiddenSites]: hosts });
  await page.goto(options(extensionId));
  const display = radioGroup(page, '표시 방식');
  const list = page.getByRole('region', { name: '숨긴 사이트' }).getByRole('list');
  await expect(list.getByRole('listitem').locator('span')).toHaveText(hosts);
  await expect(list).toHaveCSS('height', '320px');
  await expect(list.getByText(longHost)).toHaveCSS('text-overflow', 'ellipsis');
  await expect(mate(web)).toHaveCount(0);
  await display.getByRole('radio', { name: '항상' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(display.getByRole('radio', { name: '부를 때만' })).toBeChecked();
  await expect(page.getByText('단축키, 툴바, 우클릭으로 부르면 나타나요')).toBeVisible();
  await list.getByRole('button', { name: `${hosts.at(-1)} 다시 보이기` }).dblclick();
  await expect(list.getByRole('listitem').locator('span')).toHaveText(hosts.slice(0, -1));
  await expect(mate(web)).toHaveCount(0);
  await choose(page, '표시 방식', '항상');
  await expect(mate(web)).toBeVisible();
  await choose(page, '표시 방식', '부를 때만');
  await expect(mate(web)).toHaveCount(0);
  await writeSettings(context, { [settingsKeys.hiddenSites]: [] });
  await expect(page.getByText('숨긴 사이트가 없어요')).toBeVisible();
});

test('updates saved previews in every tab and honors folder modes and legacy values', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const date = '2026-01-01T00:00:00Z';
  const link = {
    id: 1,
    url: fixture,
    folderId: 2,
    folderName: '레시피',
    folderEmoji: '🍳',
    createdAt: date,
    title: '저장한 링크',
    actionCounts: { open: 1 },
  };
  mockApi.indexDatasets.set('A', {
    folders: [{ id: 2, name: '레시피', emoji: '🍳', isShared: false }],
    links: [
      {
        ...link,
        detail: { ...link, memo: '저장한 메모', actions: [{ id: 1, title: '저장한 액션' }] },
      },
    ],
  });
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login?account=A`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.getByRole('button', { name: '지금 갱신' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  await auth.close();
  await writeSettings(context, { [previewKeys.folder]: false });
  const tabs = [await context.newPage(), await context.newPage()];
  for (const tab of tabs) await tab.goto(fixture);
  await page.goto(options(extensionId));
  const folderControls = radioGroup(page, '폴더');
  const visible = page.getByRole('switch', { name: '저장 상태 미리보기' });
  const title = page.getByRole('switch', { name: '링크 제목' });
  const preview = (tab: Page) => tab.locator('.saved-preview');
  const name = (tab: Page) => preview(tab).locator('.saved-preview-name');
  await expect(folderControls.getByRole('radio', { name: '끄기' })).toBeChecked();
  for (const tab of tabs) {
    await expect(preview(tab)).toBeVisible();
    await expect(name(tab)).toHaveCount(0);
  }
  await choose(page, '폴더', '마우스를 올렸을 때만');
  for (const tab of tabs) {
    await tab.bringToFront();
    await expect(name(tab)).toHaveCount(0);
    await preview(tab).hover();
    await expect(name(tab)).toHaveText('레시피');
    await tab.mouse.move(0, 0);
    await expect(name(tab)).toHaveCount(0);
    await tab.getByRole('textbox', { name: 'Text' }).focus();
    await tab.keyboard.press('Tab');
    await expect(mate(tab)).toBeFocused();
    await tab.keyboard.press('Tab');
    await expect(preview(tab).getByRole('button')).toBeFocused();
    await expect(name(tab)).toHaveText('레시피');
  }
  await choose(page, '폴더', '끄기');
  for (const tab of tabs) await expect(name(tab)).toHaveCount(0);
  await choose(page, '폴더', '항상');
  for (const tab of tabs) await expect(name(tab)).toHaveText('레시피');
  await title.click();
  for (const tab of tabs) await expect(preview(tab).locator('.saved-preview-title')).toHaveCount(0);
  await page.getByRole('switch', { name: '액션' }).click();
  for (const tab of tabs)
    await expect(preview(tab).locator('.saved-preview-summary')).toBeVisible();
  await choose(page, '액션 표시', '제목 표시');
  for (const tab of tabs) await expect(preview(tab).getByText('저장한 액션')).toBeVisible();
  await choose(page, '액션 표시', '전체 표시');
  for (const tab of tabs) await expect(preview(tab).getByText('저장한 액션')).toBeVisible();
  await page.getByRole('switch', { name: '메모', exact: true }).click();
  await expect(
    radioGroup(page, '메모 표시').getByRole('radio', { name: '미리보기' }),
  ).toBeChecked();
  await choose(page, '메모 표시', '전체 보기');
  for (const tab of tabs)
    await expect(preview(tab).locator('.saved-preview-memo')).toHaveAttribute('data-full', 'true');

  await visible.click();
  await expect(title).toHaveCount(0);
  for (const tab of tabs) await expect(preview(tab)).toHaveCount(0);
  await play(page, '저장됨').click();
  await expect(figure(page).locator('.saved-preview')).toHaveCount(0);
  await visible.click();
  await expect(title).not.toBeChecked();
  await expect(folderControls.getByRole('radio', { name: '항상' })).toBeChecked();
  await expect(
    radioGroup(page, '액션 표시').getByRole('radio', { name: '전체 표시' }),
  ).toBeChecked();
  await expect(
    radioGroup(page, '메모 표시').getByRole('radio', { name: '전체 보기' }),
  ).toBeChecked();
  for (const tab of tabs)
    await expect(preview(tab).locator('.saved-preview-memo')).toHaveText('저장한 메모');
});

test('quietly rolls back a failed mate setting in the current tab', async ({
  page,
  context,
  extensionId,
}) => {
  const web = await context.newPage();
  await web.goto(fixture);
  await page.addInitScript(() => {
    chrome.storage.sync.set = () =>
      new Promise<void>((_, reject) =>
        window.addEventListener('reject-setting', () => reject(new Error('Write failed')), {
          once: true,
        }),
      );
  });
  await page.goto(options(extensionId));
  await choose(page, '메이트 크기', '크게');
  await expect(body(page)).toHaveCSS('width', '64px');
  await expect(mate(web)).toHaveCSS('width', '32px');
  await page.evaluate(() => window.dispatchEvent(new Event('reject-setting')));
  await expect(body(page)).toHaveCSS('width', '32px');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('keeps both layout widths usable and previews still poses in reduced motion', async ({
  page,
  context,
  extensionId,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.goto(options(extensionId));
  await expect(page.getByText('움직임 줄이기가 켜져 있어 마지막 모습만 보여요')).toBeVisible();
  await play(page, '저장 성공').click();
  await expect(player(page)).toHaveAttribute('data-state', 'archived_folder');
  await page.clock.runFor(1500);
  await expect(player(page)).toHaveAttribute('data-state', 'standing');
  for (const width of [769, 768]) {
    await page.setViewportSize({ width, height: 800 });
    const stageBounds = (await figure(page).boundingBox())!;
    const picker = (await radioGroup(page, '메이트 고르기').boundingBox())!;
    if (width === 769) expect(picker.x).toBeGreaterThan(stageBounds.x + stageBounds.width);
    else expect(picker.y).toBeGreaterThan(stageBounds.y + stageBounds.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  for (const theme of ['light', 'dark']) {
    for (const accent of ['gray', 'pink', 'blue']) {
      await writeSettings(context, {
        [settingsKeys.theme]: theme,
        [settingsKeys.accent]: accent,
        [settingsKeys.character]: `linky-${accent}`,
      });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('html')).toHaveAttribute('data-accent', accent);
      const selected = page.locator('.settings-mate-tile input:checked + div');
      await expect(selected).toHaveCSS('border-top-color', await themeColor(selected, '--ring'));
      const paints = await figure(page).evaluate((element) => {
        const chip = element.querySelector<HTMLElement>('.settings-stage-colors')!;
        return {
          page: getComputedStyle(document.documentElement).backgroundColor,
          stage: getComputedStyle(element).backgroundColor,
          palette: getComputedStyle(chip).backgroundColor,
          selected: getComputedStyle(chip.querySelector('input:checked + span')!).borderTopColor,
          rims: Array.from(
            chip.querySelectorAll('[data-color]'),
            (swatch) => getComputedStyle(swatch, '::before').borderTopColor,
          ),
        };
      });
      for (const swatch of [...paints.rims, paints.selected]) {
        expect(contrast(swatch, paints.page, paints.stage, paints.palette)).toBeGreaterThanOrEqual(
          3,
        );
      }
      const selectedPaints = await selected.evaluate((tile) => {
        const style = getComputedStyle(tile);
        return { edge: style.borderTopColor, fill: style.backgroundColor };
      });
      expect(
        contrast(selectedPaints.edge, paints.page, selectedPaints.fill),
      ).toBeGreaterThanOrEqual(3);
      for (const surface of [
        figure(page),
        selected,
        page.locator('.settings-stage-colors'),
        page.locator('.settings-card').first(),
      ]) {
        await expect(surface).toBeVisible();
        await expect(surface).toHaveCSS('box-shadow', 'none');
      }
    }
  }
  await choose(page, '메이트 고르기', '없음');
  const dot = body(page).locator('.mate-circle');
  for (const [label, color, duration] of [
    ['저장 중', 'saving', 1280],
    ['저장 성공', 'saved', 1500],
    ['저장됨', 'saved', 3000],
    ['오류', 'error', 600],
  ] as const) {
    await play(page, label).click();
    await expect(dot).toHaveAttribute('data-dot', color);
    await page.clock.runFor(duration);
    await expect(dot).not.toHaveAttribute('data-dot');
  }
});
