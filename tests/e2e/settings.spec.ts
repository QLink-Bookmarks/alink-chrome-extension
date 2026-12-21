import type { Page } from '@playwright/test';
import { settingsKeys } from '../../src/features/settings/settings-keys';
import {
  dialog,
  expect,
  mate,
  mockOrigin,
  mockWeb,
  openPage,
  popupUrl,
  test,
  webOrigin,
  worker,
} from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

test.use({ trace: 'off' });

const optionsUrl = (id: string) => `chrome-extension://${id}/options.html`;
const radio = (page: Page, name: string) => page.getByRole('radio', { name });
const actionSwitch = (page: Page) => page.getByRole('switch', { name: '액션 자동 추가' });

test('opens the settings tab and navigates the two sections by hash at both layout widths', async ({
  page,
  extensionId,
  context,
}) => {
  await page.goto(optionsUrl(extensionId));
  await expect(page).toHaveTitle('메이트 설정');
  const sidebar = page.getByRole('complementary');
  await expect(sidebar.getByText('ArcaLinki', { exact: true })).toBeVisible();
  const navigation = page.getByRole('navigation', { name: '메이트 설정' });
  await expect(navigation.getByRole('link')).toHaveText(['메이트', '일반']);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('메이트');
  await expect(page.getByText('일상 브라우저 메이트')).toBeVisible();
  await expect(navigation.getByRole('link', { name: '메이트' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  const general = navigation.getByRole('link', { name: '일반' });
  await general.click();
  await expect(general).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveURL(`${optionsUrl(extensionId)}#general`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('일반');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['저장', '단축키', '계정']);
  await expect(page.locator('main header p')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('일반');

  for (const width of [769, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(navigation).toHaveCSS('flex-direction', width === 768 ? 'row' : 'column');
    await expect(sidebar).toHaveCSS('position', width === 768 ? 'static' : 'sticky');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.goto(`${optionsUrl(extensionId)}#account`);
  await expect(page).toHaveURL(`${optionsUrl(extensionId)}#general`);
  await expect(general).toHaveAttribute('aria-current', 'page');
  const legacy = await context.newPage();
  await legacy.goto(`${optionsUrl(extensionId)}#account`);
  await expect(legacy).toHaveURL(`${optionsUrl(extensionId)}#general`);
  await expect(legacy.getByRole('heading', { level: 1 })).toHaveText('일반');
  await expect(legacy.getByRole('region', { name: '계정' })).toBeVisible();
});

test('loads saved values after the skeletons without writing settings or renewing overdue auth', async ({
  page,
  extensionId,
  context,
  mockApi,
}) => {
  const options = `${optionsUrl(extensionId)}#general`;
  await page.goto(options);
  await expect(page.getByRole('status')).toHaveText('로그인되어 있지 않아요');
  const background = await worker(context);
  const values = { [settingsKeys.theme]: 'dark', [settingsKeys.generateAction]: true };
  await background.evaluate(async (values) => {
    await chrome.storage.sync.set(values);
    const now = Date.now.bind(Date);
    Date.now = () => now() + 61_000;
  }, values);

  const readPage = await context.newPage();
  await readPage.addInitScript((saveKey) => {
    const wait = new Promise<void>((resolve) => {
      window.addEventListener('release-settings', () => resolve(), { once: true });
    });
    chrome.storage.sync.get = new Proxy(chrome.storage.sync.get, {
      async apply(target, receiver, args) {
        if (args[0] === saveKey) await wait;
        return Reflect.apply(target, receiver, args);
      },
    });
  }, settingsKeys.generateAction);
  const priorRequests = mockApi.requests.length;
  await readPage.goto(options);
  await expect(radio(readPage, '다크')).toBeChecked();
  await expect(readPage.locator('.settings-card[aria-busy="true"]')).toBeVisible();
  await expect(actionSwitch(readPage)).toHaveCount(0);
  await readPage.evaluate(() => window.dispatchEvent(new Event('release-settings')));
  await expect(actionSwitch(readPage)).toBeChecked();
  await expect(readPage.getByRole('status')).toHaveText('로그인되어 있지 않아요');
  expect(await background.evaluate(() => chrome.storage.sync.get())).toEqual(values);
  expect(mockApi.requests.slice(priorRequests)).toEqual([]);
});

test('applies theme and accent live across open surfaces independently of the mate color', async ({
  page,
  context,
  extensionId,
}) => {
  const options = await context.newPage();
  const otherOptions = await context.newPage();
  const popup = await context.newPage();
  await (
    await worker(context)
  ).evaluate((key) => chrome.storage.sync.set({ [key]: 'linky-blue' }), settingsKeys.character);
  await openPage(page);
  await mate(page).click();
  await expect(dialog(page)).toBeVisible();
  await options.goto(`${optionsUrl(extensionId)}#general`);
  await otherOptions.goto(`${optionsUrl(extensionId)}#general`);
  await popup.goto(popupUrl(extensionId));
  const roots = [options, otherOptions, popup].map((tab) => tab.locator('html'));
  roots.push(dialog(page).locator('..'));

  await expect(radio(options, '시스템')).toBeChecked();
  for (const [theme, label] of [
    ['dark', '다크'],
    ['light', '라이트'],
  ] as const) {
    await options.getByText(label, { exact: true }).click();
    await expect(radio(otherOptions, label)).toBeChecked();
    for (const root of roots) {
      await expect(root).toHaveAttribute('data-theme', theme);
      await expect(root).toHaveAttribute('data-accent', 'gray');
    }
  }

  await options.getByText('시스템', { exact: true }).click();
  for (const colorScheme of ['dark', 'light'] as const) {
    for (const tab of [options, otherOptions, popup, page]) await tab.emulateMedia({ colorScheme });
    for (const root of roots) await expect(root).toHaveAttribute('data-theme', colorScheme);
  }
  const accents = (tab: Page) => tab.getByRole('radiogroup', { name: '강조색' });
  const gray = accents(options).getByRole('radio', { name: '회색' });
  await options.bringToFront();
  await expect(gray).toBeChecked();
  await gray.press('ArrowRight');
  const pink = accents(options).getByRole('radio', { name: '핑크' });
  await expect(pink).toBeFocused();
  await expect(pink).toBeChecked();
  await expect(accents(otherOptions).getByRole('radio', { name: '핑크' })).toBeChecked();
  for (const root of roots) await expect(root).toHaveAttribute('data-accent', 'pink');
  await expect(mate(page)).toHaveCSS('background-image', /linky-blue\/32\/atlas/);
  await expect(page.locator('[data-mate-rays]')).toHaveCSS('background-image', /hover-rays-blue/);
  const portrait = popup.locator('.popup-portrait');
  await expect(portrait).toHaveCSS('background-image', /linky-blue\/32\/atlas/);

  const blue = accents(options).getByRole('radio', { name: '블루' });
  await blue.press('Space');
  await expect(blue).toBeChecked();
  for (const root of roots) await expect(root).toHaveAttribute('data-accent', 'blue');

  await otherOptions.getByRole('link', { name: '메이트' }).click();
  await otherOptions
    .getByRole('radiogroup', { name: '메이트 색' })
    .getByRole('radio', { name: '분홍' })
    .locator('..')
    .click();
  await expect(mate(page)).toHaveCSS('background-image', /linky-pink\/32\/atlas/);
  await expect(page.locator('[data-mate-rays]')).toHaveCSS('background-image', /hover-rays-pink/);
  await expect(portrait).toHaveCSS('background-image', /linky-pink\/32\/atlas/);
  for (const root of roots) await expect(root).toHaveAttribute('data-accent', 'blue');
});

test('defaults an invalid theme and updates the action default live across open settings tabs', async ({
  page,
  context,
  extensionId,
}) => {
  const background = await worker(context);
  await background.evaluate(
    (key) => chrome.storage.sync.set({ [key]: 'sepia' }),
    settingsKeys.theme,
  );
  const other = await context.newPage();
  await page.goto(`${optionsUrl(extensionId)}#general`);
  await other.goto(`${optionsUrl(extensionId)}#general`);
  await expect(radio(page, '시스템')).toBeChecked();
  await expect(actionSwitch(page)).not.toBeChecked();
  await actionSwitch(page).click();
  await expect(actionSwitch(other)).toBeChecked();
  await expect
    .poll(() =>
      background.evaluate((key) => chrome.storage.sync.get(key), settingsKeys.generateAction),
    )
    .toEqual({ [settingsKeys.generateAction]: true });
  await actionSwitch(other).click();
  await expect(actionSwitch(page)).not.toBeChecked();
});

test('uses the saved theme from the first popup paint', async ({ page, context, extensionId }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await (
    await worker(context)
  ).evaluate((key) => chrome.storage.sync.set({ [key]: 'light' }), settingsKeys.theme);
  await page.addInitScript(() => {
    function readVisibleTheme() {
      const root = document.documentElement;
      if (!root?.dataset.theme || root.style.opacity === '0') {
        requestAnimationFrame(readVisibleTheme);
        return;
      }
      root.dataset.firstVisibleTheme = root.dataset.theme;
    }
    requestAnimationFrame(readVisibleTheme);
  });
  await page.goto(popupUrl(extensionId));
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('html')).toHaveAttribute('data-first-visible-theme', 'light');
});

test('rolls a failed write back quietly and preserves the previous theme in other tabs', async ({
  page,
  context,
  extensionId,
}) => {
  await page.addInitScript(() => {
    chrome.storage.sync.set = () =>
      new Promise<void>((_, reject) => {
        window.addEventListener('reject-setting', () => reject(new Error('Write failed')), {
          once: true,
        });
      });
  });
  const other = await context.newPage();
  await other.emulateMedia({ colorScheme: 'light' });
  await other.goto(popupUrl(extensionId));
  await page.goto(`${optionsUrl(extensionId)}#general`);
  await page.getByText('다크', { exact: true }).click();
  await expect(radio(page, '다크')).toBeChecked();
  await expect(other.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.evaluate(() => window.dispatchEvent(new Event('reject-setting')));
  await expect(radio(page, '시스템')).toBeChecked();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(other.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('shows the registered keycaps, supports unassigned commands and opens Chrome shortcuts', async ({
  page,
  context,
  extensionId,
}) => {
  await page.goto(`${optionsUrl(extensionId)}#general`);
  const commands = await page.evaluate(() => chrome.commands.getAll());
  for (const { name, description, shortcut } of commands) {
    if (!description || name === '_execute_action') continue;
    const row = page.locator('.settings-row').filter({ hasText: description });
    if (shortcut) {
      await expect(row.getByRole('img', { name: /Alt\+Shift\+[SLF]/ })).toBeVisible();
      expect(
        (await row.locator('kbd').allTextContents()).join(shortcut.includes('+') ? '+' : ''),
      ).toBe(shortcut);
    } else {
      await expect(row.getByText('없음')).toBeVisible();
    }
  }

  await page.evaluate((commands) => {
    chrome.commands.getAll = async () =>
      commands.map((command) => {
        if (command.name === 'save-page') return { ...command, shortcut: '⌘⇧T' };
        if (command.name === 'save-link-under-cursor')
          return { ...command, shortcut: 'Alt+Shift+U' };
        return { ...command, shortcut: '' };
      });
    document.dispatchEvent(new Event('visibilitychange'));
  }, commands);
  await expect(page.getByRole('img', { name: 'Command+Shift+T' }).locator('kbd')).toHaveText([
    '⌘',
    '⇧',
    'T',
  ]);
  await expect(page.getByRole('img', { name: 'Alt+Shift+U' }).locator('kbd')).toHaveText([
    'Alt',
    'Shift',
    'U',
  ]);
  await expect(page.getByText('없음', { exact: true })).toBeVisible();

  const [shortcuts] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('button', { name: '단축키 바꾸기' }).click(),
  ]);
  await expect(shortcuts).toHaveURL('chrome://extensions/shortcuts');
});

test('shows only account status and opens the appropriate ArcaLinki tab', async ({
  page,
  context,
  extensionId,
}) => {
  await mockWeb(context);
  await page.goto(`${optionsUrl(extensionId)}#general`);
  const account = page.getByRole('region', { name: '계정' });
  await expect(account.getByRole('status')).toHaveText('로그인되어 있지 않아요');
  await expect(account.getByRole('button')).toHaveText('ArcaLinki 로그인');
  const [loginPage] = await Promise.all([
    context.waitForEvent('page'),
    account.getByRole('button', { name: 'ArcaLinki 로그인' }).click(),
  ]);
  await expect(loginPage).toHaveURL(`${webOrigin}/login`);
  await loginPage.goto(`${mockOrigin}/fixture/login`);
  await loginPage.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await loginPage.evaluate(() => chrome.runtime.sendMessage({ type: 'dev/auth-refresh' }));
  await expect(account.getByRole('status')).toHaveText('로그인되어 있어요');
  await expect(account).toHaveText('계정로그인되어 있어요ArcaLinki 열기로그아웃로그아웃');
  const [web] = await Promise.all([
    context.waitForEvent('page'),
    account.getByRole('button', { name: 'ArcaLinki 열기' }).click(),
  ]);
  await expect(web).toHaveURL(`${webOrigin}/`);
});

test.describe('while the account is being checked', () => {
  test.use({ initialRefresh: { behavior: 'disconnect' } });

  test('shows the checking state without account actions', async ({ page, extensionId }) => {
    await page.goto(`${optionsUrl(extensionId)}#general`);
    const account = page.getByRole('region', { name: '계정' });
    await expect(account.getByRole('status')).toHaveText('로그인 상태를 확인하고 있어요');
    await expect(account.getByRole('button')).toHaveCount(0);
  });
});

test('navigates the general settings by keyboard and draws outline focus only for keyboard use', async ({
  page,
  extensionId,
}) => {
  await page.goto(optionsUrl(extensionId));
  const general = page.getByRole('link', { name: '일반' });
  await expect(general).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(general).toBeFocused();
  await expect(general).toHaveCSS('outline-width', '2px');
  await expect(general).toHaveCSS('outline-offset', '2px');
  await expect(general).toHaveCSS('box-shadow', 'none');
  await page.keyboard.press('Enter');
  await expect(radio(page, '시스템')).toBeChecked();
  await page.keyboard.press('Tab');
  await expect(radio(page, '시스템')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(radio(page, '라이트')).toBeChecked();
  await expect(radio(page, '라이트').locator('xpath=following-sibling::span')).toHaveCSS(
    'outline-width',
    '2px',
  );
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('radiogroup', { name: '강조색' }).getByRole('radio', { name: '회색' }),
  ).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(actionSwitch(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(actionSwitch(page)).toBeChecked();
  await page.keyboard.press('Tab');
  const shortcutButton = page.getByRole('button', { name: '단축키 바꾸기' });
  await expect(shortcutButton).toBeFocused();
  await expect(shortcutButton).toHaveCSS('box-shadow', 'none');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'ArcaLinki 로그인' })).toBeFocused();
  await page.getByRole('link', { name: '메이트' }).click();
  await general.click();
  await actionSwitch(page).click();
  await expect(actionSwitch(page)).toHaveCSS('outline-style', 'none');
});

function luminance(rgb: string) {
  const [red, green, blue] = (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map((part) => {
    const channel = Number(part) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

function contrast(first: string, second: string) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test('keeps controls and sidebar icons legible without shadows across themes and accents', async ({
  page,
  extensionId,
  context,
}) => {
  await page.goto(`${optionsUrl(extensionId)}#general`);
  const background = await worker(context);
  for (const theme of ['dark', 'light'] as const) {
    await page.getByText(theme === 'dark' ? '다크' : '라이트', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const accent of ['gray', 'pink', 'blue'] as const) {
      await background.evaluate(({ key, accent }) => chrome.storage.sync.set({ [key]: accent }), {
        key: settingsKeys.accent,
        accent,
      });
      await expect(page.locator('html')).toHaveAttribute('data-accent', accent);
      const tiles = await page.locator('.settings-sidebar-icon').evaluateAll((elements) =>
        elements.map((tile) => {
          const style = getComputedStyle(tile);
          return { glyph: style.color, tile: style.backgroundColor };
        }),
      );
      expect(new Set(tiles.map(({ tile }) => tile)).size).toBe(2);
      for (const { glyph, tile } of tiles) expect(contrast(glyph, tile)).toBeGreaterThanOrEqual(3);
      const toggle = actionSwitch(page);
      await expect(toggle).not.toBeChecked();
      const colors = () =>
        toggle.evaluate((button) => {
          const track = getComputedStyle(button);
          const thumb = getComputedStyle(button.firstElementChild!);
          const card = getComputedStyle(button.closest('.settings-card')!);
          return {
            edge: track.borderTopColor,
            track: track.backgroundColor,
            thumb: thumb.backgroundColor,
            thumbEdge: thumb.borderTopColor,
            card: card.backgroundColor,
          };
        });
      const off = await colors();
      expect(contrast(off.edge, off.card)).toBeGreaterThanOrEqual(3);
      expect(contrast(off.thumbEdge, off.thumb)).toBeGreaterThanOrEqual(3);
      expect(contrast(off.thumbEdge, off.track)).toBeGreaterThanOrEqual(3);
      await toggle.click();
      const on = await colors();
      expect(contrast(on.track, on.card)).toBeGreaterThanOrEqual(3);
      expect(contrast(on.thumb, on.track)).toBeGreaterThanOrEqual(3);
      await toggle.click();
      const active = page.getByRole('radiogroup', { name: '테마' }).locator('input:checked + span');
      const selection = await active.evaluate((element) => ({
        edge: getComputedStyle(element).borderTopColor,
        track: getComputedStyle(element.closest('[role="radiogroup"]')!).backgroundColor,
      }));
      expect(contrast(selection.edge, selection.track)).toBeGreaterThanOrEqual(3);
      for (const surface of [
        page.locator('.settings-sidebar'),
        page.locator('.settings-card').first(),
        toggle,
        active,
      ]) {
        await expect(surface).toBeVisible();
        await expect(surface).toHaveCSS('box-shadow', 'none');
      }
    }
  }
});
