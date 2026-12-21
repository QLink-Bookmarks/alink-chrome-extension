import type { BrowserContext, Page } from '@playwright/test';
import type { MatePosition } from '../../src/features/mate/position';
import {
  dialog,
  expect,
  login,
  mate,
  mockOrigin,
  mockWeb,
  stage,
  test,
  themeColor,
  webOrigin,
  worker,
} from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

test.use({ trace: 'off' });

const url = `${mockOrigin}/fixture/page/manage`;
const folder = { id: 4, name: '레시피', emoji: '🍳', isShared: true };
const savedAt = '2026-12-07T10:30:00';
const liner = (page: Page) => page.locator('.saved-liner[data-surface="mate"], .saved-preview');
const back = (page: Page) => dialog(page).getByRole('button', { name: '뒤로', exact: true });
const row = (page: Page, name: string) =>
  dialog(page).getByRole('button', { name: new RegExp(`^${name}(?: |$)`) });
const arcalinki = (page: Page) => dialog(page).getByRole('button', { name: 'ArcaLinki에서 열기' });

async function expectManageHeader(page: Page) {
  await expect
    .poll(() =>
      dialog(page)
        .locator('.manage-heading')
        .evaluate((heading) => {
          const bubble = heading.closest('.mate-bubble')!.getBoundingClientRect();
          const title = heading.querySelector('h2')!.getBoundingClientRect();
          const center = (box: DOMRect) => box.top + box.height / 2;
          const headingCenter = center(heading.getBoundingClientRect());
          const buttons = heading.parentElement!.querySelectorAll('button');
          return {
            top: title.top - bubble.top,
            aligned: [...buttons].every(
              (button) => Math.abs(center(button.getBoundingClientRect()) - headingCenter) < 0.1,
            ),
          };
        }),
    )
    .toEqual({ top: 16, aligned: true });
}

function savedLink(id: number, folderId: number | null = folder.id, createdAt = savedAt) {
  return {
    id,
    url,
    createdAt: new Date(createdAt).toISOString(),
    folderId,
    folderName: folderId === null ? null : folder.name,
    folderEmoji: folderId === null ? null : folder.emoji,
    actionCounts: { open: 0 },
  };
}

async function signIn(context: BrowserContext, extensionId: string, waitForIndex = true) {
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login?account=A`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.getByRole('button', { name: '지금 갱신' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  if (waitForIndex) {
    await expect
      .poll(() =>
        auth.evaluate((url) => chrome.runtime.sendMessage({ type: 'manage/links', url }), url),
      )
      .toMatchObject({ status: 'ready' });
  }
  return auth;
}

async function visitSaved(page: Page) {
  await page.goto(url);
  await page.bringToFront();
  await expect(liner(page)).toBeVisible();
}

async function pageShortcut(page: Page) {
  await (
    await worker(page.context())
  ).evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) throw new Error('Missing active tab');
    await chrome.tabs.sendMessage(tab.id, { type: 'save/entry', entry: 'page' }, { frameId: 0 });
  });
}

test('opens a single link menu on demand, shows summaries and resets navigation on close', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  const link = savedLink(1);
  mockApi.indexDatasets.set('A', {
    links: [
      {
        ...link,
        detail: {
          ...link,
          isOwner: true,
          title: '파스타 레시피',
          memo: '가나다라마바사아자차카타파하하하\n둘째 줄',
          actions: [
            { id: 1, title: '재료 사기' },
            { id: 2, title: '완료', completedAt: link.createdAt },
          ],
        },
      },
    ],
    folders: [folder],
  });
  await signIn(context, extensionId);
  mockApi.manageRequests.length = 0;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await visitSaved(page);
  expect(mockApi.manageRequests).toEqual([]);
  await mate(page).click();
  await expect(dialog(page)).toHaveAccessibleName('파스타 레시피');
  await expect(mate(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(stage(page)).toHaveAttribute('data-state', 'active');
  await expect(back(page)).toHaveCount(0);
  await expect(row(page, '저장된 링크 정보')).toContainText('🍳 레시피');
  await expect(row(page, '저장된 링크 정보')).toHaveCSS('box-shadow', 'none');
  await expect(row(page, '액션')).toContainText('미완료 1개');
  await expect(row(page, '메모')).toContainText('가나다라마바사아자차카타파하하…');
  await expect(row(page, '링크 삭제')).toHaveText('링크 삭제');

  await expectManageHeader(page);
  await expect(arcalinki(page)).toHaveCSS('font-size', '12px');
  await expect(arcalinki(page)).toHaveCSS('column-gap', '3px');
  await expect(arcalinki(page).locator('svg')).toHaveCSS('width', '11px');
  await expect(arcalinki(page).locator('svg')).toHaveCSS('height', '11px');
  const openPosition = (await arcalinki(page).boundingBox())!.x;
  for (const name of ['저장된 링크 정보', '액션', '메모']) {
    await row(page, name).click();
    await expect(dialog(page)).toHaveAccessibleName(name);
    await expect(dialog(page)).toContainText('🍳 레시피 · 파스타 레시피');
    await expectManageHeader(page);
    expect((await arcalinki(page).boundingBox())!.x).toBe(openPosition);
    await back(page).click();
    await expect(row(page, name)).toBeFocused();
  }
  await expect
    .poll(() => mockApi.manageRequests.map(({ method, path }) => [method, path]))
    .toEqual([
      ['GET', '/api/links/1'],
      ['GET', '/api/folders'],
    ]);
  await row(page, '링크 삭제').click();
  await expect(dialog(page)).toHaveAccessibleName('링크를 삭제할까요?');
  await expectManageHeader(page);
  await expect(dialog(page)).toContainText('삭제하면 이 링크 상세를 다시 되돌릴 수 없습니다.');
  await expect(arcalinki(page)).toHaveCount(0);
  await expect(dialog(page).getByRole('button', { name: '삭제', exact: true })).toBeEnabled();
  const cancel = dialog(page).getByRole('button', { name: '취소', exact: true });
  await expect(cancel).toBeFocused();
  await cancel.click();
  await expect(row(page, '링크 삭제')).toBeFocused();

  for (const close of [
    () => page.getByRole('textbox', { name: 'Text' }).click(),
    () => mate(page).click(),
    () => pageShortcut(page),
  ]) {
    await row(page, '메모').click();
    await close();
    await expect(dialog(page)).toHaveCount(0);
    await mate(page).click();
    await expect(dialog(page)).toHaveAccessibleName('파스타 레시피');
  }
  expect(mockApi.manageRequests.map(({ method, path }) => [method, path])).toEqual([
    ['GET', '/api/links/1'],
    ['GET', '/api/folders'],
    ['GET', '/api/links/1'],
    ['GET', '/api/links/1'],
    ['GET', '/api/links/1'],
  ]);
  await row(page, '메모').click();
  await page.evaluate(() => history.pushState({}, '', '/fixture/page/manage-other'));
  await expect(dialog(page)).toHaveCount(0);
});

test('keeps every matching link in index order and restores keyboard focus through picker and menu', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [
      savedLink(1, null, '2026-12-06T08:00:00'),
      savedLink(2, folder.id, '2026-12-07T09:15:00'),
      savedLink(3),
    ],
    folders: [folder],
  });
  await signIn(context, extensionId);
  mockApi.manageRequests.length = 0;
  await visitSaved(page);
  const outside = page.getByRole('textbox', { name: 'Text' });
  await outside.focus();
  await pageShortcut(page);
  await expect(dialog(page)).toHaveAccessibleName('유사한 링크가 3개 있어요.');
  await expectManageHeader(page);
  await expect(back(page)).toHaveCount(0);
  await expect(arcalinki(page)).toHaveCount(0);
  const buttons = dialog(page).locator('.manage-list').getByRole('button');
  const search = dialog(page).getByRole('button', { name: '링크 검색' });
  const settings = dialog(page).getByRole('button', { name: '메이트 설정' });
  const hide = dialog(page).getByRole('button', { name: '이 사이트에서 숨기기' });
  const close = dialog(page).getByRole('button', { name: '닫기' });
  await expect(
    dialog(page).locator('.manage-header').getByRole('button', { name: '링크 검색' }),
  ).toHaveCount(0);
  await expect(buttons).toHaveText([
    /🍳레시피12\.07 10:30/,
    /🍳레시피12\.07 09:15/,
    /🗂️미분류12\.06/,
  ]);
  await expect(buttons.first().locator('.manage-shared')).toBeVisible();
  await expect(buttons.first()).toBeFocused();
  await expect(buttons.first()).not.toHaveCSS('box-shadow', 'none');
  expect(mockApi.manageRequests).toEqual([]);

  for (const target of [close, hide, settings, search, buttons.last()]) {
    await page.keyboard.press('Shift+Tab');
    await expect(target).toBeFocused();
  }
  for (const target of [search, settings, hide, close, buttons.first()]) {
    await page.keyboard.press('Tab');
    await expect(target).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toHaveAccessibleName('Link 2');
  await expect(row(page, '저장된 링크 정보')).toBeFocused();
  await row(page, '메모').press('Enter');
  await expect(dialog(page)).toHaveAccessibleName('메모');
  await page.keyboard.press('Escape');
  await expect(row(page, '메모')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(buttons.nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(outside).toBeFocused();

  await pageShortcut(page);
  await expect(buttons.first()).toBeFocused();
  await close.click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(outside).toBeFocused();
});

test('opens the selected link beside the source tab and leaves the bubble open', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  mockApi.indexDatasets.set('A', { links: [savedLink(1)], folders: [folder] });
  await signIn(context, extensionId);
  await mockWeb(context);
  await context.newPage();
  await visitSaved(page);
  const service = await worker(context);
  const source = await service.evaluate(async () => {
    const [active] = await chrome.tabs.query({ currentWindow: true, active: true });
    return { id: active?.id, index: active?.index, windowId: active?.windowId };
  });
  await mate(page).click();
  for (const activate of [() => arcalinki(page).click(), () => arcalinki(page).press('Enter')]) {
    const opened = context.waitForEvent('page');
    await activate();
    const next = await opened;
    await expect(next).toHaveURL(`${webOrigin}/links/1`);
    const target = await service.evaluate(async (windowId) => {
      const [active] = await chrome.tabs.query({ windowId, active: true });
      return { index: active?.index, openerTabId: active?.openerTabId };
    }, source.windowId);
    expect(target.openerTabId).toBe(source.id);
    expect(target.index).toBe(source.index! + 1);
    await next.close();
    await expect(dialog(page)).toBeVisible();
  }
});

test('shows loading and failures and retries detail without a folder request', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  mockApi.indexDatasets.set('A', { links: [savedLink(1)], folders: [folder] });
  await signIn(context, extensionId);
  mockApi.manageRequests.length = 0;
  await visitSaved(page);
  const first = Promise.withResolvers<number>();
  mockApi.manageBehavior.beforeResponse = () => first.promise;
  try {
    await mate(page).click();
    await expect(dialog(page).locator('.manage-title-skeleton')).toBeVisible();
    await expect(dialog(page).locator('.manage-summary-skeleton')).toHaveCount(3);
    await expectManageHeader(page);
    first.resolve(500);
    const failure = '링크 상세를 불러오지 못했어요';
    await expect(dialog(page)).toContainText(failure);
    await expectManageHeader(page);
    await expect(arcalinki(page)).toBeVisible();
    await expect(row(page, '저장된 링크 정보')).toContainText('🍳 레시피');
    await expect(row(page, '액션')).toHaveText('액션');
    await expect(row(page, '메모')).toHaveText('메모');
    await row(page, '메모').click();
    await expect(dialog(page)).toContainText(failure);
    await expect(arcalinki(page)).toBeVisible();
    await expect(back(page)).toBeFocused();
    await back(page).click();
    mockApi.manageBehavior.beforeResponse = undefined;
    await dialog(page).getByRole('button', { name: '다시 시도' }).click();
    await expect(dialog(page)).toHaveAccessibleName('Link 1');
    await expect(row(page, '액션')).toContainText('—');
    await expect(row(page, '메모')).toContainText('—');
    expect(mockApi.manageRequests.map(({ path }) => path)).toEqual([
      '/api/links/1',
      '/api/links/1',
    ]);
  } finally {
    first.resolve(500);
  }
});

for (const unavailable of ['missing', 'public'] as const) {
  test(`shows a missing link screen for ${unavailable} detail, then updates the liner`, async ({
    context,
    extensionId,
    mockApi,
    page,
  }) => {
    const link = { ...savedLink(1), publicOnly: unavailable === 'public' };
    mockApi.indexDatasets.set('A', { links: [link], folders: [folder] });
    const auth = await signIn(context, extensionId);
    await visitSaved(page);
    if (unavailable === 'missing') mockApi.indexDatasets.get('A')!.links = [];
    await mate(page).click();
    await expect(dialog(page)).toContainText('찾으시는 링크가 없어요');
    await expectManageHeader(page);
    await expect(arcalinki(page)).toHaveCount(0);
    await expect
      .poll(() =>
        auth.evaluate((url) => chrome.runtime.sendMessage({ type: 'manage/links', url }), url),
      )
      .toEqual({ status: 'ready', links: [] });
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(liner(page)).toHaveCount(0);
    await page.mouse.move(150, 100);
    await expect(stage(page).locator('[data-mate-head]')).toHaveCSS(
      'background-image',
      /bookmark-plus/,
    );
    await expect(mate(page)).toBeFocused();
  });
}

test('shows read-only values and accessible disabled checkboxes without mutation requests', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  const link = savedLink(1);
  mockApi.indexDatasets.set('A', {
    links: [
      {
        ...link,
        detail: {
          ...link,
          title: '공유 링크',
          isOwner: false,
          memo: '읽기 전용 메모',
          actions: [
            { id: 1, title: '장보기', reminderAt: new Date('2020-12-07T10:30:00').toISOString() },
            { id: 2, title: '완료된 액션', completedAt: link.createdAt },
            {
              id: 3,
              title: '반복 액션',
              repeatDays: ['THU', 'MON'],
              repeatUntil: new Date('2090-12-31T13:00:00').toISOString(),
              repeatTime: '08:00',
            },
          ],
        },
      },
    ],
    folders: [folder],
  });
  await signIn(context, extensionId);
  mockApi.manageRequests.length = 0;
  await visitSaved(page);
  await mate(page).click();
  await expect(dialog(page)).toContainText('읽기만 할 수 있는 링크예요');
  await expect(row(page, '링크 삭제')).toBeDisabled();
  await row(page, '저장된 링크 정보').click();
  await expect(back(page)).toBeFocused();
  await expect(dialog(page)).not.toContainText('읽기만 할 수 있는 링크예요');
  await expect(dialog(page).locator('dd')).toHaveText([
    '공유 링크',
    'localhost',
    '2026.12.07',
    '🍳 레시피',
  ]);
  await expect(dialog(page).getByRole('textbox')).toHaveCount(0);
  await back(page).click();
  await row(page, '메모').click();
  await expect(dialog(page).getByText('읽기 전용 메모', { exact: true })).toBeVisible();
  await expect(dialog(page).getByRole('textbox')).toHaveCount(0);
  await back(page).click();
  await row(page, '액션').click();
  const action = dialog(page).getByRole('checkbox', { name: '장보기' });
  await expect(action).toBeDisabled();
  await expect(action).not.toBeChecked();
  await expect(dialog(page).getByRole('checkbox', { name: '완료된 액션' })).toBeChecked();
  await expect(dialog(page)).toContainText('12/07 10:30 (지남)');
  await expect(dialog(page)).toContainText('매주 월·목 오전 8:00 · 12월 31일까지');
  await expect(dialog(page).getByRole('button', { name: /액션 추가|^저장$/ })).toHaveCount(0);
  expect(mockApi.manageRequests.map(({ method, path }) => [method, path])).toEqual([
    ['GET', '/api/links/1'],
  ]);
});

test('returns to the login panel when receiving detail requires signing in again', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  mockApi.indexDatasets.set('A', { links: [savedLink(1)], folders: [folder] });
  await signIn(context, extensionId);
  await visitSaved(page);
  mockApi.behavior.refresh = 'expired';
  mockApi.manageBehavior.beforeResponse = async () => 401;
  await mate(page).click();
  await expect(login(page)).toBeVisible();
});

test('closes the pristine save form when the index finds the link and opens management on the next press', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  const index = Promise.withResolvers<void>();
  mockApi.indexBehavior.beforeResponse = (request) =>
    request.pathname === '/api/links' ? index.promise : Promise.resolve();
  mockApi.indexDatasets.set('A', { links: [savedLink(1)], folders: [folder] });
  await signIn(context, extensionId, false);
  try {
    await page.goto(url);
    await page.bringToFront();
    await mate(page).click();
    await expect(dialog(page)).toContainText('저장 여부를 확인하고 있어요');
    index.resolve();
    await expect(dialog(page)).toHaveCount(0);
    await expect(liner(page)).toBeVisible();
    await mate(page).click();
    await expect(dialog(page)).toHaveAccessibleName('Link 1');
  } finally {
    index.resolve();
  }
});

test('keeps long action content inside the bubble across mate sizes, edges and themes', async ({
  context,
  extensionId,
  mockApi,
  page,
}) => {
  const link = savedLink(1);
  mockApi.indexDatasets.set('A', {
    links: [
      {
        ...link,
        detail: {
          ...link,
          isOwner: false,
          actions: Array.from({ length: 20 }, (_, index) => ({
            id: index + 1,
            title: `액션 ${index + 1}`,
          })),
        },
      },
    ],
    folders: [folder],
  });
  await signIn(context, extensionId);
  await page.setViewportSize({ width: 850, height: 620 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await visitSaved(page);
  const service = await worker(context);
  for (const size of [32, 64]) {
    await service.evaluate((size) => chrome.storage.sync.set({ 'settings.mate.size': size }), size);
    await expect(mate(page)).toHaveCSS('width', `${size}px`);
    for (const edge of ['left', 'right', 'top', 'bottom'] as const) {
      const position = { edge, anchor: 'start', px: 96, v: 1 } satisfies MatePosition;
      await service.evaluate(
        (position) => chrome.storage.local.set({ 'mate.position': position }),
        position,
      );
      await expect(stage(page)).toHaveCSS(
        edge === 'left' || edge === 'right' ? 'top' : 'left',
        '96px',
      );
      await mate(page).click();
      await row(page, '액션').click();
      await expect(dialog(page)).toHaveAccessibleName('액션');
      await expect(dialog(page)).toHaveAttribute('data-side', edge);
      await expect(dialog(page)).toHaveCSS('height', '480px');
      await expect(dialog(page)).toBeInViewport({ ratio: 1 });
      const bubble = (await dialog(page).boundingBox())!;
      const body = (await mate(page).boundingBox())!;
      expect(
        bubble.x >= body.x + body.width ||
          body.x >= bubble.x + bubble.width ||
          bubble.y >= body.y + body.height ||
          body.y >= bubble.y + bubble.height,
      ).toBe(true);
      const header = (await back(page).boundingBox())!.y;
      await dialog(page)
        .locator('.mate-bubble-scroll')
        .evaluate((area) => area.scrollTo(0, area.scrollHeight));
      await expect(dialog(page).getByText('액션 20', { exact: true })).toBeInViewport();
      expect((await back(page).boundingBox())!.y).toBe(header);
      await mate(page).click();
      await expect(dialog(page)).toHaveCount(0);
    }
  }

  for (const accent of ['gray', 'pink', 'blue']) {
    await service.evaluate(
      (accent) => chrome.storage.sync.set({ 'settings.appearance.accent': accent }),
      accent,
    );
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await mate(page).click();
      await expect(
        page.locator(`[data-theme="${theme}"][data-accent="${accent}"] .manage-panel`),
      ).toHaveCSS('color-scheme', theme);
      await expect(dialog(page)).toHaveCSS('box-shadow', 'none');
      await expect(dialog(page)).toHaveCSS(
        'border-top-color',
        await themeColor(dialog(page), '--border'),
      );
      await row(page, '액션').click();
      const check = dialog(page).getByRole('checkbox', { name: '액션 1', exact: true });
      await expect(check).toHaveCSS('box-shadow', 'none');
      await expect(check).toHaveCSS(
        'border-top-color',
        await themeColor(check, '--muted-foreground'),
      );
      await mate(page).click();
      await expect(dialog(page)).toHaveCount(0);
    }
  }
});
