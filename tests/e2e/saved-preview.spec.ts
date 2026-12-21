import type { BrowserContext, Page } from '@playwright/test';
import type { ManageAction } from '../../src/features/manage/messages';
import { previewKeys, type PreviewSettings } from '../../src/features/preview/preview-settings';
import type { UrlIndex } from '../../src/features/url-index/background/index-data';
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
import type { startMockApi } from './support/mock-api';

declare const chrome: typeof import('wxt/browser').browser;

const fixture = `${mockOrigin}/fixture/page/saved-preview`;
const savedTitle = '가나다라마바사아자차카타';
const titlePreview = '가나다라마바사아자차...';
const folder = { id: 2, name: '레시피', emoji: '🍳', isShared: true };
const preview = (page: Page) => page.locator('.saved-preview');
const head = (page: Page) => preview(page).locator('.saved-preview-head');
const badge = (page: Page) => stage(page).locator('[data-mate-head]');
const sections = (page: Page) => preview(page).locator('.saved-preview-section');
const actionButton = (page: Page) => preview(page).getByRole('button', { name: /^액션 보기/ });
const memoButton = (page: Page) => preview(page).getByRole('button', { name: '메모 보기' });
const actionList = (page: Page) => preview(page).getByRole('list');
const memoScroll = (page: Page) => preview(page).locator('.saved-preview-scroll[data-kind="memo"]');
const checks = (page: Page) => preview(page).getByRole('checkbox');
const longMemo = Array.from({ length: 10 }, (_, index) => `메모 ${index + 1}번째 줄`).join('\n');
const yesterday = '2020-12-09T18:00:00';
const daily = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const checklist = Array.from({ length: 9 }, (_, index): Partial<ManageAction> => ({
  id: index + 1,
  title:
    index === 1
      ? '아주 긴 액션 제목을 두 줄에 표시하는지 확인하는 제목입니다 '.repeat(2).trim()
      : `할 일 ${index + 1}`,
  completedAt: index === 0 || index === 8 ? '2020-01-01T00:00:00Z' : null,
  reminderAt: index % 2 === 0 ? null : new Date(yesterday).toISOString(),
}));

type MockApi = Awaited<ReturnType<typeof startMockApi>>;

async function setPreview(context: BrowserContext, values: Partial<PreviewSettings>) {
  const background = await worker(context);
  await background.evaluate(
    (settings) => chrome.storage.sync.set(settings),
    Object.fromEntries(
      Object.entries(values).map(([key, value]) => [
        previewKeys[key as keyof PreviewSettings],
        value,
      ]),
    ),
  );
}

function withDetail(
  id: number,
  actions: Partial<ManageAction>[],
  memo: string | null = null,
  isOwner = true,
) {
  const base = {
    ...savedLink(id, id === 1 ? null : folder.id),
    actionCounts: { open: actions.filter((action) => !action.completedAt).length },
  };
  return {
    ...base,
    detail: {
      ...base,
      title: id === 1 ? savedTitle : `Link ${id}`,
      actions: actions,
      memo,
      isOwner,
    },
  };
}

function details(mockApi: MockApi, id?: number) {
  return mockApi.manageRequests.filter(
    ({ path, method }) =>
      method === 'GET' &&
      (id === undefined ? /^\/api\/links\/\d+$/.test(path) : path === `/api/links/${id}`),
  );
}

function completions(mockApi: MockApi) {
  return mockApi.manageRequests.filter(
    ({ method, path }) => method === 'PUT' && path.endsWith('/completed'),
  );
}

async function refreshLink(auth: Page, linkId: number) {
  await auth.evaluate(
    (id) => chrome.runtime.sendMessage({ type: 'dev/url-index-refresh-link', linkId: id }),
    linkId,
  );
}

async function inContentWorld(page: Page, extensionId: string, expression: string) {
  const session = await page.context().newCDPSession(page);
  let contextId: number | undefined;
  session.on('Runtime.executionContextCreated', ({ context }) => {
    if (context.origin === `chrome-extension://${extensionId}`) contextId = context.id;
  });
  try {
    await session.send('Runtime.enable');
    expect(contextId).toBeDefined();
    const result = await session.send('Runtime.evaluate', { contextId, expression });
    expect(result.exceptionDetails).toBeUndefined();
  } finally {
    await session.detach();
  }
}

async function setTabHidden(page: Page, extensionId: string, hidden: boolean) {
  await inContentWorld(
    page,
    extensionId,
    `{
    Object.defineProperty(document, 'hidden', { configurable: true, value: ${hidden} });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: '${hidden ? 'hidden' : 'visible'}' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  }`,
  );
}

test('renders summary counts, the representative link and both management entries', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const representative = withDetail(
    2,
    [
      { id: 1, title: '일반' },
      { id: 2, title: '나중', reminderAt: '2099-12-09T00:00:00Z' },
      { id: 3, title: '임박', reminderAt: new Date(Date.now() + 60 * 60_000).toISOString() },
      { id: 4, title: '지남', reminderAt: new Date(yesterday).toISOString() },
      { id: 5, title: '완료', completedAt: '2020-01-01T00:00:00Z' },
    ],
    '대표 링크의 메모',
  );
  const other = withDetail(1, [
    { id: 6, title: '다른 링크의 액션', completedAt: '2020-01-01T00:00:00Z' },
  ]);
  mockApi.indexDatasets.set('A', { links: [other, representative], folders: [folder] });
  await signIn(context, extensionId);
  await page.goto(fixture);
  const header = head(page);
  const headerOffsets = () =>
    header.evaluate((row) => {
      const dot = row.querySelector('.saved-preview-dot')!.getBoundingClientRect();
      const titleText = document.createRange();
      titleText.selectNodeContents(row.querySelector('.saved-preview-title')!);
      const folder = row.querySelector('.saved-preview-more')!.getBoundingClientRect();
      const style = getComputedStyle(row);
      const innerRight =
        row.getBoundingClientRect().right -
        Number.parseFloat(style.borderRightWidth) -
        Number.parseFloat(style.paddingRight);
      return {
        titleGap: titleText.getBoundingClientRect().left - dot.right,
        folder: folder.right - innerRight,
      };
    });
  await expect(preview(page)).toHaveAttribute('data-shape', 'line');
  await expect(header.locator('.saved-preview-title')).toHaveText('Link 2');
  await expect(header.locator('.saved-preview-more')).toHaveText('외 1개');
  const line = await headerOffsets();

  await setPreview(context, { actions: true, memo: true });
  await expect(preview(page)).toHaveCSS('width', '260px');
  await expect(preview(page)).toHaveAttribute('data-shape', 'card');
  await expect(header.locator('.saved-preview-title')).toHaveText('Link 2');
  await expect(header.locator('.saved-preview-name')).toHaveText('레시피');
  await expect(header.locator('.saved-preview-more')).toHaveText('외 1개');
  const card = await headerOffsets();
  expect(Math.abs(card.titleGap - line.titleGap)).toBeLessThanOrEqual(1);
  expect(Math.abs(card.folder)).toBeLessThanOrEqual(1);
  await expect(actionButton(page)).toMatchAriaSnapshot(
    '- button "액션 보기, 액션 2개, 임박 1개, 기한 지남 1개"',
  );
  const summary = preview(page).locator('.saved-preview-summary');
  await expect(summary.locator('> span')).toHaveText(['2', '1', '1']);
  await expect(summary.locator('.lucide')).toHaveClass([
    /lucide-square-check/,
    /lucide-alarm-clock/,
    /lucide-circle-alert/,
  ]);
  await expect(sections(page)).toHaveCount(2);
  const divider = preview(page).locator('.saved-preview-divider').first();
  await expect(divider).toHaveCSS('height', '1px');
  const [cardBox, dividerBox] = await Promise.all([
    preview(page).boundingBox(),
    divider.boundingBox(),
  ]);
  expect(dividerBox!.x - cardBox!.x).toBe(10);
  expect(cardBox!.x + cardBox!.width - dividerBox!.x - dividerBox!.width).toBe(10);
  expect(details(mockApi)).toMatchObject([
    { path: '/api/links/2', query: {}, body: undefined, requester: 'extension' },
  ]);
  expect(Object.keys(details(mockApi)[0]!.query)).toEqual([]);

  await actionButton(page).click();
  await expect(dialog(page)).toHaveAccessibleName('유사한 링크가 2개 있어요.');
  await dialog(page)
    .getByRole('button', { name: /미분류/ })
    .click();
  await expect(dialog(page)).toHaveAccessibleName('액션');
  await expect(dialog(page).getByRole('checkbox', { name: '다른 링크의 액션' })).toBeChecked();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await memoButton(page).click();
  await dialog(page)
    .getByRole('button', { name: /레시피/ })
    .click();
  await expect(dialog(page)).toHaveAccessibleName('메모');
});

test('keeps every action in the list, wraps titles, and uses the schedule line only in full mode', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const actions = checklist.map((action) => ({ ...action }));
  actions[1]!.title = '가'.repeat(48);
  actions[2]!.title = `https://example.com/${'a'.repeat(70)}`;
  Object.assign(actions[3]!, { repeatDays: daily, repeatTime: '09:00', repeatUntil: '2099-12-12' });
  const link = withDetail(1, actions);
  link.detail.title = savedTitle.repeat(3);
  mockApi.indexDatasets.set('A', { links: [link], folders: [] });
  await signIn(context, extensionId);
  await setPreview(context, { actions: true, actionsStyle: 'titles' });
  await page.goto(fixture);
  const linkTitle = head(page).locator('.saved-preview-title');
  await expect(linkTitle).toHaveText(link.detail.title);
  await expect(linkTitle).toHaveCSS('text-overflow', 'ellipsis');
  expect(await linkTitle.evaluate((title) => title.scrollWidth > title.clientWidth)).toBe(true);
  await expect(checks(page)).toHaveCount(9);
  await expect(actionList(page).getByRole('listitem')).toHaveCount(9);
  const ordered = [...actions.slice(1, 8), actions[0]!, actions[8]!];
  for (const [index, action] of ordered.entries()) {
    await expect(checks(page).nth(index)).toHaveAccessibleName(action.title!);
  }
  await expect(actionList(page)).toMatchAriaSnapshot(
    '- list:\n  - listitem:\n    - checkbox "할 일 9" [checked]\n    - text: 할 일 9',
  );
  await expect(actionList(page)).not.toContainText(/(외|아래) \d+개/);
  const titles = actionList(page).locator('.saved-preview-action-title');
  for (const title of [titles.nth(0), titles.nth(1)]) {
    await expect(title).toHaveCSS('height', '32px');
    await expect(title).toHaveCSS('-webkit-line-clamp', '2');
    expect(await title.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
      await title.evaluate((element) => element.clientWidth),
    );
  }
  await expect(titles.last()).toHaveCSS('text-decoration-line', 'line-through');
  await expect(actionList(page).locator('.saved-preview-schedule')).toHaveCount(0);

  await setPreview(context, { actionsStyle: 'full' });
  const schedules = actionList(page).locator('.saved-preview-schedule');
  await expect(schedules).toHaveCount(4);
  await expect(schedules.first()).toHaveText('12/09 18:00 (지남)');
  await expect(schedules.first().locator('.lucide-clock')).toBeAttached();
  await expect(schedules.first()).toHaveCSS(
    'color',
    await themeColor(schedules.first(), '--destructive-text'),
  );
  await expect(schedules.nth(1)).toContainText('매일 오전 9:00');
  await expect(schedules.nth(1).locator('.lucide-repeat')).toBeAttached();
  await expect(titles.first()).toHaveCSS('height', '32px');
  await expect(
    actionList(page).getByRole('listitem').nth(1).locator('.saved-preview-schedule'),
  ).toHaveCount(0);
  expect(details(mockApi)).toHaveLength(1);
});

test('shows all completed actions and the two memo styles, then hides empty sections', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const link = withDetail(
    1,
    [
      { id: 1, title: '첫 액션', completedAt: '2020-01-01T00:00:00Z' },
      { id: 2, title: '둘째 액션', completedAt: '2020-01-01T00:00:00Z' },
    ],
    longMemo,
  );
  mockApi.indexDatasets.set('A', { links: [link], folders: [] });
  await signIn(context, extensionId);
  await setPreview(context, { actions: true, memo: true });
  await page.goto(fixture);
  await expect(actionButton(page)).toMatchAriaSnapshot('- button "액션 보기, 액션 모두 완료"');
  await expect(preview(page).locator('[data-count="done"]')).toHaveText('모두 완료');
  const memo = preview(page).locator('.saved-preview-memo');
  await expect(memo).toHaveText(`${longMemo.replaceAll('\n', ' ').slice(0, 15)}...`);

  await setPreview(context, { actionsStyle: 'titles', memoStyle: 'full' });
  await expect(checks(page)).toHaveCount(2);
  await expect(preview(page).locator('.saved-preview-action[data-completed="true"]')).toHaveCount(
    2,
  );
  await expect(memo).toHaveJSProperty('textContent', longMemo);
  await expect(memo).toHaveCSS('white-space', 'pre-wrap');
  await expect(memoScroll(page)).toHaveCSS('height', '108px');
  await expect(memoScroll(page)).toHaveAttribute('data-more-below', '');

  link.detail.memo = '짧은 메모';
  await page.reload();
  await expect(memo).toHaveText('짧은 메모');
  await expect(memoScroll(page)).not.toHaveAttribute('data-more-below', '');
  await expect(memoScroll(page)).toHaveCSS('mask-image', 'none');
  await setPreview(context, { memoStyle: 'preview' });
  await expect(memo).toHaveText('짧은 메모');

  link.detail.memo = null;
  link.detail.actions = [];
  await page.reload();
  await expect.poll(() => details(mockApi).length).toBe(3);
  await expect(preview(page)).toHaveAttribute('data-shape', 'line');
  await expect(sections(page)).toHaveCount(0);
});

test('requests nothing with the preview off and sizes loading sections before recovering on tab return', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const link = withDetail(1, checklist, longMemo);
  mockApi.indexDatasets.set('A', { links: [link], folders: [] });
  await signIn(context, extensionId);
  const background = await worker(context);
  await background.evaluate(() =>
    chrome.storage.local.set({ 'mate.position': { edge: 'bottom', anchor: 'end', px: 60, v: 1 } }),
  );
  await setPreview(context, { visible: false, actions: true, actionsStyle: 'full', memo: true });
  await page.goto(fixture);
  await expect(stage(page)).toHaveAttribute('data-state', 'archived_no_folder');
  await expect(preview(page)).toHaveCount(0);
  expect(details(mockApi)).toHaveLength(0);

  const response = Promise.withResolvers<number>();
  mockApi.manageBehavior.beforeResponse = async (url) =>
    url.pathname === '/api/links/1' ? response.promise : undefined;
  await setPreview(context, { visible: true });
  await page.setViewportSize({ width: 800, height: 300 });
  const skeleton = preview(page).locator('.saved-preview-skeletons');
  await expect(skeleton).toBeVisible();
  await expect(skeleton).toHaveCSS('height', '160px');
  await expect(preview(page).locator('.saved-preview-skeleton-row').first()).toHaveCSS(
    'height',
    '38px',
  );
  await expect(sections(page)).toHaveCount(2);
  await expect(preview(page)).toBeInViewport({ ratio: 1 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(skeleton.locator('.saved-preview-skeleton').first()).toHaveCSS(
    'animation-name',
    'none',
  );
  expect(details(mockApi)).toHaveLength(1);

  response.resolve(500);
  await expect(preview(page)).toHaveAttribute('data-shape', 'line');
  await expect(sections(page)).toHaveCount(0);
  await expect(preview(page).getByRole('alert')).toHaveCount(0);
  mockApi.manageBehavior.beforeResponse = undefined;
  const other = await context.newPage();
  await other.bringToFront();
  await setTabHidden(page, extensionId, true);
  await page.bringToFront();
  await setTabHidden(page, extensionId, false);
  await expect(actionButton(page)).toBeVisible();
  await expect(memoButton(page)).toBeVisible();
  expect(details(mockApi)).toHaveLength(2);
});

test('checks a repeating action in its full click column and deduplicates pending requests', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const link = withDetail(1, [
    { id: 1, title: '매일 할 일', repeatDays: daily, repeatTime: '09:00' },
    { id: 2, title: '다른 할 일' },
  ]);
  mockApi.indexDatasets.set('A', { links: [link], folders: [] });
  await signIn(context, extensionId);
  await setPreview(context, { actions: true, actionsStyle: 'full' });
  await page.goto(fixture);
  const check = checks(page).first();
  await expect(check).toHaveAccessibleName('매일 할 일');
  await expect(check).toHaveCSS('width', '26px');
  await expect(check).toHaveCSS('height', '38px');

  const response = Promise.withResolvers<void>();
  mockApi.manageBehavior.beforeResponse = async (_url, method) => {
    if (method === 'PUT') await response.promise;
  };
  try {
    await check.click({ position: { x: 24, y: 33 } });
    await expect(check).toBeChecked();
    await expect(check).toHaveAccessibleName('매일 할 일');
    await check.click();
    await check.click();
    await expect(dialog(page)).toHaveCount(0);
    expect(completions(mockApi)).toMatchObject([
      { path: '/api/actions/1/completed', body: { isCompleted: true } },
    ]);
  } finally {
    response.resolve();
  }

  await expect.poll(() => details(mockApi).length).toBe(3);
  await expect(checks(page).last()).toHaveAccessibleName('매일 할 일');
  await expect(checks(page).last()).toBeChecked();
  await mate(page).click();
  await dialog(page)
    .getByRole('button', { name: /^액션(?: |$)/ })
    .click();
  await expect(dialog(page).getByRole('checkbox', { name: '매일 할 일' })).toBeChecked();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await setPreview(context, { actionsStyle: 'summary' });
  await expect(actionButton(page)).toHaveAccessibleName('액션 보기, 액션 1개');
  await setPreview(context, { actionsStyle: 'titles' });
  const repeatCheck = preview(page).getByRole('checkbox', { name: '매일 할 일' });
  await repeatCheck.press('Space');
  await expect(repeatCheck).not.toBeChecked();
  await expect.poll(() => completions(mockApi).length).toBe(2);
  expect(completions(mockApi).at(-1)?.body).toEqual({ isCompleted: false });
});

test('restores a failed check, holds the schedule height, and removes a remotely deleted action', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const link = withDetail(1, [
    { id: 1, title: '기한이 있는 액션', reminderAt: new Date(yesterday).toISOString() },
    { id: 2, title: '남은 액션', completedAt: '2020-01-01T00:00:00Z' },
  ]);
  mockApi.indexDatasets.set('A', { links: [link], folders: [] });
  await signIn(context, extensionId);
  await setPreview(context, { actions: true, actionsStyle: 'full' });
  await page.goto(fixture);
  const check = preview(page).getByRole('checkbox', { name: '기한이 있는 액션' });
  await expect(check).toBeVisible();
  const height = (await preview(page).boundingBox())!.height;
  mockApi.manageBehavior.beforeResponse = async (_url, method) =>
    method === 'PUT' ? 500 : undefined;
  await check.click();
  const alert = preview(page).getByRole('alert');
  await expect(alert).toHaveText('완료 표시를 바꾸지 못했어요');
  await expect(check).not.toBeChecked();
  await expect(preview(page)).toHaveCSS('height', `${height}px`);
  await expect(alert).toHaveCount(0, { timeout: 4000 });
  await expect(preview(page).locator('.saved-preview-schedule')).toHaveText('12/09 18:00 (지남)');

  mockApi.manageBehavior.beforeResponse = undefined;
  const removed = preview(page).getByRole('checkbox', { name: '남은 액션' });
  link.detail.actions = link.detail.actions.filter(({ id }) => id !== 2);
  await removed.click();
  await expect(removed).toHaveCount(0);
  await expect(checks(page)).toHaveCount(1);
  await expect(checks(page).first()).toHaveAccessibleName('기한이 있는 액션');
  await expect(alert).toHaveCount(0);
  await expect.poll(() => details(mockApi).length).toBe(3);
});

test('exposes disabled checks for a shared read-only link and still opens actions and memo', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const shared = { ...folder, ownerId: 'B' };
  mockApi.indexDatasets.set('A', {
    links: [withDetail(2, [{ id: 1, title: '공유 액션' }], '공유 메모 내용', false)],
    folders: [shared],
  });
  await signIn(context, extensionId);
  await setPreview(context, { actions: true, actionsStyle: 'titles', memo: true });
  await page.goto(fixture);
  const check = checks(page).first();
  await expect(check).toMatchAriaSnapshot('- checkbox "공유 액션" [disabled]');
  await expect(check.locator('.saved-preview-box')).toHaveCSS('opacity', '0.45');
  const hit = (await check.boundingBox())!;
  await page.mouse.click(hit.x + 8, hit.y + 8);
  await expect(dialog(page)).toHaveCount(0);
  expect(completions(mockApi)).toHaveLength(0);

  await page.getByRole('textbox', { name: 'Text' }).focus();
  await page.keyboard.press('Tab');
  await expect(mate(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(head(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(actionButton(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(memoButton(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(dialog(page)).toHaveAccessibleName('메모');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(mate(page)).toBeFocused();
  await actionList(page).click({ position: { x: 75, y: 10 } });
  await expect(dialog(page)).toHaveAccessibleName('액션');
});

test('scrolls the sections by wheel and keyboard, isolates preview keys, and opens on a content click', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [withDetail(1, checklist, longMemo)], folders: [] });
  await signIn(context, extensionId);
  await setPreview(context, { actions: true, actionsStyle: 'full', memo: true, memoStyle: 'full' });
  await page.goto(fixture);
  await expect(checks(page)).toHaveCount(9);
  const list = actionList(page);
  const row = list.getByRole('listitem').first();
  await expect(list).toHaveAttribute('data-more-below', '');
  await expect(list).toHaveCSS('mask-image', /100% - 6px/);
  await expect(list).toHaveCSS('scrollbar-width', 'thin');
  await expect(list).toHaveAttribute('tabindex', '-1');
  await row.hover({ position: { x: 75, y: 10 } });
  await expect(actionButton(page)).toHaveCSS(
    'background-color',
    await themeColor(actionButton(page), '--accent'),
  );
  await expect(list).toHaveCSS('cursor', 'pointer');
  const hitList = await row.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const shadow = element.getRootNode() as ShadowRoot;
    return !!shadow.elementFromPoint(rect.x + 75, rect.y + 10)?.closest('.saved-preview-scroll');
  });
  expect(hitList).toBe(true);
  await checks(page).first().hover();
  const box = checks(page).first().locator('.saved-preview-box');
  await expect(box).toHaveCSS('border-top-color', await themeColor(box, '--primary'));
  await expect(actionButton(page)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await row.hover({ position: { x: 75, y: 10 } });
  await page.mouse.wheel(0, 55);
  await expect(list).toHaveAttribute('data-more-above', '');
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.mouse.wheel(0, 900);
  await expect(list).not.toHaveAttribute('data-more-below', '');
  await page.mouse.wheel(0, 150);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);

  await page.evaluate(() => {
    document.body.dataset.keys = '';
    document.addEventListener('keydown', ({ key }) => {
      document.body.dataset.keys += `${key} `;
      if (key === 'F2') document.body.dataset.shortcut = 'used';
    });
  });
  const pageInput = page.getByRole('textbox', { name: 'Text' });
  await pageInput.focus();
  await page.keyboard.press('F2');
  await expect(page.locator('body')).toHaveAttribute('data-shortcut', 'used');
  await page.keyboard.press('q');
  await expect(pageInput).toHaveValue('q');
  await page.keyboard.press('Tab');
  await expect(mate(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(head(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(actionButton(page)).toBeFocused();
  await expect(actionButton(page)).toHaveCSS('outline-width', '3px');
  const shortcuts = 'ArrowUp ArrowDown PageUp PageDown Home End';
  await expect(actionButton(page)).toHaveAttribute('aria-keyshortcuts', shortcuts);
  await expect(memoButton(page)).toHaveAttribute('aria-keyshortcuts', shortcuts);
  const pageOffset = await page.evaluate(() => scrollY);
  await page.keyboard.press('Home');
  await expect(list).toHaveJSProperty('scrollTop', 0);
  await page.keyboard.press('ArrowDown');
  await expect(list).toHaveJSProperty('scrollTop', 24);
  const scrollPage = await list.evaluate((element) => ({
    height: element.clientHeight,
    max: element.scrollHeight - element.clientHeight,
  }));
  const afterPageDown = Math.min(scrollPage.height, scrollPage.max);
  await page.keyboard.press('PageDown');
  await expect(list).toHaveJSProperty('scrollTop', afterPageDown);
  await page.keyboard.press('PageUp');
  await expect(list).toHaveJSProperty('scrollTop', afterPageDown - (scrollPage.height - 24));
  await page.keyboard.press('ArrowUp');
  await expect(list).toHaveJSProperty('scrollTop', 0);
  await page.keyboard.press('End');
  await expect(list).not.toHaveAttribute('data-more-below', '');
  await page.keyboard.press('Home');
  expect(await page.evaluate(() => scrollY)).toBe(pageOffset);
  await page.keyboard.press('q');
  for (let index = 0; index < 9; index++) {
    await page.keyboard.press('Tab');
    await expect(checks(page).nth(index)).toBeFocused();
    await expect(checks(page).nth(index).locator('.saved-preview-box')).toHaveCSS(
      'outline-width',
      '3px',
    );
  }
  await expect(list).toHaveAttribute('data-more-above', '');
  await page.keyboard.press('Tab');
  await expect(memoButton(page)).toBeFocused();
  await expect(memoButton(page)).toHaveCSS('outline-width', '3px');
  await page.keyboard.press('ArrowDown');
  await expect(memoScroll(page)).toHaveJSProperty('scrollTop', 16);
  await page.keyboard.press('End');
  await expect(memoScroll(page)).not.toHaveAttribute('data-more-below', '');
  await page.keyboard.press('Home');
  await expect(memoScroll(page)).toHaveJSProperty('scrollTop', 0);
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toHaveAccessibleName('메모');
  await expect(page.locator('body')).toHaveAttribute('data-keys', 'F2 q Tab ');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(preview(page)).toHaveAttribute('data-shown', 'true');
  await expect(mate(page)).toBeFocused();
  await expect(head(page)).toBeVisible();
  await expect(actionButton(page)).toBeVisible();
  const activeElements = () =>
    page.evaluate(() => {
      const active = document.activeElement;
      const shadowActive = active?.shadowRoot?.activeElement;
      return { page: active?.localName, shadow: shadowActive?.className };
    });
  await page.keyboard.press('Tab');
  await expect.poll(activeElements).toMatchObject({ shadow: 'saved-preview-head' });
  await page.keyboard.press('Tab');
  await expect.poll(activeElements).toMatchObject({ shadow: 'saved-preview-open' });
  await page.keyboard.press('Space');
  await expect(dialog(page)).toHaveAccessibleName('액션');
  await expect(page.locator('body')).toHaveAttribute('data-keys', 'F2 q Tab ');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await list.click({ position: { x: 75, y: 10 } });
  await expect(dialog(page)).toHaveAccessibleName('액션');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await memoScroll(page).hover();
  await page.mouse.wheel(0, 40);
  await expect(memoScroll(page)).toHaveAttribute('data-more-above', '');
  await memoScroll(page).click();
  await expect(dialog(page)).toHaveAccessibleName('메모');
});

test('fits a card in both short windows and recomputes the cut when the mate moves', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [withDetail(1, checklist, longMemo)], folders: [] });
  await signIn(context, extensionId);
  await setPreview(context, { actions: true, actionsStyle: 'full', memo: true, memoStyle: 'full' });
  const background = await worker(context);
  await background.evaluate(() =>
    chrome.storage.local.set({ 'mate.position': { edge: 'bottom', anchor: 'end', px: 60, v: 1 } }),
  );
  await page.setViewportSize({ width: 800, height: 650 });
  await page.goto(fixture);
  const list = actionList(page);
  const memo = memoScroll(page);
  await expect(memo).toHaveCSS('height', '108px');
  const initial = await list.evaluate((element) => element.clientHeight);
  expect(initial).toBeLessThanOrEqual(160);
  expect((await preview(page).boundingBox())!.height).toBeLessThanOrEqual(330);

  let previous = initial;
  for (const height of [300, 230]) {
    await page.setViewportSize({ width: 800, height });
    await expect
      .poll(() => list.evaluate((element) => element.clientHeight))
      .toBeLessThanOrEqual(height === 300 ? previous - 1 : previous);
    previous = await list.evaluate((element) => element.clientHeight);
    const [card, mateBox, memoBox] = await Promise.all([
      preview(page).boundingBox(),
      mate(page).boundingBox(),
      memo.boundingBox(),
    ]);
    expect(card!.y).toBeGreaterThanOrEqual(8);
    expect(card!.y + card!.height).toBeLessThanOrEqual(mateBox!.y);
    expect(memoBox!.y + memoBox!.height).toBeLessThanOrEqual(card!.y + card!.height);
    expect(memoBox!.height).toBeGreaterThanOrEqual(28);
    expect((memoBox!.height - 12) % 16).toBe(0);
    const { cutoff, rowTops } = await list.evaluate((element) => ({
      cutoff: element.clientHeight,
      rowTops: Array.from(element.children, (child) => (child as HTMLElement).offsetTop),
    }));
    expect(rowTops.slice(1)).toContain(cutoff - 14);
  }

  for (const size of [32, 64]) {
    await background.evaluate(
      (value) => chrome.storage.sync.set({ 'settings.mate.size': value }),
      size,
    );
    for (const edge of ['top', 'left', 'right', 'bottom']) {
      await background.evaluate(
        (edge) =>
          chrome.storage.local.set({ 'mate.position': { edge, anchor: 'start', px: 32, v: 1 } }),
        edge,
      );
      await expect(preview(page)).toHaveAttribute(
        'data-side',
        edge === 'bottom' ? 'above' : 'below',
      );
      await expect(preview(page)).toHaveCSS('width', '260px');
      const card = (await preview(page).boundingBox())!;
      expect(card.x).toBeGreaterThanOrEqual(8);
      expect(card.y).toBeGreaterThanOrEqual(8);
      expect(card.x + card.width).toBeLessThanOrEqual(792);
      expect(card.y + card.height).toBeLessThanOrEqual(222);
    }
  }
});

test('reuses fresh detail on SPA and tab returns and refetches after five minutes or re-enabling', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const first = withDetail(1, [], '첫 메모');
  const second = withDetail(2, [], '둘째 메모');
  const next = `${fixture}-next`;
  second.url = second.detail.url = next;
  mockApi.indexDatasets.set('A', { links: [first, second], folders: [folder] });
  await signIn(context, extensionId);
  await setPreview(context, { memo: true });
  await page.goto(fixture);
  const memo = preview(page).locator('.saved-preview-memo');
  await expect(memo).toHaveText('첫 메모');
  await page.evaluate((url) => history.pushState(null, '', url), next);
  await expect(memo).toHaveText('둘째 메모');
  await page.evaluate(
    (url) => history.pushState(null, '', url),
    `${fixture}?utm_source=test#section`,
  );
  await expect(memo).toHaveText('첫 메모');
  await page.evaluate(() => history.pushState(null, '', '#other'));
  await expect(memo).toHaveText('첫 메모');
  expect(details(mockApi).map(({ path }) => path)).toEqual(['/api/links/1', '/api/links/2']);

  const other = await context.newPage();
  await other.bringToFront();
  await setTabHidden(page, extensionId, true);
  await page.bringToFront();
  await setTabHidden(page, extensionId, false);
  await expect(memo).toHaveText('첫 메모');
  expect(details(mockApi, 1)).toHaveLength(1);
  first.detail.memo = '다른 곳에서 바꾼 메모';
  await other.bringToFront();
  await setTabHidden(page, extensionId, true);
  await inContentWorld(
    page,
    extensionId,
    '{ const now = Date.now.bind(Date); Date.now = () => now() + 301_000; }',
  );
  await page.bringToFront();
  await setTabHidden(page, extensionId, false);
  await expect(memo).toHaveText('다른 곳에서 바꾼 메모');
  expect(details(mockApi, 1)).toHaveLength(2);

  await setPreview(context, { memo: false });
  await expect(preview(page)).toHaveAttribute('data-shape', 'line');
  await page.evaluate((url) => history.pushState(null, '', url), next);
  await expect(head(page)).toContainText('Link 2');
  await other.bringToFront();
  await setTabHidden(page, extensionId, true);
  await page.bringToFront();
  await setTabHidden(page, extensionId, false);
  expect(details(mockApi, 2)).toHaveLength(1);
  await page.evaluate((url) => history.pushState(null, '', url), fixture);
  await expect(head(page)).toContainText(titlePreview);
  await setPreview(context, { memo: true });
  await expect.poll(() => details(mockApi, 1).length).toBe(3);
  await expect(memo).toHaveText('다른 곳에서 바꾼 메모');
  await page.reload();
  await expect(memo).toHaveText('다른 곳에서 바꾼 메모');
  expect(details(mockApi, 1)).toHaveLength(4);
});

test('invalidates only for the observed link and waits to refetch in a hidden tab', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const first = withDetail(1, [{ id: 1, title: '함께 보는 액션' }], '처음 메모');
  const second = withDetail(2, [], '다른 링크');
  second.url = second.detail.url = `${fixture}-other`;
  mockApi.indexDatasets.set('A', { links: [first, second], folders: [folder] });
  await signIn(context, extensionId);
  await setPreview(context, { actions: true, actionsStyle: 'titles', memo: true });
  await page.goto(fixture);
  await expect(checks(page)).toHaveCount(1);
  const other = await context.newPage();
  await other.goto(fixture);
  await other.bringToFront();
  await expect(checks(other)).toHaveCount(1);
  await setTabHidden(page, extensionId, true);
  expect(details(mockApi, 1)).toHaveLength(2);

  await checks(other).first().click();
  await expect(checks(other).first()).toBeChecked();
  await expect.poll(() => details(mockApi, 1).length).toBe(4);
  await expect(checks(page).first()).not.toBeChecked();
  await page.bringToFront();
  await setTabHidden(other, extensionId, true);
  await setTabHidden(page, extensionId, false);
  await expect(checks(page).first()).toBeChecked();
  expect(details(mockApi, 1)).toHaveLength(5);

  const extension = await context.newPage();
  await extension.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await page.bringToFront();
  second.detail.title = '다른 링크 제목';
  await refreshLink(extension, 2);
  const memo = preview(page).locator('.saved-preview-memo');
  first.detail.memo = '다른 곳의 메모';
  await refreshLink(extension, 1);
  await expect(memo).toHaveText('처음 메모');
  await other.bringToFront();
  await setTabHidden(page, extensionId, true);
  await setTabHidden(other, extensionId, false);
  await page.bringToFront();
  await setTabHidden(other, extensionId, true);
  await setTabHidden(page, extensionId, false);
  await expect(memo).toHaveText('처음 메모');
  expect(details(mockApi, 1)).toHaveLength(6);

  first.detail.title = '다른 곳의 제목';
  await refreshLink(extension, 1);
  await expect(head(page)).toContainText('다른 곳의 제목');
  await expect(memo).toHaveText('다른 곳의 메모');
  expect(details(mockApi, 1)).toHaveLength(8);
  await other.bringToFront();
  await setTabHidden(page, extensionId, true);
  await setTabHidden(other, extensionId, false);
  await expect(preview(other).locator('.saved-preview-memo')).toHaveText('다른 곳의 메모');
  expect(details(mockApi, 1)).toHaveLength(9);
});

test('uses management changes on close, including memo and action edits', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [withDetail(1, [{ id: 1, title: '기존 액션' }], '기존 메모')],
    folders: [folder],
  });
  await signIn(context, extensionId);
  await setPreview(context, { actions: true, actionsStyle: 'titles', memo: true });
  await page.goto(fixture);
  const save = dialog(page).getByRole('button', { name: '저장', exact: true });
  const outside = page.getByRole('textbox', { name: 'Text' });
  const memo = preview(page).locator('.saved-preview-memo');
  await expect(memo).toHaveText('기존 메모');
  await memoButton(page).click();
  await dialog(page).getByRole('textbox', { name: '메모' }).fill('새 메모');
  await save.click();
  await expect(dialog(page).getByText('저장했어요', { exact: true })).toBeVisible();
  await outside.click();
  await expect(memo).toHaveText('새 메모');
  expect(details(mockApi, 1)).toHaveLength(2);

  await actionButton(page).press('Enter');
  await dialog(page).getByRole('checkbox', { name: '기존 액션' }).click();
  await dialog(page).getByRole('button', { name: '액션 추가' }).click();
  await dialog(page).getByRole('textbox', { name: '액션 제목' }).fill('새 액션');
  await save.click();
  await expect(dialog(page).getByRole('checkbox', { name: '새 액션' })).toBeVisible();
  await outside.click();
  await expect(preview(page).getByRole('checkbox', { name: '새 액션' })).not.toBeChecked();
  await expect(preview(page).getByRole('checkbox', { name: '기존 액션' })).toBeChecked();

  await actionButton(page).press('Enter');
  const added = dialog(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('checkbox', { name: '새 액션' }) });
  await added.getByRole('button', { name: '새 액션' }).click();
  await added.getByRole('button', { name: /삭제/ }).click();
  await save.click();
  await expect(dialog(page).getByRole('checkbox', { name: '새 액션' })).toHaveCount(0);
  await outside.click();
  await expect(checks(page)).toHaveCount(1);

  await head(page).click();
  await dialog(page).getByRole('textbox', { name: '제목' }).fill('바꾼 제목');
  await dialog(page)
    .getByRole('button', { name: /^폴더,/ })
    .click();
  await dialog(page)
    .getByRole('option', { name: /레시피/ })
    .click();
  await save.click();
  await expect(dialog(page)).toContainText('레시피 · 바꾼 제목');
  await outside.click();
  await expect(head(page)).toHaveText('바꾼 제목🍳레시피');
});

test('removes the preview when the detail disappears or the account signs out', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const account = { links: [withDetail(1, [], '저장된 메모')], folders: [] };
  mockApi.indexDatasets.set('A', account);
  await signIn(context, extensionId);
  await setPreview(context, { memo: true });
  await page.goto(fixture);
  await expect(memoButton(page)).toBeVisible();
  const auth = await context.newPage();
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.evaluate(() => chrome.runtime.sendMessage({ type: 'dev/auth-sign-out' }));
  await expect(preview(page)).toHaveCount(0);
  await page.bringToFront();
  expect(details(mockApi)).toHaveLength(1);
  await signIn(context, extensionId);
  await expect(memoButton(page)).toBeVisible();
  expect(details(mockApi)).toHaveLength(2);

  mockApi.behavior.refresh = 'expired';
  await auth.evaluate(() => chrome.runtime.sendMessage({ type: 'dev/auth-refresh' }));
  await expect(preview(page)).toHaveCount(0);
  expect(details(mockApi)).toHaveLength(2);
  mockApi.behavior.refresh = 'ok';
  await signIn(context, extensionId);
  await expect(memoButton(page)).toBeVisible();
  expect(details(mockApi)).toHaveLength(3);

  const indexResponse = Promise.withResolvers<void>();
  mockApi.manageBehavior.beforeResponse = async (url) => {
    if (url.pathname === '/api/links/1' && details(mockApi).length > 4) await indexResponse.promise;
  };
  account.links.length = 0;
  try {
    await page.reload();
    await expect(preview(page)).toHaveAttribute('data-shape', 'line');
    await expect(sections(page)).toHaveCount(0);
  } finally {
    indexResponse.resolve();
  }
  await expect(preview(page)).toHaveCount(0);
  await expect(badge(page)).toHaveCSS('background-image', /bookmark-plus/);
});

test('waits until the archived handoff before requesting optional detail on the page just saved', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [], folders: [] });
  await signIn(context, extensionId);
  await setPreview(context, { actions: true, memo: true });
  await page.goto(fixture);
  await mate(page).click();
  await dialog(page).getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.locator('.archived-pill')).toBeVisible();
  await expect(preview(page)).toHaveAttribute('data-shown', 'false');
  await expect.poll(() => details(mockApi).length).toBe(1);
  await expect(page.locator('.archived-pill')).toHaveCount(0);
  await expect(preview(page)).toHaveAttribute('data-shown', 'true');
  await expect(head(page)).toContainText('Link fixtu...');
  await expect.poll(() => details(mockApi).length).toBe(2);
});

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
    actionCounts: { open: 0 },
  };
  return title ? { ...link, detail: { ...link, title, actions: [] } } : link;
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
    mockApi.manageRequests.filter(({ path }) => /^\/api\/(links\/\d+|actions)/.test(path)),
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
    const index = urlIndex as UrlIndex;
    const entries = Object.fromEntries(
      Object.entries(index.entries).map(([key, links]) => [
        key,
        links.map(({ linkId, folderId, savedAt, openActions }) => ({
          linkId,
          folderId,
          savedAt,
          openActions,
        })),
      ]),
    );
    await chrome.storage.local.set({ urlIndex: { ...index, version: 1, entries } });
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
      mockApi.manageRequests.filter(({ path }) => /^\/api\/(links\/\d+|actions)/.test(path)),
    ).toEqual([]);
  } finally {
    pending.resolve();
    await cdp.detach();
  }
});

test('waits for a title when a saved lookup comes from the previous background', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [savedLink(1, null, savedTitle)], folders: [] });
  await signIn(context, extensionId);
  await page.goto(`${fixture}-unsaved`);
  await expect(mate(page)).toBeVisible();
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await inContentWorld(
    page,
    extensionId,
    `{
      const sendMessage = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = async (...args) => {
        const result = await sendMessage(...args);
        if (args[0]?.type === 'url-index/lookup' && result?.status === 'saved') {
          delete result.primary.title;
        }
        return result;
      };
    }`,
  );
  await page.evaluate((url) => history.pushState(null, '', url), fixture);
  await expect(mate(page)).toHaveAttribute('aria-describedby', /.+/);
  await expect(preview(page)).toHaveCount(0);
  expect(errors).toEqual([]);

  await page.reload();
  await expect(head(page)).toHaveText(`${titlePreview}🗂️미분류`);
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
  const representative = withDetail(2, [
    { id: 1, title: '일반 액션' },
    { id: 2, title: '임박 액션', reminderAt: new Date(Date.now() + 60 * 60_000).toISOString() },
    { id: 3, title: '기한이 지난 액션', reminderAt: new Date(yesterday).toISOString() },
    {
      id: 4,
      title: '완료한 액션',
      completedAt: '2020-01-01T00:00:00Z',
      reminderAt: new Date(yesterday).toISOString(),
    },
  ]);
  representative.detail.title = savedTitle.repeat(3);
  mockApi.indexDatasets.set('A', {
    links: [savedLink(1), representative],
    folders: [{ ...folder, name: '아주 긴 폴더 이름을 표시하는 저장 폴더'.repeat(2) }],
  });
  await signIn(context, extensionId);
  await page.goto(fixture);
  const background = await worker(context);
  for (const accent of ['gray', 'pink', 'blue']) {
    await background.evaluate(
      (accent) => chrome.storage.sync.set({ 'settings.appearance.accent': accent }),
      accent,
    );
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      const themed = page.locator(
        `[data-theme="${theme}"][data-accent="${accent}"] .saved-preview`,
      );
      await expect(themed).toBeVisible();
      await expect(themed).toHaveCSS('box-shadow', 'none');
      for (const actionsStyle of ['summary', 'full'] as const) {
        await setPreview(context, { actions: true, actionsStyle });
        await expect(themed).toHaveAttribute('data-shape', 'card');
        await expect(
          themed
            .locator(
              actionsStyle === 'summary' ? '.saved-preview-summary' : '.saved-preview-action',
            )
            .first(),
        ).toBeVisible();
        expect(
          (await themed.locator('.saved-preview-name').boundingBox())!.width,
        ).toBeGreaterThanOrEqual(72);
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
              '.saved-preview-title, .saved-preview-name, .saved-preview-more, .saved-preview-summary > span, .saved-preview-action-title, .saved-preview-schedule',
            ),
            (text) => {
              const foreground = luminance(getComputedStyle(text).color);
              return (
                (Math.max(background, foreground) + 0.05) /
                (Math.min(background, foreground) + 0.05)
              );
            },
          );
        });
        expect(ratios).toHaveLength(actionsStyle === 'summary' ? 6 : 10);
        for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});
