import type { CDPSession, Page } from '@playwright/test';
import type { MatePosition } from '../../src/features/mate/position';
import { saveArchived, type SaveEntryMessage } from '../../src/features/save/messages';
import {
  dialog,
  expect,
  login,
  mate,
  mockOrigin,
  popupUrl,
  stage,
  test,
  themeColor,
  worker,
} from './support/bubble-fixture';
import { mockSaveProviders } from './support/mock-api';

declare const chrome: typeof import('wxt/browser').browser;

const fixture = `${mockOrigin}/fixture/page/archived`;
const links = `${mockOrigin}/fixture/links/entries`;
const pill = (page: Page) => page.locator('.archived-pill');
const liner = (page: Page) => page.locator('.saved-liner[data-surface="mate"], .saved-preview');
const linkLiner = (page: Page) => liner(page).and(page.locator('[data-link]'));
const status = (page: Page) => page.locator('.saved-liner-description[role="status"]');
const head = (page: Page) => stage(page).locator('[data-mate-head]');
const host = (page: Page) => page.locator('arcalinki-mate');
const save = (page: Page, name = '저장') => page.getByRole('button', { name, exact: true });
const pageTitle = (page: Page) => page.getByRole('textbox', { name: '제목' });

test.use({ trace: 'off' });

async function signIn(page: Page, id: string) {
  const auth = await page.context().newPage();
  const authUrl = `chrome-extension://${id}/dev-auth.html`;
  await auth.goto(authUrl);
  await expect(auth.getByRole('status')).toHaveText('로그인 안 됨');
  await auth.goto(`${mockOrigin}/fixture/login?account=A`);
  await auth.goto(authUrl);
  await auth.evaluate(() => chrome.runtime.sendMessage({ type: 'dev/auth-refresh' }));
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  return auth;
}

async function visit(page: Page, url = fixture) {
  await page.goto(url);
  await page.bringToFront();
  await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
}

async function openLink(page: Page, entry: 'cursor-link' | 'menu-link', selector = '#article') {
  const link = page.locator(selector);
  if (entry === 'menu-link') await link.click({ button: 'right' });
  else await link.hover();
  const message: SaveEntryMessage =
    entry === 'menu-link'
      ? {
          type: 'save/entry',
          entry,
          url: await link.evaluate((element: HTMLAnchorElement) => element.href),
        }
      : { type: 'save/entry', entry };
  await (
    await worker(page.context())
  ).evaluate(async (message) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) throw new Error('Missing active tab');
    await chrome.tabs.sendMessage(tab.id, message, { frameId: 0 });
  }, message);
}

async function openPopup(page: Page, extensionId: string) {
  const context = page.context();
  const opened = context.waitForEvent('page');
  await (
    await worker(context)
  ).evaluate((url) => chrome.tabs.create({ url, active: false }), popupUrl(extensionId));
  const popup = await opened;
  await expect(pageTitle(popup)).toBeVisible();
  return popup;
}

async function frames<const Times extends readonly number[]>(page: Page, times: Times) {
  const snapshots = await pill(page).evaluate((element, times) => {
    const chip = element.querySelector('.archived-pill-chip')!;
    const surface = element.querySelector('.archived-pill-surface')!;
    const exit = element.querySelector('.archived-pill-exit')!;
    const badge = element.querySelector<HTMLElement>('.archived-pill-badge')!;
    const ring = element.querySelector('.archived-pill-ring')!;
    const tick = element.querySelector('.archived-pill-tick')!;
    const letters = [...element.querySelectorAll<HTMLElement>('.archived-pill-letter')];
    const animations = element.getAnimations({ subtree: true });
    const previous = animations.map(({ currentTime }) => currentTime);
    for (const animation of animations) animation.pause();
    const result = times.map((time) => {
      for (const animation of animations) animation.currentTime = time;
      return {
        width: parseFloat(getComputedStyle(surface).width),
        chipOpacity: Number(getComputedStyle(chip).opacity),
        chipScale: new DOMMatrix(getComputedStyle(chip).transform).a,
        exitOpacity: Number(getComputedStyle(exit).opacity),
        opacity: Number(getComputedStyle(element).opacity),
        ring: parseFloat(getComputedStyle(ring).strokeDashoffset),
        tick: parseFloat(getComputedStyle(tick).strokeDashoffset),
        letters: letters.map((letter) => {
          const style = getComputedStyle(letter);
          return {
            opacity: Number(style.opacity),
            delay: parseFloat(style.animationDelay) * 1000,
            transform: style.transform,
            offset: parseFloat(style.getPropertyValue('--from')),
            origin:
              badge.offsetLeft + (badge.offsetWidth - letter.offsetWidth) / 2 - letter.offsetLeft,
          };
        }),
      };
    });
    animations.forEach((animation, index) => {
      animation.currentTime = previous[index] ?? null;
      animation.play();
    });
    return result;
  }, times);
  return snapshots as { [Index in keyof Times]: (typeof snapshots)[number] };
}

async function isolatedWorld(page: Page, extensionId: string) {
  const session = await page.context().newCDPSession(page);
  let contextId: number | undefined;
  session.on('Runtime.executionContextCreated', ({ context }) => {
    if (context.origin === `chrome-extension://${extensionId}`) contextId = context.id;
  });
  await session.send('Runtime.enable');
  expect(contextId).toBeDefined();
  return {
    session,
    evaluate: (expression: string) => session.send('Runtime.evaluate', { contextId, expression }),
  };
}

async function advance(session: CDPSession, budget: number) {
  const expired = new Promise<void>((resolve) =>
    session.once('Emulation.virtualTimeBudgetExpired', resolve),
  );
  await session.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget });
  await expired;
}

async function startDrag(page: Page) {
  const box = (await mate(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 50, box.y, { steps: 4 });
  await expect(stage(page)).toHaveAttribute('data-state', 'dragging');
}

test('plays the shared-sheet stages while closing a page save and updating the pose and badge', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [],
    folders: [{ id: 2, name: '레시피', emoji: '🍳', isShared: false }],
  });
  const auth = await signIn(page, extensionId);
  await auth.close();
  const other = await context.newPage();
  await visit(other);
  await visit(page);
  await mate(page).focus();
  await page.keyboard.press('Enter');
  await dialog(page)
    .getByRole('button', { name: /^폴더,/ })
    .click();
  await dialog(page).getByRole('option', { name: '레시피' }).click();
  await save(page).focus();
  await save(page).press('Enter');

  await expect(pill(page)).toHaveCount(1);
  await expect(stage(page)).toHaveAttribute('data-state', 'archive_success');
  await expect(head(page)).toHaveCSS('background-image', /folder-check/);
  await expect(dialog(page)).toHaveCount(0);
  await expect(mate(page)).toBeFocused();
  await expect(mate(page)).toHaveAccessibleDescription('저장됨, 레시피');
  await expect(status(page)).toBeEmpty();
  await expect(liner(page)).toHaveAttribute('data-shown', 'false');
  await expect(liner(other)).toHaveAttribute('data-shown', 'true');
  await expect(pill(other)).toHaveCount(0);

  const [start, before, chip, drawn, grown, settled, exit] = await frames(
    page,
    [0, 139, 300, 640, 1260, 1995, 2150],
  );
  expect(start).toMatchObject({ chipOpacity: 0, chipScale: 0.5, width: 28 });
  expect(before.chipOpacity).toBe(0);
  expect(chip.chipOpacity).toBeGreaterThan(0);
  expect(chip.chipScale).toBeGreaterThan(0.5);
  expect(chip.width).toBe(28);
  expect(chip.letters.every(({ opacity }) => opacity === 0)).toBe(true);
  expect(drawn.ring).toBe(0);
  expect(drawn.tick).toBeGreaterThan(0);
  expect(drawn.tick).toBeLessThan(18.673);
  expect(grown.width).toBeCloseTo((await pill(page).boundingBox())!.width, 0);
  settled.letters.forEach(({ opacity, transform, delay, offset, origin }, index) => {
    expect(opacity).toBe(1);
    expect(transform).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
    expect(delay).toBeCloseTo(760 + index * 45);
    expect(offset).toBe(origin);
  });
  expect(exit.exitOpacity).toBeGreaterThan(0);
  expect(exit.exitOpacity).toBeLessThan(1);

  await expect(pill(page)).toHaveAttribute('aria-hidden', 'true');
  await expect(pill(page).locator('button, a, [tabindex]')).toHaveCount(0);
  await expect(pill(page)).toHaveCSS('pointer-events', 'none');
  await expect(liner(page)).toHaveCSS('pointer-events', 'none');
  const hitPoints = await page.evaluate(() => {
    const shadow = document.querySelector('arcalinki-mate')!.shadowRoot!;
    return ['.archived-pill', '.saved-preview'].map((selector, index) => {
      const { x, y } = shadow.querySelector(selector)!.getBoundingClientRect();
      const button = document.createElement('button');
      button.id = `under-${index}`;
      Object.assign(button.style, {
        position: 'fixed',
        left: `${x}px`,
        top: `${y}px`,
        width: '8px',
        height: '8px',
      });
      button.onclick = () => {
        button.dataset.clicked = 'true';
      };
      document.body.append(button);
      return { x: x + 4, y: y + 2 };
    });
  });
  for (const { x, y } of hitPoints) await page.mouse.click(x, y);
  await expect(page.locator('button[data-clicked="true"]')).toHaveCount(2);
  const field = page.getByRole('textbox', { name: 'Text' });
  const fieldBounds = await field.boundingBox();
  const mainWidth = await page
    .locator('main')
    .evaluate((element) => element.getBoundingClientRect().width);
  await field.pressSequentially('Archived');
  await page.mouse.wheel(0, 400);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await expect(field).toHaveValue('Archived');
  expect(await field.boundingBox()).toEqual(fieldBounds);
  expect(
    await page.locator('main').evaluate((element) => element.getBoundingClientRect().width),
  ).toBe(mainWidth);
  await expect(pill(page)).toHaveCount(0);
  await expect(liner(page)).toHaveCSS('transition-duration', '0.12s, 0.12s');
  await expect(liner(page)).toHaveAttribute('data-shown', 'true');
  await other.reload();
  await expect(liner(other)).toHaveAttribute('data-shown', 'true');
  await expect(pill(other)).toHaveCount(0);
});

test('finishes a previously closed AI save with the reduced-motion timing it started with', async ({
  page,
  extensionId,
  mockApi,
}) => {
  mockApi.providerModels.set('A', mockSaveProviders);
  const response = Promise.withResolvers<void>();
  mockApi.saveBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links/ai' ? response.promise : Promise.resolve();
  try {
    await signIn(page, extensionId);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await visit(page);
    await mate(page).click();
    await save(page, 'AI 정리').click();
    await expect(stage(page)).toHaveAttribute('data-state', 'saving');
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    response.resolve();
    await expect(pill(page)).toHaveAttribute('data-reduced', 'true');
    await expect(status(page)).toHaveText('저장됨, 미분류');
    await expect(liner(page)).toHaveCSS('transition-duration', '0s');
    const [start, still, entering, settled, exiting] = await frames(page, [0, 120, 220, 320, 1200]);
    expect(start).toMatchObject({ opacity: 0, ring: 0, tick: 0, chipScale: 1 });
    expect(
      start.letters.every(({ opacity, transform }) => opacity === 1 && transform === 'none'),
    ).toBe(true);
    expect(still.opacity).toBeCloseTo(0);
    expect(entering.opacity).toBeCloseTo(0.5);
    expect(settled.opacity).toBeCloseTo(1);
    expect(exiting.opacity).toBeCloseTo(0.5);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(pill(page)).toHaveAttribute('data-reduced', 'true');
    await expect(pill(page)).toHaveCount(0);
    await expect(liner(page)).toHaveAttribute('data-shown', 'true');
    await expect(status(page)).toBeEmpty();
  } finally {
    response.resolve();
  }
});

for (const entry of ['cursor-link', 'menu-link', 'confirmation'] as const) {
  test(`plays on a ${entry} link save and holds the liner until the pill ends`, async ({
    page,
    extensionId,
    mockApi,
  }) => {
    if (entry === 'confirmation') {
      const url = new URL('/fixture/links/article', mockOrigin);
      url.hostname = '127.0.0.1';
      mockApi.indexDatasets.set('A', {
        folders: [],
        links: [
          {
            id: 1,
            url: url.href,
            createdAt: '2026-01-01T00:00:00Z',
            folderId: null,
            folderName: null,
            folderEmoji: null,
            actionCounts: { open: 0 },
          },
        ],
      });
    }
    await signIn(page, extensionId);
    await visit(page, links);
    await openLink(page, entry === 'confirmation' ? 'menu-link' : entry);
    if (entry === 'confirmation') {
      await page.getByRole('alertdialog').getByRole('button', { name: '저장' }).click();
    }
    await save(page).click();
    await expect(pill(page)).toHaveCount(1);
    await expect(status(page)).toHaveText('링크 Winter camping checklist 저장됨, 미분류');
    await expect(linkLiner(page)).toHaveAttribute('data-shown', 'false');
    await expect(linkLiner(page)).toHaveCSS('pointer-events', 'none');
    const clock = await page.context().newCDPSession(page);
    await advance(clock, 1800);
    await expect(pill(page)).toHaveCount(1);
    await expect(linkLiner(page)).not.toHaveAttribute('data-collapsing');
    await advance(clock, 600);
    await expect(pill(page)).toHaveCount(0);
    await expect(linkLiner(page)).toHaveAttribute('data-shown', 'true');
    await expect(linkLiner(page)).toHaveCSS('transition-duration', '0.12s, 0.12s, 0.12s, 0.12s');
    await expect(stage(page)).toHaveAttribute('data-state', 'standing');
    await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
    await expect(status(page)).toBeEmpty();
    await advance(clock, 4600);
    await expect(linkLiner(page)).not.toHaveAttribute('data-collapsing');
    await advance(clock, 500);
    await expect(linkLiner(page)).toHaveCount(0);
    await clock.detach();
  });
}

test('sends the popup save to its top-level tab and waits for the pill before showing the indexed liner', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(page, extensionId);
  const other = await context.newPage();
  await visit(other);
  await visit(page);
  const popup = await openPopup(page, extensionId);
  const tabId = await (
    await worker(context)
  ).evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id);
  await popup.evaluate(() => {
    chrome.tabs.sendMessage = new Proxy(chrome.tabs.sendMessage, {
      apply(send, receiver, args) {
        const [id, message, options] = args;
        if (message.type === 'save/archived') {
          document.body.dataset.archivedMessage = JSON.stringify({ id, message, options });
        }
        return Reflect.apply(send, receiver, args);
      },
    });
  });
  await save(popup).click();
  await expect(popup.locator('.saved-liner[data-surface="popup"]')).toBeVisible();
  await expect(popup.locator('body')).toHaveAttribute(
    'data-archived-message',
    JSON.stringify({
      id: tabId,
      message: { type: saveArchived, url: fixture },
      options: { frameId: 0 },
    }),
  );
  await expect(pill(page)).toHaveCount(1);
  await expect(pill(other)).toHaveCount(0);
  await expect(liner(other)).toHaveAttribute('data-shown', 'true');
  await expect(liner(page)).toHaveAttribute('data-shown', 'false');
  await expect(stage(page)).not.toHaveAttribute('data-state', 'archive_success');
  await expect(status(page)).toBeEmpty();
  await expect(pill(page)).toHaveCount(0);
  await expect(liner(page)).toHaveAttribute('data-shown', 'true');
});

for (const unavailable of ['different url', 'hidden mate', 'open bubble'] as const) {
  test(`ignores popup feedback for ${unavailable}`, async ({ page, context, extensionId }) => {
    await signIn(page, extensionId);
    await visit(page);
    const popup = await openPopup(page, extensionId);
    const errors: string[] = [];
    for (const tab of [page, popup]) {
      tab.on('pageerror', (error) => errors.push(error.message));
      tab.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
    }
    if (unavailable === 'different url') await visit(page, `${fixture}-other`);
    if (unavailable === 'hidden mate') {
      await (
        await worker(context)
      ).evaluate(() => chrome.storage.sync.set({ 'settings.mate.visible': false }));
      await expect(host(page)).toHaveCount(0);
    }
    if (unavailable === 'open bubble') {
      await mate(page).click();
      await pageTitle(page).fill('Draft to keep open');
    }
    await save(popup).click();
    await expect(popup.locator('.saved-liner[data-surface="popup"]')).toBeVisible();
    await expect(pill(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('restarts the link pill for a new popup save and holds the liner until the restart ends', async ({
  page,
  extensionId,
}) => {
  await signIn(page, extensionId);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await visit(page, links);
  const popup = await openPopup(page, extensionId);
  await openLink(page, 'cursor-link');
  await save(page).click();
  await expect(pill(page)).toHaveCount(1);
  await expect(dialog(page)).toHaveCount(0);
  await expect(linkLiner(page)).toHaveAttribute('data-shown', 'false');
  const clock = await page.context().newCDPSession(page);
  await advance(clock, 1200);
  await expect(pill(page).locator('.archived-pill-chip')).toHaveCSS('opacity', '1');

  const playback = await pill(page).evaluateHandle((element) => {
    const result = { maximumPills: 1, restartTime: null as number | null };
    let activePills = 1;
    const observer = new MutationObserver((records) => {
      for (const { addedNodes, removedNodes } of records) {
        for (const node of removedNodes) {
          if (node instanceof Element && node.matches('.archived-pill')) activePills--;
        }
        for (const node of addedNodes) {
          if (!(node instanceof Element) || !node.matches('.archived-pill')) continue;
          activePills++;
          result.maximumPills = Math.max(result.maximumPills, activePills);
          const animation = node
            .getAnimations({ subtree: true })
            .find((item) => item instanceof CSSAnimation && item.animationName === 'archived-exit');
          const time = animation?.currentTime;
          if (typeof time === 'number') result.restartTime = time;
        }
      }
    });
    observer.observe(element.parentNode!, { childList: true });
    return result;
  });

  await save(popup).click();
  await expect(popup.locator('.saved-liner[data-surface="popup"]')).toBeVisible();
  await expect.poll(() => playback.jsonValue()).toEqual({ maximumPills: 1, restartTime: 0 });
  await expect(pill(page)).toHaveCount(1);
  await expect(linkLiner(page)).toHaveAttribute('data-shown', 'false');

  await advance(clock, 2000);
  await expect(pill(page)).toHaveCount(1);
  await expect(linkLiner(page)).toHaveAttribute('data-shown', 'false');
  await advance(clock, 300);
  await expect(pill(page)).toHaveCount(0);
  await expect(linkLiner(page)).toHaveAttribute('data-shown', 'true');
  await advance(clock, 4600);
  await expect(linkLiner(page)).toHaveAttribute('data-shown', 'true');
  await expect(linkLiner(page)).not.toHaveAttribute('data-collapsing');
  await advance(clock, 670);
  await expect(linkLiner(page)).toHaveCount(0);
  await clock.detach();
});

test('keeps counting an existing hidden link liner during a popup pill', async ({
  page,
  extensionId,
}) => {
  await signIn(page, extensionId);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await visit(page, links);
  await openLink(page, 'cursor-link');
  await save(page).click();
  await expect(linkLiner(page)).toHaveAttribute('data-shown', 'true');
  const popup = await openPopup(page, extensionId);
  const clock = await page.context().newCDPSession(page);
  await advance(clock, 3700);
  await expect(linkLiner(page)).toHaveAttribute('data-shown', 'true');
  await save(popup).click();
  await expect(pill(page)).toHaveCount(1);
  await expect(linkLiner(page)).toHaveAttribute('data-shown', 'false');
  await advance(clock, 1350);
  await expect(pill(page)).toHaveCount(0);
  await expect(linkLiner(page)).toHaveCount(0);
  await expect(liner(page)).toHaveAttribute('data-shown', 'true');
  await clock.detach();
});

test('keeps the existing failure and signed-out flows silent about saving', async ({
  page,
  extensionId,
  mockApi,
}) => {
  await signIn(page, extensionId);
  await visit(page);
  await mate(page).click();
  mockApi.saveBehavior.beforeResponse = async (url) =>
    url.pathname === '/api/links' ? 500 : undefined;
  await save(page).click();
  await expect(dialog(page).getByRole('alert')).toHaveText(
    '저장에 실패했어요. 잠시 후 다시 시도해주세요',
  );
  await expect(pill(page)).toHaveCount(0);
  mockApi.behavior.refresh = 'expired';
  mockApi.saveBehavior.beforeResponse = async (url) =>
    url.pathname === '/api/links' ? 401 : undefined;
  await save(page).click();
  await expect(login(page)).toBeVisible();
  await expect(pill(page)).toHaveCount(0);
});

test('keeps the pill absent when a fresh submission check finds a saved page', async ({
  page,
  extensionId,
  mockApi,
}) => {
  const index = Promise.withResolvers<void>();
  mockApi.indexDatasets.set('A', {
    folders: [],
    links: [
      {
        id: 1,
        url: fixture,
        createdAt: '2026-01-01T00:00:00Z',
        folderId: null,
        folderName: null,
        folderEmoji: null,
        actionCounts: { open: 0 },
      },
    ],
  });
  mockApi.indexBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links' ? index.promise : Promise.resolve();
  try {
    await signIn(page, extensionId);
    await page.goto(fixture);
    await page.bringToFront();
    await mate(page).click();
    await expect(dialog(page)).toContainText('저장 여부를 확인하고 있어요');
    await pageTitle(page).fill('Draft before index ready');
    index.resolve();
    await expect(dialog(page)).not.toContainText('저장 여부를 확인하고 있어요');
    await save(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(liner(page)).toHaveAttribute('data-shown', 'true');
    await expect(pill(page)).toHaveCount(0);
    expect(mockApi.saveRequests.filter(({ body }) => body)).toHaveLength(0);
  } finally {
    index.resolve();
  }
});

for (const interruption of ['drag', 'fullscreen', 'hidden tab', 'navigation'] as const) {
  test(`uses the existing save behavior when ${interruption} happens before the reply`, async ({
    page,
    context,
    extensionId,
    mockApi,
  }) => {
    const response = Promise.withResolvers<void>();
    mockApi.saveBehavior.beforeResponse = (url) =>
      url.pathname === '/api/links' ? response.promise : Promise.resolve();
    try {
      await signIn(page, extensionId);
      await visit(page, links);
      await openLink(page, 'cursor-link');
      await save(page).click();
      await expect(stage(page)).toHaveAttribute('data-state', 'saving');
      if (interruption === 'drag') await startDrag(page);
      if (interruption === 'fullscreen') {
        await page.locator('main').evaluate((element) => element.requestFullscreen());
        await expect(stage(page)).toBeHidden();
      }
      const world =
        interruption === 'hidden tab' ? await isolatedWorld(page, extensionId) : undefined;
      await world?.evaluate(
        "Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange'));",
      );
      if (interruption === 'navigation')
        await page.evaluate(() => history.pushState({}, '', '?next=1'));
      response.resolve();
      const clock = await context.newCDPSession(page);
      if (interruption !== 'navigation') {
        await expect(linkLiner(page)).toHaveCount(1);
        await expect(linkLiner(page)).not.toHaveAttribute('data-collapsing');
      } else {
        await expect(stage(page)).toHaveAttribute('data-state', 'archive_success');
      }
      await expect(pill(page)).toHaveCount(0);
      await advance(clock, 5300);
      if (interruption === 'drag') await page.mouse.up();
      if (interruption === 'fullscreen') await page.evaluate(() => document.exitFullscreen());
      await world?.evaluate(
        "delete document.hidden; document.dispatchEvent(new Event('visibilitychange'));",
      );
      await expect(pill(page)).toHaveCount(0);
      await expect(linkLiner(page)).toHaveCount(0);
      await clock.detach();
      await world?.session.detach();
    } finally {
      response.resolve();
    }
  });
}

for (const interruption of [
  'drag',
  'reopen',
  'navigation',
  'sign-out',
  'fullscreen',
  'hidden tab',
  'hidden mate',
] as const) {
  test(`dismisses the playing pill on ${interruption}`, async ({ page, context, extensionId }) => {
    const auth = await signIn(page, extensionId);
    await visit(page, links);
    await openLink(page, 'cursor-link');
    await save(page).click();
    await expect(pill(page)).toHaveCount(1);
    await expect(linkLiner(page)).toHaveAttribute('data-shown', 'false');
    if (interruption === 'drag') await startDrag(page);
    if (interruption === 'reopen') await openLink(page, 'cursor-link', '#other');
    if (interruption === 'navigation')
      await page.evaluate(() => history.pushState({}, '', '?changed=1'));
    if (interruption === 'sign-out') await auth.getByRole('button', { name: '로그아웃' }).click();
    if (interruption === 'fullscreen')
      await page.locator('main').evaluate((element) => element.requestFullscreen());
    const world =
      interruption === 'hidden tab' ? await isolatedWorld(page, extensionId) : undefined;
    await world?.evaluate(
      "Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange'));",
    );
    const background = await worker(context);
    if (interruption === 'hidden mate') {
      await background.evaluate(() => chrome.storage.sync.set({ 'settings.mate.visible': false }));
      await expect(host(page)).toHaveCount(0);
    }
    await expect(pill(page)).toHaveCount(0, { timeout: 1000 });
    if (interruption === 'drag') {
      await page.mouse.up();
      await expect(linkLiner(page)).toHaveAttribute('data-shown', 'true');
      const clock = await context.newCDPSession(page);
      await advance(clock, 4700);
      await expect(linkLiner(page)).not.toHaveAttribute('data-collapsing');
      await advance(clock, 520);
      await expect(linkLiner(page)).toHaveCount(0);
      await clock.detach();
    }
    if (interruption === 'reopen') {
      await save(page).click();
      await expect(pill(page)).toHaveCount(1);
      expect((await frames(page, [0]))[0]).toMatchObject({ chipScale: 0.5, chipOpacity: 0 });
      return;
    }
    if (interruption === 'fullscreen') await page.evaluate(() => document.exitFullscreen());
    if (interruption === 'hidden mate') {
      await background.evaluate(() => chrome.storage.sync.set({ 'settings.mate.visible': true }));
      await expect(mate(page)).toBeVisible();
    }
    await world?.evaluate(
      "delete document.hidden; document.dispatchEvent(new Event('visibilitychange'));",
    );
    await world?.session.detach();
    await expect(pill(page)).toHaveCount(0);
  });
}

test('keeps the pill absent for management edits and deletion', async ({
  page,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [],
    folders: [{ id: 2, name: '레시피', emoji: '🍳', isShared: false }],
  });
  await signIn(page, extensionId);
  await visit(page);
  await mate(page).click();
  await save(page).click();
  await expect(liner(page)).toHaveAttribute('data-shown', 'true');
  await mate(page).click();
  const back = dialog(page).getByRole('button', { name: '뒤로' });
  await dialog(page)
    .getByRole('button', { name: /^저장된 링크 정보/ })
    .click();
  await pageTitle(page).fill('New title');
  await dialog(page)
    .getByRole('button', { name: /^폴더,/ })
    .click();
  await dialog(page).getByRole('option', { name: '레시피' }).click();
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  await expect(pill(page)).toHaveCount(0);
  await back.click();
  await dialog(page).getByRole('button', { name: /^메모/ }).click();
  await dialog(page).getByRole('textbox', { name: '메모' }).fill('New memo');
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  await expect(pill(page)).toHaveCount(0);
  await back.click();
  await dialog(page).getByRole('button', { name: '링크 삭제' }).click();
  await dialog(page).getByRole('button', { name: '삭제', exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(pill(page)).toHaveCount(0);
});

test('keeps the pill absent for management action saves and completion', async ({
  page,
  extensionId,
}) => {
  await signIn(page, extensionId);
  await visit(page);
  await mate(page).click();
  await dialog(page)
    .getByRole('button', { name: /^메모·액션/ })
    .click();
  await dialog(page).getByRole('textbox', { name: '액션' }).fill('Read this');
  await save(page).click();
  await expect(liner(page)).toHaveAttribute('data-shown', 'true');
  await mate(page).click();
  await dialog(page).getByRole('button', { name: /^액션/ }).click();
  const action = dialog(page).getByRole('checkbox', { name: 'Read this' });
  await expect(action).toBeVisible();
  test.skip(
    await action.isDisabled(),
    'Management action editing is on the extension-30-c4 branch.',
  );
  await action.click();
  await expect(action).toBeChecked();
  await expect(pill(page)).toHaveCount(0);
  await dialog(page).getByRole('button', { name: '액션 추가' }).click();
  await dialog(page).getByRole('textbox', { name: '액션 제목' }).fill('Read again');
  await save(page).click();
  await expect(dialog(page).getByText('저장했어요').first()).toBeVisible();
  await expect(pill(page)).toHaveCount(0);
});

for (const size of [32, 64]) {
  test(`places the pill on all four edges with the ${size}px mate and updates its position`, async ({
    page,
    context,
    extensionId,
  }) => {
    await page.setViewportSize({ width: 900, height: 600 });
    await signIn(page, extensionId);
    const background = await worker(context);
    await background.evaluate(
      (size) => chrome.storage.sync.set({ 'settings.mate.size': size }),
      size,
    );
    await visit(page);
    await expect(mate(page)).toHaveCSS('width', `${size}px`);
    await mate(page).click();
    await save(page).click();
    await expect(pill(page)).toHaveCount(1);

    for (const edge of ['top', 'left', 'bottom', 'right'] as const) {
      const position = { edge, anchor: 'start', px: 120, v: 1 } satisfies MatePosition;
      await background.evaluate(
        (position) => chrome.storage.local.set({ 'mate.position': position }),
        position,
      );
      await expect(liner(page)).toHaveAttribute('data-side', edge === 'top' ? 'below' : 'above');
      await expect(stage(page)).toHaveCSS(
        edge === 'left' || edge === 'right' ? 'top' : 'left',
        '120px',
      );
      const box = (await pill(page).boundingBox())!;
      const body = (await mate(page).boundingBox())!;
      const stageBox = (await stage(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(8);
      expect(box.x + box.width).toBeLessThanOrEqual(892.01);
      if (edge === 'top') expect(box.y).toBe(body.y + body.height + 4);
      else expect(stageBox.y - box.y).toBe(size === 32 ? 28 : 24);
      if (edge === 'top' || edge === 'bottom')
        expect(box.x + box.width / 2).toBeCloseTo(body.x + body.width / 2, 1);
    }

    const badgeOffset = (await head(page).boundingBox())!.y - (await stage(page).boundingBox())!.y;
    const position = {
      edge: 'right',
      anchor: 'start',
      px: 37 - badgeOffset,
      v: 1,
    } satisfies MatePosition;
    await background.evaluate(
      (position) => chrome.storage.local.set({ 'mate.position': position }),
      position,
    );
    await expect(pill(page)).toHaveCSS('top', '5px');
    await expect(liner(page)).toHaveAttribute('data-side', 'above');
    await page.setViewportSize({ width: 820, height: 600 });
    await expect
      .poll(async () => {
        const { x, width } = (await pill(page).boundingBox())!;
        const body = (await mate(page).boundingBox())!;
        const centered = body.x + (body.width - width) / 2;
        return x - Math.min(centered, 812 - width);
      })
      .toBeCloseTo(0, 1);
    const nextSize = size === 32 ? 64 : 32;
    await background.evaluate(
      (size) => chrome.storage.sync.set({ 'settings.mate.size': size }),
      nextSize,
    );
    await expect(mate(page)).toHaveCSS('width', `${nextSize}px`);
    const box = (await pill(page).boundingBox())!;
    const body = (await mate(page).boundingBox())!;
    const nextHead = (await head(page).boundingBox())!;
    const expected = nextHead.y - 28 >= 8 ? nextHead.y - 32 : body.y + body.height + 4;
    expect(box.y).toBe(expected);
  });
}

for (const accent of ['gray', 'pink', 'blue']) {
  test(`draws the settled pill with the ${accent} tokens and dimensions in both themes`, async ({
    page,
    context,
    extensionId,
  }) => {
    await signIn(page, extensionId);
    await (
      await worker(context)
    ).evaluate(
      (accent) => chrome.storage.sync.set({ 'settings.appearance.accent': accent }),
      accent,
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await visit(page);
    await mate(page).click();
    await save(page).click();
    const badge = pill(page).locator('.archived-pill-badge');
    const surface = pill(page).locator('.archived-pill-surface');
    const row = pill(page).locator('.archived-pill-row');
    await expect(pill(page)).toHaveCSS('height', '28px');
    await expect(pill(page)).toHaveCSS('font-size', '11px');
    await expect(pill(page)).toHaveCSS('line-height', '15px');
    await expect(pill(page)).toHaveCSS('font-weight', '600');
    await expect(badge).toHaveCSS('width', '16px');
    await expect(badge).toHaveCSS('height', '16px');
    await expect(badge).toHaveCSS('border-radius', '50%');
    await expect(row).toHaveCSS('padding-left', '6px');
    await expect(row).toHaveCSS('padding-right', '10px');
    await expect(row).toHaveCSS('gap', '5px');
    await expect(surface).toHaveCSS('box-shadow', 'none');
    await expect(surface).toHaveCSS('border-width', '1px');
    await expect(surface).toHaveCSS('border-radius', '14px');
    const ring = badge.locator('.archived-pill-ring');
    const tick = badge.locator('.archived-pill-tick');
    await expect(ring).toHaveCSS('stroke-width', '3px');
    await expect(tick).toHaveCSS('stroke-width', '3.25px');
    const backgrounds: string[] = [];
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.locator('main').evaluate((element, theme) => {
        element.style.background = theme === 'light' ? 'white' : '#141414';
      }, theme);
      const themed = page.locator(
        `[data-theme="${theme}"][data-accent="${accent}"] .archived-pill`,
      );
      await expect(themed).toHaveCount(1);
      const expected = await themeColor(
        surface,
        theme === 'light' ? '--card' : '--surface-elevated',
      );
      backgrounds.push(expected);
      await expect(surface).toHaveCSS('background-color', expected);
      await expect(badge).toHaveCSS('background-color', expected);
      await expect(surface).toHaveCSS('border-top-color', await themeColor(surface, '--border'));
      await expect(themed).toHaveCSS('color', await themeColor(themed, '--foreground'));
      const green = await themeColor(badge, '--success');
      await expect(ring).toHaveCSS('stroke', green);
      await expect(tick).toHaveCSS('stroke', green);
    }
    expect(backgrounds[0]).not.toBe(backgrounds[1]);
  });
}
