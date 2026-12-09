import type { BrowserContext, Locator, Page } from '@playwright/test';
import type { MatePosition } from '../../src/features/mate/position';
import { settingsKeys } from '../../src/features/settings/settings-keys';
import {
  checking,
  dialog,
  expect,
  login,
  mate,
  mockOrigin,
  stage,
  test,
  themeColor,
  worker,
} from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

test.use({ trace: 'off' });

const fixture = `${mockOrigin}/fixture/page/option-rail`;
const otherHost = fixture.replace('localhost', '127.0.0.1');
const names = ['링크 검색', '메이트 설정', '이 사이트에서 숨기기', '닫기'];
const rail = (page: Page) => dialog(page).locator('.option-rail');
const search = (page: Page) => rail(page).getByRole('button', { name: names[0] });
const settings = (page: Page) => rail(page).getByRole('button', { name: names[1] });
const hide = (page: Page) => rail(page).getByRole('button', { name: names[2] });
const savedPreview = (page: Page) => page.locator('.saved-preview');

async function visit(page: Page, url = fixture) {
  await page.goto(url);
  await expect(mate(page)).toHaveAttribute('aria-haspopup', 'dialog');
}

async function signIn(context: BrowserContext, extensionId: string) {
  const auth = await context.newPage();
  const authUrl = `chrome-extension://${extensionId}/dev-auth.html`;
  await auth.goto(authUrl);
  await expect(auth.getByRole('status')).toHaveText('로그인 안 됨');
  await auth.goto(`${mockOrigin}/fixture/login`);
  await auth.goto(authUrl);
  await auth.getByRole('button', { name: '지금 갱신' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  await auth.close();
}

async function position(context: BrowserContext, edge: MatePosition['edge'], size = 32) {
  await (
    await worker(context)
  ).evaluate(
    async ({ edge, size }) => {
      await chrome.storage.local.set({ 'mate.position': { edge, anchor: 'start', px: 330, v: 1 } });
      await chrome.storage.sync.set({ 'settings.mate.size': size });
    },
    { edge, size },
  );
}

async function checkRailGap(page: Page, side: string) {
  await expect(rail(page)).toHaveAttribute('data-side', side);
  await expect(rail(page)).toBeInViewport({ ratio: 1 });
  await expect
    .poll(async () => {
      const capsule = (await rail(page).boundingBox())!;
      const bubble = (await dialog(page).boundingBox())!;
      if (side === 'left') return bubble.x - capsule.x - capsule.width;
      if (side === 'right') return capsule.x - bubble.x - bubble.width;
      if (side === 'top') return bubble.y - capsule.y - capsule.height;
      return capsule.y - bubble.y - bubble.height;
    })
    .toBeCloseTo(8);
}

async function checkDisjoint(rail: Locator, panel: Locator) {
  const a = (await rail.boundingBox())!;
  const b = await panel.boundingBox();
  if (b) {
    expect(
      a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y + a.height <= b.y ||
        b.y + b.height <= a.y,
    ).toBe(true);
  }
}

test('places the capsule beside each mate edge and follows the dialog through resize and search', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(context, extensionId);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 950, height: 760 });
  for (const size of [32, 64]) {
    for (const [edge, side] of [
      ['left', 'right'],
      ['right', 'left'],
      ['top', 'left'],
      ['bottom', 'left'],
    ] as const) {
      await position(context, edge, size);
      await visit(page);
      await mate(page).click();
      await expect(dialog(page)).toHaveCSS('width', '320px');
      await expect(dialog(page)).toHaveAttribute('data-side', edge);
      await checkRailGap(page, side);
      await checkDisjoint(rail(page), stage(page));
      await checkDisjoint(rail(page), dialog(page).locator('.mate-bubble-tail'));
      await expect(rail(page)).toHaveCSS('width', '40px');
      await expect(rail(page).locator('.option-rail-divider')).toHaveCSS('height', '1px');
      for (const [index, name] of names.entries()) {
        await expect(rail(page).getByRole('button').nth(index)).toHaveAccessibleName(name);
      }
      await page.keyboard.press('Escape');
      await expect(rail(page)).toHaveCount(0);
    }
  }

  await position(context, 'right');
  await visit(page);
  await mate(page).click();
  const initial = await dialog(page).boundingBox();
  await dialog(page)
    .getByRole('button', { name: /메모·액션/ })
    .click();
  expect((await dialog(page).boundingBox())!.height).toBeGreaterThan(initial!.height);
  await checkRailGap(page, 'left');
  await page.setViewportSize({ width: 420, height: 760 });
  await checkRailGap(page, 'top');
  await expect(rail(page)).toHaveCSS('height', '40px');
  await checkDisjoint(rail(page), stage(page));
  await search(page).click();
  await expect(search(page)).toHaveAttribute('aria-pressed', 'true');
  await checkRailGap(page, 'top');
  await search(page).click();
  await expect(search(page)).toBeFocused();
  await checkRailGap(page, 'top');
});

test('shows hover and focus labels without sending rail input to the site', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(context, extensionId);
  await visit(page);
  await mate(page).click();
  await page.evaluate(() => {
    document.body.dataset.railEvents = '';
    for (const type of [
      'pointerdown',
      'pointerup',
      'pointermove',
      'pointerover',
      'click',
      'keydown',
    ]) {
      document.addEventListener(type, (event) => {
        if (event.target instanceof HTMLElement && event.target.localName === 'alink-mate')
          document.body.dataset.railEvents += type;
      });
    }
  });
  const label = search(page).locator('.option-rail-label');
  await search(page).hover();
  await expect(label).toBeVisible();
  await expect(label).toHaveAttribute('aria-hidden', 'true');
  await checkDisjoint(label, rail(page));
  await page.mouse.move(2, 2);
  await expect(label).toBeHidden();
  const panel = dialog(page).locator('.mate-bubble-scroll');
  await panel.getByRole('button', { name: '저장', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(search(page)).toBeFocused();
  await expect(search(page)).toHaveCSS('outline-width', '2px');
  await expect(search(page)).toHaveCSS('outline-offset', '2px');
  await expect(search(page)).toHaveCSS('box-shadow', 'none');
  await expect(label).toBeVisible();
  await search(page).click();
  await expect(label).toBeHidden();
  await expect(page.locator('body')).toHaveAttribute('data-rail-events', '');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(rail(page)).toHaveCount(0);
  await page.evaluate(() => {
    const anchor = document.createElement('div');
    anchor.style.height = '2000px';
    document.body.append(anchor);
    document.addEventListener(
      'keydown',
      (event) => {
        document.body.dataset.pageKey = event.key;
      },
      { once: true },
    );
  });
  await page.getByRole('textbox', { name: 'Text' }).focus();
  await page.keyboard.press('PageDown');
  await expect(page.locator('body')).toHaveAttribute('data-page-key', 'PageDown');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

test('centers each horizontal rail tooltip and restores mate focus when closing', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(context, extensionId);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 420, height: 760 });
  await position(context, 'right');
  await visit(page);
  await mate(page).click();
  await checkRailGap(page, 'top');

  for (const name of names) {
    const button = rail(page).getByRole('button', { name });
    const tooltip = button.locator('.option-rail-label');
    await button.hover();
    await expect(tooltip).toBeVisible();
    const control = (await button.boundingBox())!;
    const label = (await tooltip.boundingBox())!;
    expect(label.x + label.width / 2).toBeCloseTo(control.x + control.width / 2);
  }

  const close = rail(page).getByRole('button', { name: '닫기' });
  await expect(rail(page).getByRole('button').last()).toHaveAccessibleName('닫기');
  await close.click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(mate(page)).toBeFocused();

  await mate(page).press('Enter');
  await expect(dialog(page)).toBeVisible();
  await close.press('Enter');
  await expect(dialog(page)).toHaveCount(0);
  await expect(mate(page)).toBeFocused();
});

test('omits search before login and routes the search shortcut through the existing entry', async ({
  page,
  context,
}) => {
  await visit(page);
  await mate(page).click();
  await expect(rail(page).getByRole('button')).toHaveCount(3);
  await expect(settings(page)).toBeVisible();
  await expect(hide(page)).toBeVisible();
  await expect(login(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await (
    await worker(context)
  ).evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const event = chrome.commands.onCommand as typeof chrome.commands.onCommand & {
      dispatch(command: string, target: typeof tab): void;
    };
    event.dispatch('search-links', tab);
  });
  await expect(login(page)).toBeVisible();
  await expect(search(page)).toHaveCount(0);
});

test.describe('initial session check', () => {
  test.use({ initialRefresh: { delay: 1500 } });

  test('shows settings and hide while sign-in status is being checked', async ({ page }) => {
    await visit(page);
    await mate(page).click();
    await expect(dialog(page)).toBeFocused();
    await expect(dialog(page).getByText(checking)).toHaveCount(1);
    await expect(rail(page).getByRole('button')).toHaveCount(3);
    await expect(settings(page)).toBeVisible();
    await expect(hide(page)).toBeVisible();
    await expect(login(page)).toBeVisible();
    await expect(login(page)).toBeFocused();
    await expect(search(page)).toHaveCount(0);
  });
});

test('keeps the rail and its labels readable across themes and mate accents', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(context, extensionId);
  const service = await worker(context);
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    for (const accent of ['gray', 'pink', 'blue'] as const) {
      await service.evaluate(
        (character) =>
          chrome.storage.sync.set({
            'settings.mate.character': character,
          }),
        `linky-${accent}`,
      );
      await visit(page);
      await page.evaluate(() => {
        document.body.style.background =
          'repeating-linear-gradient(35deg, white 0 60px, #121212 60px 120px, #61618c 120px 180px)';
      });
      await mate(page).click();
      const themed = dialog(page).locator('xpath=..');
      await expect(themed).toHaveAttribute('data-theme', theme);
      await expect(themed).toHaveAttribute('data-accent', accent);
      await expect(rail(page)).toHaveCSS('box-shadow', 'none');
      await settings(page).hover();
      const label = settings(page).locator('.option-rail-label');
      await expect(label).toBeVisible();
      await expect(label).toHaveCSS('box-shadow', 'none');
      await expect(label).toHaveCSS('color', await themeColor(label, '--popover-foreground'));
      await search(page).click();
      await expect(search(page)).toHaveAttribute('aria-pressed', 'true');
      await expect(search(page)).toHaveCSS('color', await themeColor(search(page), '--ring'));
      const contrast = await search(page).evaluate((element) => {
        const style = getComputedStyle(element);
        const canvas = document.createElement('canvas');
        canvas.width = 2;
        canvas.height = 1;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = style.color;
        ctx.fillRect(0, 0, 1, 1);
        ctx.fillStyle = `hsl(${style.getPropertyValue('--popover')})`;
        ctx.fillRect(1, 0, 1, 1);
        ctx.fillStyle = style.backgroundColor;
        ctx.fillRect(1, 0, 1, 1);
        const luminance = (x: number) => {
          const rgb = [...ctx.getImageData(x, 0, 1, 1).data].slice(0, 3).map((channel) => {
            const value = channel / 255;
            return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
          });
          return rgb[0]! * 0.2126 + rgb[1]! * 0.7152 + rgb[2]! * 0.0722;
        };
        const foreground = luminance(0);
        const background = luminance(1);
        return (
          (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05)
        );
      });
      expect(contrast).toBeGreaterThanOrEqual(3);
    }
  }
});

test('locks only the hide button during a save, without fading its label', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const saveResponse = Promise.withResolvers<void>();
  mockApi.saveBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links' ? saveResponse.promise : Promise.resolve();
  try {
    await signIn(context, extensionId);
    await visit(page);
    await mate(page).click();
    const save = dialog(page).getByRole('button', { name: '저장', exact: true });
    await expect(save).toBeEnabled();
    await save.click();
    await expect(hide(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(settings(page)).toBeEnabled();
    await hide(page).hover();
    await expect(hide(page).locator('.option-rail-label')).toBeVisible();
    await expect(hide(page).locator('svg')).toHaveCSS('opacity', '0.45');
    await hide(page).dispatchEvent('click');
    await expect(mate(page)).toBeVisible();
    await search(page).click();
    await expect(search(page)).toHaveAttribute('aria-pressed', 'true');
    saveResponse.resolve();
    await expect(rail(page)).toHaveCount(0);
  } finally {
    saveResponse.resolve();
  }
});

test('opens the existing Chrome options page once and focuses it on the next activation', async ({
  page,
  context,
  extensionId,
}) => {
  const optionsUrl = `chrome-extension://${extensionId}/options.html`;
  const optionsPages = () =>
    context
      .pages()
      .filter(
        (tab) =>
          tab.url() === optionsUrl || tab.url() === `chrome://extensions/?options=${extensionId}`,
      );
  await visit(page);
  await mate(page).click();
  await settings(page).dblclick();
  await expect(rail(page)).toHaveCount(0);
  await expect.poll(() => optionsPages().length).toBe(1);
  const optionsPage = optionsPages()[0]!;
  await page.bringToFront();
  await mate(page).click();
  await settings(page).click();
  await expect(rail(page)).toHaveCount(0);
  await expect.poll(() => optionsPages()).toEqual([optionsPage]);
  await expect.poll(() => optionsPage.evaluate(() => document.hasFocus())).toBe(true);
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`hides the site across its open tabs and reloads (${reducedMotion})`, async ({
    page,
    context,
    extensionId,
    mockApi,
  }) => {
    const saved = `${fixture}?saved=true`;
    mockApi.indexDatasets.set('A', {
      folders: [],
      links: [
        {
          id: 1,
          url: saved,
          folderId: null,
          folderName: null,
          folderEmoji: null,
          createdAt: '2026-12-01T00:00:00Z',
          todoCounts: { open: 0 },
        },
      ],
    });
    await signIn(context, extensionId);
    await page.emulateMedia({ reducedMotion });
    const same = await context.newPage();
    await same.emulateMedia({ reducedMotion });
    await visit(same, saved);
    await expect(savedPreview(same)).toBeVisible();
    const other = await context.newPage();
    await visit(other, otherHost);
    await visit(page);
    await page.bringToFront();
    await mate(page).click();
    await expect(rail(page)).toHaveCSS(
      'animation-name',
      reducedMotion === 'reduce' ? 'none' : 'option-rail-enter',
    );
    const removal = stage(page).evaluate(
      (element) =>
        new Promise<number | undefined>((resolve) => {
          let duration: number | undefined;
          const observer = new MutationObserver(() => {
            duration ??= element
              .getAnimations()
              .find((animation) =>
                (animation.effect as KeyframeEffect | null)
                  ?.getKeyframes()
                  .some((frame) => Number(frame.opacity) === 0),
              )
              ?.effect?.getComputedTiming().duration as number | undefined;
            if (element.isConnected) return;
            observer.disconnect();
            resolve(duration);
          });
          observer.observe(element.getRootNode(), {
            subtree: true,
            childList: true,
            attributes: true,
          });
        }),
    );
    await hide(page).dblclick();
    await expect(rail(page)).toHaveCount(0);
    await expect(mate(page)).toHaveCount(0);
    expect(await removal).toBe(reducedMotion === 'reduce' ? undefined : 240);
    await expect(savedPreview(same)).toHaveCount(0);
    await expect(mate(same)).toHaveCount(0);
    await expect(mate(other)).toBeVisible();
    await expect
      .poll(() =>
        worker(context).then((service) =>
          service.evaluate(
            async (key) => (await chrome.storage.sync.get(key))[key],
            settingsKeys.hiddenSites,
          ),
        ),
      )
      .toEqual(['localhost']);
    await page.reload();
    await expect(mate(page)).toHaveCount(0);
  });
}

test('leaves the bubble and mate visible when storage refuses to hide the site', async ({
  page,
  context,
}) => {
  const service = await worker(context);
  await service.evaluate(async () => {
    const values = await chrome.storage.sync.get(null);
    const fillers = Array.from(
      { length: chrome.storage.sync.MAX_ITEMS - Object.keys(values).length },
      (_, index) => [`test.${index}`, true],
    );
    await chrome.storage.sync.set(Object.fromEntries(fillers));
  });
  await visit(page);
  await mate(page).click();
  await hide(page).click();
  await expect(dialog(page).getByRole('alert')).toHaveCount(0);
  await expect(mate(page)).toBeVisible();
  await expect(rail(page)).toBeVisible();
  expect(
    await service.evaluate((key) => chrome.storage.sync.get(key), settingsKeys.hiddenSites),
  ).toEqual({});
});
