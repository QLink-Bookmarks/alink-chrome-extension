import smallSprite from '../../public/mates/characters/mini/32/sprite.json' with { type: 'json' };
import type { BrowserContext, Page } from '@playwright/test';
import type { MatePosition } from '../../src/features/mate/position';
import {
  checking,
  dialog,
  expect,
  failedTitle,
  login,
  mate,
  mockOrigin,
  mockWeb,
  openPage,
  stage,
  test,
  title,
  webOrigin,
  worker,
} from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

test.use({ trace: 'off' });

test('opens beside the mate, holds its active frame and preserves outside input', async ({
  page,
  context,
}) => {
  await openPage(page);
  await expect(stage(page)).toHaveAttribute('data-state', 'standing');
  await mate(page).click();
  await expect(dialog(page)).toHaveAccessibleName(title);
  await expect(dialog(page)).not.toHaveAttribute('aria-describedby');
  await expect(dialog(page).locator('.mate-bubble-scroll').getByRole('button')).toHaveCount(1);
  await expect(dialog(page).locator('.mate-bubble-tail')).toBeVisible();
  const active = smallSprite.frames.find(
    ({ index }) => index === smallSprite.animations.active.frames.at(-1),
  )!;
  await mate(page).hover();
  const cdp = await context.newCDPSession(page);
  const elapsed = new Promise<void>((resolve) =>
    cdp.once('Emulation.virtualTimeBudgetExpired', resolve),
  );
  await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget: 125_000 });
  await elapsed;
  await cdp.detach();
  await expect(stage(page)).toHaveAttribute('data-state', 'active');
  await expect(mate(page)).toHaveCSS('background-position', `${-active.x}px ${-active.y}px`);
  await expect(stage(page).locator('[data-mate-rays]')).toBeHidden();
  await dialog(page).getByRole('heading').click();
  await expect(dialog(page)).toBeVisible();
  await page.getByRole('textbox').click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('textbox')).toBeFocused();
  await expect(stage(page)).toHaveAttribute('data-state', 'standing');
});

async function watchBubble(page: Page, context: BrowserContext) {
  const session = await context.newCDPSession(page);
  let world: number | undefined;
  session.on('Runtime.executionContextCreated', ({ context }) => {
    if (context.origin.startsWith('chrome-extension://')) world = context.id;
  });
  await session.send('Runtime.enable');
  expect(world).toBeDefined();
  const run = (expression: string) =>
    session.send('Runtime.evaluate', {
      contextId: world,
      expression,
      returnByValue: true,
    });
  await run(`
    globalThis.bubbleProbe = { listeners: {}, messages: [] };
    for (const [target, name] of [[document, 'document'], [window, 'window']]) {
      const add = target.addEventListener.bind(target);
      target.addEventListener = (type, listener, options) => {
        const key = name + ':' + type;
        if (['document:pointerdown', 'document:visibilitychange', 'window:focus'].includes(key)) {
          bubbleProbe.listeners[key] = !options.signal.aborted;
          options.signal.addEventListener('abort', () => { bubbleProbe.listeners[key] = false; });
        }
        return add(type, listener, options);
      };
    }
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = (message, ...args) => {
      bubbleProbe.messages.push(message);
      return send(message, ...args);
    };
  `);
  return run;
}

test('sends only the auth message and removes open-only page listeners', async ({
  page,
  context,
}) => {
  await openPage(page);
  const run = await watchBubble(page, context);
  await mate(page).click();
  await expect(login(page)).toBeVisible();
  const attached = await run('bubbleProbe');
  expect(attached.result.value).toEqual({
    listeners: {
      'document:pointerdown': true,
      'document:visibilitychange': true,
      'window:focus': true,
    },
    messages: [{ type: 'auth/get-state', fresh: true }],
  });
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  const detached = await run('bubbleProbe.listeners');
  expect(detached.result.value).toEqual({
    'document:pointerdown': false,
    'document:visibilitychange': false,
    'window:focus': false,
  });
});

test('traps Tab, restores focus with the input modality and leaves capture-phase Esc intact', async ({
  page,
}) => {
  await openPage(page);
  await page.evaluate(() => {
    for (const capture of [true, false]) {
      document.addEventListener(
        'keydown',
        (event) => {
          if (event.key !== 'Escape') return;
          const key = capture ? 'captureEscape' : 'bubbleEscape';
          document.body.dataset[key] = String(Number(document.body.dataset[key] ?? 0) + 1);
        },
        capture,
      );
    }
  });
  await mate(page).focus();
  await page.keyboard.press('Space');
  await expect(login(page)).toBeFocused();
  await expect(login(page)).toHaveClass(/focus-visible:ring/);
  await expect(page.locator('button:focus-visible')).toHaveCount(1);
  await expect(mate(page)).toHaveAttribute('tabindex', '-1');
  await expect(mate(page)).toHaveAttribute('aria-expanded', 'true');
  const settings = dialog(page).getByRole('button', { name: '메이트 설정' });
  const hide = dialog(page).getByRole('button', { name: '이 사이트에서 숨기기' });
  const close = dialog(page).getByRole('button', { name: '닫기' });
  for (const target of [settings, hide, close, login(page)]) {
    await page.keyboard.press('Tab');
    await expect(target).toBeFocused();
  }
  for (const target of [close, hide, settings, login(page)]) {
    await page.keyboard.press('Shift+Tab');
    await expect(target).toBeFocused();
  }
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(mate(page)).toBeFocused();
  await expect(mate(page)).toHaveCSS('outline-width', '2px');
  await expect(mate(page)).toHaveAttribute('tabindex', '0');
  await expect(page.locator('body')).toHaveAttribute('data-capture-escape', '1');
  await expect(page.locator('body')).not.toHaveAttribute('data-bubble-escape');
  await mate(page).click();
  await expect(login(page)).toBeFocused();
  await expect(page.locator('button:focus-visible')).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(settings).toBeFocused();
  await expect(settings).toHaveCSS('outline-width', '2px');
  await expect(dialog(page)).toHaveAttribute('data-keyboard', 'true');
  await mate(page).click();
  await expect(dialog(page)).toBeHidden();
  await expect(mate(page)).toBeFocused();
  await expect(mate(page)).toHaveCSS('outline-style', 'none');
  await expect(mate(page)).toHaveCSS('box-shadow', 'none');
  await expect(stage(page)).toHaveAttribute('data-state', 'hover');
});

test('follows positions from another tab, supports both sizes and reflows in a tight viewport', async ({
  page,
  context,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1000, height: 640 });
  await openPage(page);
  await mate(page).click();
  await expect(dialog(page)).toBeVisible();
  const background = await worker(context);
  for (const size of [32, 64]) {
    await background.evaluate(
      (value) => chrome.storage.sync.set({ 'settings.mate.size': value }),
      size,
    );
    await expect(mate(page)).toHaveCSS('width', `${size}px`);
    for (const edge of ['left', 'right', 'top', 'bottom'] as const) {
      const position = { edge, anchor: 'start', px: 240, v: 1 } satisfies MatePosition;
      await background.evaluate(
        (value) => chrome.storage.local.set({ 'mate.position': value }),
        position,
      );
      await expect(dialog(page)).toHaveAttribute('data-side', edge);
      const card = (await dialog(page).boundingBox())!;
      const rail = (await stage(page).boundingBox())!;
      const body = (await mate(page).boundingBox())!;
      const tail = (await dialog(page).locator('.mate-bubble-tail').boundingBox())!;
      if (edge === 'left' || edge === 'right') {
        expect(edge === 'left' ? card.x - rail.x - rail.width : rail.x - card.x - card.width).toBe(
          8,
        );
        expect(tail.y + tail.height / 2).toBeCloseTo(body.y + body.height / 2);
      } else {
        expect(edge === 'top' ? card.y - rail.y - rail.height : rail.y - card.y - card.height).toBe(
          8,
        );
        expect(tail.x + tail.width / 2).toBeCloseTo(body.x + body.width / 2);
      }
    }
  }
  await background.evaluate(() =>
    Promise.all([
      chrome.storage.sync.set({ 'settings.mate.size': 32 }),
      chrome.storage.local.set({ 'mate.position': { edge: 'right', anchor: 'end', px: 8, v: 1 } }),
    ]),
  );
  await expect(mate(page)).toHaveCSS('width', '32px');
  await expect(dialog(page)).toHaveAttribute('data-side', 'right');
  await expect(dialog(page).locator('.mate-bubble-tail')).toBeHidden();
  const corner = (await dialog(page).boundingBox())!;
  const rail = (await stage(page).boundingBox())!;
  expect(corner.y + corner.height).toBe(640 - 8);
  expect(rail.x - corner.x - corner.width).toBe(8);
  await page.setViewportSize({ width: 320, height: 140 });
  await expect(dialog(page)).toHaveCSS('width', '304px');
  await expect(dialog(page)).toHaveCSS('animation-name', 'none');
  expect((await dialog(page).boundingBox())!.height).toBeLessThanOrEqual(124);
  await background.evaluate(() => chrome.storage.sync.set({ 'settings.mate.visible': false }));
  await expect(dialog(page)).toHaveCount(0);
  await expect(mate(page)).toHaveCount(0);
});

test('dismisses on drag and fullscreen, survives scrolling and resets on navigation', async ({
  page,
}) => {
  await openPage(page);
  await mate(page).click();
  await expect(dialog(page)).toBeVisible();
  await page.mouse.wheel(0, 400);
  await expect(dialog(page)).toBeVisible();
  const box = (await mate(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 50, box.y, { steps: 4 });
  await expect(dialog(page)).toBeHidden();
  await page.mouse.up();
  await mate(page).click();
  await expect(dialog(page)).toBeVisible();
  await page.locator('main').evaluate((element) => element.requestFullscreen());
  await expect(dialog(page)).toBeHidden();
  await expect(mate(page)).toBeHidden();
  await page.evaluate(() => document.exitFullscreen());
  await expect(mate(page)).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await mate(page).click();
  await expect(dialog(page)).toBeVisible();
  await page.reload();
  await expect(mate(page)).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
});

test('reuses the login tab, preserves the open panel after cancellation and closes on login', async ({
  page,
  context,
}) => {
  await mockWeb(context);
  await openPage(page);
  await expect(mate(page)).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(mate(page)).toHaveAttribute('aria-expanded', 'false');
  await mate(page).click();
  await expect(login(page)).toBeVisible();
  const openLogin = async () => {
    const created = context.waitForEvent('page');
    await login(page).click();
    const next = await created;
    await expect(next).toHaveURL(`${webOrigin}/login`);
    return next;
  };
  const cancelled = await openLogin();
  await expect(dialog(page)).toBeVisible();
  await page.bringToFront();
  await login(page).click();
  await expect
    .poll(async () => {
      const service = await worker(context);
      return service.evaluate(
        async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id,
      );
    })
    .toBe(
      await (
        await worker(context)
      ).evaluate(
        async () => (await chrome.storage.session.get('auth.signInTabId'))['auth.signInTabId'],
      ),
    );
  expect(context.pages().filter((tab) => tab.url() === `${webOrigin}/login`)).toEqual([cancelled]);
  await cancelled.close();
  await page.bringToFront();
  await expect(dialog(page)).toHaveAccessibleName(title);
  const web = await openLogin();
  await web.goto(`${mockOrigin}/fixture/login`);
  const cooldownUntil = Date.now() + 5_000;
  await expect.poll(() => Date.now() >= cooldownUntil, { timeout: 7_000 }).toBe(true);
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(dialog(page)).toHaveCount(0);
  await expect(mate(page)).toBeFocused();
  await expect(mate(page)).toHaveCSS('outline-style', 'none');
  await expect(mate(page)).toHaveCSS('box-shadow', 'none');
  await expect(mate(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(mate(page)).toHaveAttribute('aria-haspopup', 'dialog');
  const run = await watchBubble(page, context);
  await mate(page).click();
  await expect(dialog(page).getByRole('textbox', { name: '제목' })).toBeFocused();
  await expect(dialog(page).getByRole('button', { name: '저장', exact: true })).toBeEnabled();
  expect((await run('bubbleProbe.messages')).result.value).toEqual([{ type: 'save/options' }]);
});

test.describe('initial check', () => {
  test.use({ initialRefresh: { delay: 1200, behavior: 'server' } });

  test('keeps the same dialog through the skeleton, spinner and failure, then rechecks', async ({
    page,
    context,
    mockApi,
  }) => {
    await mockWeb(context);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openPage(page);
    await mate(page).click();
    await expect(dialog(page)).toHaveAccessibleName('ArcaLinki 메이트');
    await expect(dialog(page).locator('.animate-pulse')).toHaveCSS('animation-name', 'none');
    const initial = (await dialog(page).boundingBox())!;
    await expect(dialog(page).getByRole('status')).toHaveText(checking);
    expect(await dialog(page).boundingBox()).toEqual(initial);
    await expect(dialog(page).getByRole('alert')).toHaveText(
      `${failedTitle}잠시 뒤 메이트를 다시 눌러 확인해주세요`,
    );
    await expect(dialog(page)).toHaveAccessibleDescription(
      '잠시 뒤 메이트를 다시 눌러 확인해주세요',
    );
    const failed = (await dialog(page).boundingBox())!;
    expect(failed).toEqual({ ...initial, height: initial.height + 22 });
    await page.setViewportSize({ width: 210, height: 140 });
    const scrollArea = dialog(page).locator('.mate-bubble-scroll');
    await expect
      .poll(() => scrollArea.evaluate((el) => el.scrollHeight > el.clientHeight))
      .toBe(true);
    await expect
      .poll(async () => {
        const panel = (await dialog(page).boundingBox())!;
        const rail = (await dialog(page).locator('.option-rail').boundingBox())!;
        return rail.y - panel.y - panel.height;
      })
      .toBeGreaterThanOrEqual(8);
    await expect(dialog(page).getByRole('button', { name: '닫기' })).toBeVisible();
    const opened = context.waitForEvent('page');
    await dialog(page).getByRole('button', { name: 'ArcaLinki 열기' }).click();
    const web = await opened;
    await expect(web).toHaveURL(`${webOrigin}/`);
    await web.close();
    await page.bringToFront();
    await mate(page).click();
    await expect(dialog(page)).toHaveAccessibleName(failedTitle);
    mockApi.behavior.refresh = 'ok';
    mockApi.behavior.refreshDelay = 80;
    await expect
      .poll(
        async () => {
          if (await dialog(page).getByRole('alert').count()) await mate(page).click();
          return await login(page).count();
        },
        { timeout: 9_000, intervals: [500] },
      )
      .toBe(1);
    await expect(dialog(page)).toHaveAccessibleName(title);
  });

  test('dismisses check failure with Escape or an outside press and closes on a signed-in retry', async ({
    page,
    context,
    mockApi,
  }) => {
    await openPage(page);
    const showFailure = async () => {
      await mate(page).click();
      await expect(dialog(page)).toHaveAccessibleName(failedTitle);
    };

    await showFailure();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await showFailure();
    await page.getByRole('textbox').click();
    await expect(dialog(page)).toHaveCount(0);
    await showFailure();

    const web = await context.newPage();
    await web.goto(`${mockOrigin}/fixture/login`);
    await page.bringToFront();
    await expect(dialog(page)).toHaveAccessibleName(failedTitle);
    mockApi.behavior.refresh = 'ok';
    const service = await worker(context);
    await service.evaluate(() => {
      const now = Date.now;
      Date.now = () => now() + 5_001;
    });
    await mate(page).click();
    await expect(dialog(page)).toHaveAccessibleName('ArcaLinki 메이트');
    await expect(dialog(page)).toHaveCount(0);
    await expect(mate(page)).toHaveAttribute('aria-haspopup', 'dialog');
  });
});

test.describe('slow signed-out check', () => {
  test.use({ initialRefresh: { delay: 1500 } });

  test('keeps the card and tail in place when checking becomes signed out', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openPage(page);
    await mate(page).click();
    await expect(dialog(page).locator('.auth-skeleton')).toBeVisible();
    const card = await dialog(page).boundingBox();
    const tail = await dialog(page).locator('.mate-bubble-tail').boundingBox();
    await expect(dialog(page).getByRole('status')).toHaveText(checking);
    expect(await dialog(page).boundingBox()).toEqual(card);
    await expect(dialog(page)).toHaveAccessibleName(title);
    expect(await dialog(page).boundingBox()).toEqual(card);
    expect(await dialog(page).locator('.mate-bubble-tail').boundingBox()).toEqual(tail);
  });
});

test('coalesces concurrent login requests and finds the same tab after the worker stops', async ({
  page,
  context,
  extensionId,
}) => {
  await mockWeb(context);
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  await page.evaluate(() =>
    Promise.all([
      chrome.runtime.sendMessage({ type: 'auth/open-login' }),
      chrome.runtime.sendMessage({ type: 'auth/open-login' }),
    ]),
  );
  const loginTabs = () => context.pages().filter((tab) => tab.url() === `${webOrigin}/login`);
  await expect.poll(() => loginTabs().length).toBe(1);
  const [original] = loginTabs();
  const cdp = await context.newCDPSession(page);
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.stopAllWorkers');
  await cdp.detach();
  await page.bringToFront();
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'auth/open-login' }));
  expect(loginTabs()).toEqual([original]);
  const restarted = await worker(context);
  const selected = await restarted.evaluate(async () => {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    const stored = await chrome.storage.session.get('auth.signInTabId');
    return active?.id === stored['auth.signInTabId'];
  });
  expect(selected).toBe(true);
  await original!.close();
  await expect
    .poll(() =>
      restarted.evaluate(
        async () => (await chrome.storage.session.get('auth.signInTabId'))['auth.signInTabId'],
      ),
    )
    .toBeUndefined();
});
