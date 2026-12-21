import { cp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, type BrowserContext, type CDPSession, type Page } from '@playwright/test';
import { settingsKeys } from '../../src/features/settings/settings-keys';
import {
  dialog,
  expect,
  mate,
  mockOrigin,
  popupUrl,
  stage,
  test,
  worker,
} from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

const fixture = `${mockOrigin}/fixture/links/entries`;
const linkTitle = 'Winter camping checklist';
const saveTitle = (page: Page) => page.getByRole('textbox', { name: '제목' });
const search = (page: Page) => page.getByRole('combobox', { name: '링크 검색' });
const preview = (page: Page) => page.locator('.saved-preview');
const hiddenSites = (context: BrowserContext, sites: string[]) =>
  writeSettings(context, { [settingsKeys.hiddenSites]: sites });
const display = (context: BrowserContext, value: string) =>
  writeSettings(context, { [settingsKeys.display]: value });

async function writeSettings(context: BrowserContext, values: Record<string, unknown>) {
  await (await worker(context)).evaluate((values) => chrome.storage.sync.set(values), values);
}

async function signIn(context: BrowserContext, extensionId: string) {
  const auth = await context.newPage();
  const authUrl = `chrome-extension://${extensionId}/dev-auth.html`;
  await auth.goto(authUrl);
  await expect(auth.getByRole('status')).toHaveText('로그인 안 됨');
  await auth.goto(`${mockOrigin}/fixture/login`);
  await auth.goto(authUrl);
  await auth.evaluate(() => chrome.runtime.sendMessage({ type: 'dev/auth-refresh' }));
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  await auth.close();
}

async function send(page: Page, type: 'mate/ping' | 'mate/summon') {
  await page.bringToFront();
  return (await worker(page.context())).evaluate(async (type) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) throw new Error('Missing source tab');
    return chrome.tabs.sendMessage(tab.id, { type }, { frameId: 0 });
  }, type);
}

type Entry = 'save-page' | 'save-link-under-cursor' | 'menu-link' | 'search-links';

async function enter(page: Page, entry: Entry) {
  await page.bringToFront();
  await (
    await worker(page.context())
  ).evaluate(async (entry) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) throw new Error('Missing source tab');
    if (entry === 'menu-link') {
      const linkUrl = new URL('/fixture/links/article', tab.url);
      linkUrl.hostname = '127.0.0.1';
      const menu = chrome.contextMenus.onClicked as typeof chrome.contextMenus.onClicked & {
        dispatch(info: { menuItemId: string; linkUrl: string }, target: typeof tab): void;
      };
      menu.dispatch({ menuItemId: 'save-link', linkUrl: linkUrl.href }, tab);
    } else {
      const commands = chrome.commands.onCommand as typeof chrome.commands.onCommand & {
        dispatch(command: string, target: typeof tab): void;
      };
      commands.dispatch(entry, tab);
    }
  }, entry);
}

async function inspectPopup(context: BrowserContext, extensionId: string) {
  const inspector = await context.newPage();
  await inspector.goto(`chrome-extension://${extensionId}/options.html`);
  return {
    count: () => inspector.evaluate(() => chrome.extension.getViews({ type: 'popup' }).length),
    title: () =>
      inspector.evaluate(() => {
        const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
        return popup?.document.querySelector<HTMLInputElement>('[data-save-title]')?.value;
      }),
    hasSearch: () =>
      inspector.evaluate(() => {
        const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
        return popup?.document.activeElement?.matches('.search-input');
      }),
    close: () =>
      inspector.evaluate(() => {
        const [popup] = chrome.extension.getViews({ type: 'popup' }) as unknown as Window[];
        popup?.close();
      }),
  };
}

async function advanceTime(clock: CDPSession, budget: number) {
  const elapsed = new Promise<void>((resolve) =>
    clock.once('Emulation.virtualTimeBudgetExpired', resolve),
  );
  await clock.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget });
  await elapsed;
}

function savedLink(url: string, id: number) {
  return {
    id,
    url,
    createdAt: '2026-01-01T00:00:00Z',
    folderId: null,
    folderName: null,
    folderEmoji: null,
    actionCounts: { open: 0 },
  };
}

test('hides the mate and saved preview on the same host, then restores them live', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const sameHost = await context.newPage();
  const otherHost = await context.newPage();
  const sameUrl = `${mockOrigin}/fixture/links/other`;
  const otherUrl = fixture.replace('localhost', '127.0.0.1');
  mockApi.indexDatasets.set('A', {
    folders: [],
    links: [savedLink(fixture, 1), savedLink(sameUrl, 2), savedLink(otherUrl, 3)],
  });
  await signIn(context, extensionId);
  await sameHost.emulateMedia({ reducedMotion: 'reduce' });
  await Promise.all([page.goto(fixture), sameHost.goto(sameUrl), otherHost.goto(otherUrl)]);
  for (const tab of [page, sameHost, otherHost]) await expect(preview(tab)).toBeVisible();
  await page.bringToFront();
  await mate(page).click();
  await expect(dialog(page)).toBeVisible();
  await stage(page).evaluate((element) => {
    const observer = new MutationObserver(() => {
      if (element.getAttribute('data-state') === 'sleep') {
        document.body.dataset.sawSleep = 'true';
        observer.disconnect();
      }
    });
    observer.observe(element, { attributes: true, attributeFilter: ['data-state'] });
  });

  await hiddenSites(context, ['localhost']);
  await expect(page.locator('body')).toHaveAttribute('data-saw-sleep', 'true');
  await expect(dialog(page)).toHaveCount(0);
  for (const tab of [page, sameHost]) {
    await expect(mate(tab)).toHaveCount(0);
    await expect(preview(tab)).toHaveCount(0);
    await expect
      .poll(() => send(tab, 'mate/ping'))
      .toEqual({ mounted: false, reason: 'site-hidden', host: 'localhost' });
  }
  await expect(preview(otherHost)).toBeVisible();
  await page.reload();
  await expect
    .poll(() => send(page, 'mate/ping').catch(() => undefined))
    .toEqual({
      mounted: false,
      reason: 'site-hidden',
      host: 'localhost',
    });

  await hiddenSites(context, []);
  await expect(preview(page)).toBeVisible();
  await expect(preview(sameHost)).toBeVisible();
  await hiddenSites(context, ['localhost']);
  await display(context, 'summoned');
  await hiddenSites(context, []);
  await expect.poll(() => send(page, 'mate/ping')).toEqual({ mounted: false, reason: 'summoned' });
});

test('turns the mate and page entries off while keeping toolbar save and search available', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  await signIn(context, extensionId);
  await writeSettings(context, { [settingsKeys.character]: 'linky-gray' });
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html#mate`);
  const toggle = options.getByRole('switch', { name: '메이트', exact: true });
  await expect(toggle).toBeChecked();
  await expect(options.getByRole('radiogroup', { name: '메이트 색' })).toBeVisible();
  const service = await worker(context);
  const hasMenu = () =>
    service.evaluate(() =>
      chrome.contextMenus.update('save-link', {}).then(
        () => true,
        () => false,
      ),
    );
  await expect.poll(hasMenu).toBe(true);

  await page.goto(fixture);
  await mate(page).click();
  await expect(dialog(page)).toBeVisible();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  for (const name of ['메이트 고르기', '메이트 색', '메이트 크기', '표시 방식']) {
    await expect(options.getByRole('radiogroup', { name })).toHaveCount(0);
  }
  await expect(options.getByRole('region', { name: '숨긴 사이트' })).toHaveCount(0);
  await expect(page.locator('arcalinki-mate')).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(hasMenu).toBe(false);

  await service.evaluate(() => {
    const audit = { lookups: 0, popupCalls: 0 };
    Object.assign(globalThis, { mateDisabledAudit: audit });
    chrome.runtime.onMessage.addListener((message: { type?: string }, sender) => {
      if (message.type === 'url-index/lookup' && sender.tab) audit.lookups++;
    });
    chrome.action.openPopup = new Proxy(chrome.action.openPopup, {
      apply(target, receiver, args) {
        audit.popupCalls++;
        return Reflect.apply(target, receiver, args);
      },
    });
  });
  await writeSettings(context, { [settingsKeys.hiddenSites]: ['localhost'] });
  await page.reload();
  await page.evaluate(() => history.pushState({}, '', '?disabled=1'));
  for (const entry of [
    'save-page',
    'save-link-under-cursor',
    'menu-link',
    'search-links',
  ] as const) {
    await enter(page, entry);
  }
  expect(await service.evaluate(() => Reflect.get(globalThis, 'mateDisabledAudit'))).toEqual({
    lookups: 0,
    popupCalls: 0,
  });
  await expect(page.locator('arcalinki-mate')).toHaveCount(0);

  const opened = context.waitForEvent('page');
  await service.evaluate(
    (url) => chrome.tabs.create({ url, active: false }),
    popupUrl(extensionId),
  );
  const toolbar = await opened;
  await expect(saveTitle(toolbar)).toHaveValue('Entry fixture');
  await expect(toolbar.locator('.popup-hidden-site')).toHaveCount(0);
  await toolbar.getByRole('button', { name: '검색' }).click();
  await expect(search(toolbar)).toBeFocused();
  await toolbar.getByRole('button', { name: '검색' }).click();
  await toolbar.getByRole('button', { name: '저장', exact: true }).click();
  await expect.poll(() => mockApi.saveRequests.filter(({ body }) => body).length).toBe(1);
  expect(mockApi.saveRequests.find(({ body }) => body)?.body).toMatchObject({
    title: 'Entry fixture',
    url: `${fixture}?disabled=1`,
  });
  await expect(page.locator('arcalinki-mate')).toHaveCount(0);

  await toolbar.close();
  await writeSettings(context, { [settingsKeys.hiddenSites]: [] });
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(options.getByRole('radiogroup', { name: '메이트 색' })).toBeVisible();
  await expect(mate(page)).toBeVisible();
  await expect(page).toHaveURL(`${fixture}?disabled=1`);
  await expect.poll(hasMenu).toBe(true);
  await expect
    .poll(() => service.evaluate(() => Reflect.get(globalThis, 'mateDisabledAudit').lookups))
    .toBeGreaterThan(0);
});

test('uses the popup for hidden-site entries and for a tab without content', async ({
  page,
  context,
  extensionId,
}) => {
  await signIn(context, extensionId);
  await display(context, 'summoned');
  await hiddenSites(context, ['localhost']);
  const popup = await inspectPopup(context, extensionId);
  await page.goto(fixture);
  await expect
    .poll(() => send(page, 'mate/ping').catch(() => undefined))
    .toEqual({
      mounted: false,
      reason: 'site-hidden',
      host: 'localhost',
    });

  for (const input of ['save-page', 'save-link-under-cursor', 'menu-link'] as const) {
    await enter(page, input);
    await expect.poll(popup.title).toBe('Entry fixture');
    await expect(mate(page)).toHaveCount(0);
    await popup.close();
    await expect.poll(popup.count).toBe(0);
  }
  await enter(page, 'search-links');
  await expect.poll(popup.hasSearch).toBe(true);
  await expect(mate(page)).toHaveCount(0);
  await popup.close();
  await expect.poll(popup.count).toBe(0);

  await page.goto('chrome://version/');
  await enter(page, 'save-page');
  await expect.poll(popup.count).toBe(1);
});

test('does not open the popup when a link is absent or the mate is being dragged', async ({
  page,
  context,
  extensionId,
}) => {
  const popup = await inspectPopup(context, extensionId);
  await page.goto(fixture);
  await page.bringToFront();
  await expect(mate(page)).toBeVisible();
  await page.locator('#section').hover();
  await enter(page, 'save-link-under-cursor');
  expect(await popup.count()).toBe(0);
  await expect(dialog(page)).toHaveCount(0);

  const box = (await mate(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 40, box.y, { steps: 5 });
  await expect(stage(page)).toHaveAttribute('data-state', 'dragging');
  await enter(page, 'save-page');
  expect(await popup.count()).toBe(0);
  await expect(dialog(page)).toHaveCount(0);
  await page.mouse.up();
});

test('starts hidden on new documents and preserves a summon across a same-document navigation', async ({
  page,
  context,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await display(context, 'summoned');
  await page.goto(fixture);
  const waiting = { mounted: false, reason: 'summoned' };
  await expect.poll(() => send(page, 'mate/ping').catch(() => undefined)).toEqual(waiting);
  await page.getByRole('textbox', { name: 'Text' }).click();
  await page.mouse.wheel(0, 300);
  await expect(mate(page)).toHaveCount(0);
  expect(await send(page, 'mate/summon')).toEqual({ shown: true });
  await expect(mate(page)).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await page.evaluate(() => history.pushState({}, '', '?next=1'));
  await expect(page).toHaveURL(/\?next=1$/);
  await expect(mate(page)).toBeVisible();
  const clock = await context.newCDPSession(page);
  try {
    await advanceTime(clock, 31_000);
    await expect(mate(page)).toHaveCount(0);
  } finally {
    await clock.send('Emulation.setVirtualTimePolicy', { policy: 'advance' });
    await clock.detach();
  }
  await send(page, 'mate/summon');
  await page.reload();
  await expect.poll(() => send(page, 'mate/ping').catch(() => undefined)).toEqual(waiting);
  await send(page, 'mate/summon');
  await page.goto(`${mockOrigin}/fixture/links/other`);
  await expect.poll(() => send(page, 'mate/ping').catch(() => undefined)).toEqual(waiting);
});

test('keeps a hidden site across browser restarts', async ({ build }, testInfo) => {
  const extension = resolve(`.output/chrome-mv3-${build}`);
  const profile = testInfo.outputPath('hidden-site-profile');
  for (const firstRun of [true, false]) {
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    try {
      const page = context.pages()[0] ?? (await context.newPage());
      if (firstRun) await hiddenSites(context, ['localhost']);
      await page.goto(fixture);
      await expect
        .poll(() => send(page, 'mate/ping').catch(() => undefined))
        .toEqual({
          mounted: false,
          reason: 'site-hidden',
          host: 'localhost',
        });
      await expect(mate(page)).toHaveCount(0);
    } finally {
      await context.close();
    }
  }
});

test('uses the default mate and display when the stored settings are invalid', async ({
  page,
  context,
}) => {
  await writeSettings(context, {
    [settingsKeys.character]: 'unknown',
    [settingsKeys.size]: 48,
    [settingsKeys.display]: 'unknown',
    [settingsKeys.hiddenSites]: ['http://localhost'],
  });
  await page.goto(fixture);
  await expect(mate(page)).toBeVisible();
  await expect(mate(page)).toHaveCSS('background-image', /mini\/32\/atlas\.png/);
});

for (const entry of ['save-page', 'save-link-under-cursor', 'menu-link', 'search-links'] as const) {
  test(`carries the first ${entry} input through a fresh summon`, async ({
    page,
    context,
    extensionId,
  }) => {
    await signIn(context, extensionId);
    await display(context, 'summoned');
    await (
      await worker(context)
    ).evaluate(() =>
      chrome.storage.local.set({
        'mate.position': { edge: 'left', anchor: 'start', px: 144, v: 1 },
      }),
    );
    await page.emulateMedia({
      reducedMotion: entry === 'search-links' ? 'reduce' : 'no-preference',
    });
    await page.goto(fixture);
    await expect
      .poll(() => send(page, 'mate/ping').catch(() => undefined))
      .toEqual({
        mounted: false,
        reason: 'summoned',
      });
    if (entry === 'save-link-under-cursor') await page.locator('#article').hover();
    if (entry === 'menu-link') await page.locator('#article').click({ button: 'right' });

    await enter(page, entry);
    await expect(mate(page)).toBeVisible();
    await expect(stage(page)).toHaveCSS('left', '8px');
    await expect(stage(page)).toHaveCSS('top', '144px');
    if (entry === 'search-links') await expect(search(page)).toBeFocused();
    else
      await expect(saveTitle(page)).toHaveValue(
        entry === 'save-page' ? 'Entry fixture' : linkTitle,
      );
  });
}

test('switches to summon-only live and holds the mate for the bubble, preview and pointer', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { folders: [], links: [savedLink(fixture, 1)] });
  await signIn(context, extensionId);
  const other = await context.newPage();
  await other.goto(`${mockOrigin}/fixture/links/other`);
  await expect(mate(other)).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(fixture);
  await page.bringToFront();
  await expect(preview(page)).toBeVisible();
  await mate(page).click();
  await expect(dialog(page)).toBeVisible();
  await display(context, 'summoned');
  await expect(mate(other)).toHaveCount(0);
  const clock = await context.newCDPSession(page);
  try {
    await advanceTime(clock, 31_000);
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await page.locator('#section').hover();
    await advanceTime(clock, 29_000);
    await expect(mate(page)).toBeVisible();

    await preview(page).hover();
    await advanceTime(clock, 31_000);
    await expect(mate(page)).toBeVisible();
    await mate(page).hover();
    await advanceTime(clock, 31_000);
    await expect(mate(page)).toBeVisible();
    await page.locator('#section').hover();
    await advanceTime(clock, 29_000);
    await mate(page).focus();
    await mate(page).press('Shift');
    await advanceTime(clock, 29_000);
    await expect(mate(page)).toBeVisible();
    await advanceTime(clock, 2_000);
    await expect(mate(page)).toHaveCount(0);
  } finally {
    await clock.detach();
  }
  await display(context, 'always');
  await expect(mate(page)).toBeVisible();
  await expect(mate(other)).toBeVisible();
});

test('does not dismiss a summoned mate while a save is pending', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const saving = Promise.withResolvers<void>();
  mockApi.saveBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links' ? saving.promise : Promise.resolve();
  await signIn(context, extensionId);
  await display(context, 'summoned');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(fixture);
  await expect
    .poll(() => send(page, 'mate/ping').catch(() => undefined))
    .toEqual({
      mounted: false,
      reason: 'summoned',
    });
  const clock = await context.newCDPSession(page);
  try {
    await enter(page, 'save-page');
    await dialog(page).getByRole('button', { name: '저장', exact: true }).click();
    await expect(stage(page)).toHaveAttribute('data-state', 'saving');
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await page.locator('#section').hover();
    await advanceTime(clock, 31_000);
    await expect(stage(page)).toHaveAttribute('data-state', 'saving');
    await expect(mate(page)).toBeVisible();
    saving.resolve();
    await expect(stage(page)).not.toHaveAttribute('data-state', 'saving');
    await advanceTime(clock, 31_000);
    await expect(mate(page)).toHaveCount(0);
  } finally {
    saving.resolve();
    await clock.detach();
  }
});

test('opens the popup for save and search when a summoned sprite cannot load', async ({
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
    const extensionId = new URL((await worker(context)).url()).hostname;
    await signIn(context, extensionId);
    await writeSettings(context, {
      [settingsKeys.display]: 'summoned',
      [settingsKeys.character]: 'linky-blue',
    });
    const popup = await inspectPopup(context, extensionId);
    await page.goto(fixture);
    await expect
      .poll(() => send(page, 'mate/ping').catch(() => undefined))
      .toEqual({
        mounted: false,
        reason: 'summoned',
      });
    await enter(page, 'save-page');
    await expect.poll(popup.title).toBe('Entry fixture');
    await expect(mate(page)).toHaveCount(0);
    await popup.close();
    await expect.poll(popup.count).toBe(0);

    await enter(page, 'search-links');
    await expect.poll(popup.hasSearch).toBe(true);
    await expect(mate(page)).toHaveCount(0);
    await popup.close();
    await expect.poll(popup.count).toBe(0);

    expect(await send(page, 'mate/ping')).toEqual({ mounted: false, reason: 'summoned' });
    await writeSettings(context, { [settingsKeys.character]: 'linky-pink' });
    expect(await send(page, 'mate/ping')).toEqual({ mounted: false, reason: 'summoned' });
    expect(await send(page, 'mate/summon')).toEqual({ shown: true });
    await expect(mate(page)).toBeVisible();
  } finally {
    await context.close();
  }
});
