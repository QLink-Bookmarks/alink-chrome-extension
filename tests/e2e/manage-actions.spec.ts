import type { BrowserContext, Page } from '@playwright/test';
import type { ManageAction } from '../../src/features/manage/messages';
import { settingsKeys } from '../../src/features/settings/settings-keys';
import {
  dialog,
  expect,
  expectSaveInputFocus,
  login,
  mate,
  mockOrigin,
  popupUrl,
  stage,
  test,
  themeColor,
  worker,
} from './support/bubble-fixture';
import type { startMockApi } from './support/mock-api';

declare const chrome: typeof import('wxt/browser').browser;

test.use({ trace: 'off' });

const url = `${mockOrigin}/fixture/page/manage-actions`;
const actionRow = (page: Page, title: string) =>
  dialog(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('checkbox', { name: title, exact: true }) });
const button = (page: Page, name: string) =>
  dialog(page).getByRole('button', { name, exact: true });
const menuActions = (page: Page) => dialog(page).getByRole('button', { name: /^액션(?: |$)/ });
const titleInput = (page: Page) => dialog(page).getByRole('textbox', { name: '액션 제목' });
const save = (page: Page) => button(page, '저장');
const future = '2090-12-08';
const past = new Date('2020-12-07T10:30:00').toISOString();
const action = (id: number, title: string, fields?: Partial<ManageAction>) => ({
  id,
  title,
  ...fields,
});
const saveFailure = '액션을 저장하지 못했어요. 잠시 후 다시 시도해주세요.';
const rowFailure = '저장하지 못한 액션이에요';

type MockApi = Awaited<ReturnType<typeof startMockApi>>;

function writes(mockApi: MockApi) {
  return mockApi.manageRequests
    .filter(({ method }) => method !== 'GET')
    .map(({ method, path, body }) => ({ method, path, body }));
}

async function start(
  page: Page,
  context: BrowserContext,
  extensionId: string,
  mockApi: MockApi,
  actions: Partial<ManageAction>[],
  isOwner = true,
) {
  const saved = {
    id: 1,
    url,
    createdAt: '2026-12-07T00:00:00Z',
    folderId: null,
    folderName: null,
    folderEmoji: null,
    actionCounts: { open: actions.filter(({ completedAt }) => !completedAt).length },
  };
  const link = { ...saved, detail: { ...saved, isOwner, actions: actions } };
  mockApi.indexDatasets.set('A', { links: [link], folders: [] });
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login?account=A`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.getByRole('button', { name: '지금 갱신' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  await expect
    .poll(() =>
      auth.evaluate((url) => chrome.runtime.sendMessage({ type: 'manage/links', url }), url),
    )
    .toMatchObject({ status: 'ready' });
  await page.goto(url);
  await page.bringToFront();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.saved-liner[data-surface="mate"], .saved-preview')).toBeVisible();
  await mate(page).click();
  await openActions(page);
  return link;
}

async function openActions(page: Page) {
  await menuActions(page).click();
  await expect(dialog(page)).toHaveAccessibleName('액션');
}

test('adds an inline action with native date and time defaults and isolated title input', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await start(page, context, extensionId, mockApi, []);
  await expect(dialog(page)).toContainText('아직 액션이 없어요');
  await expect(button(page, '액션 추가')).toBeFocused();
  await expect(save(page)).toBeDisabled();
  await page.evaluate(() => {
    for (const name of [
      'beforeinput',
      'input',
      'compositionstart',
      'compositionupdate',
      'compositionend',
    ]) {
      document.body.addEventListener(name, () => {
        document.body.dataset.actionInputLeaked = name;
      });
    }
  });
  await button(page, '액션 추가').click();
  await expect(dialog(page)).toBeInViewport({ ratio: 1 });
  await expect(save(page)).toBeInViewport({ ratio: 1 });
  await expectSaveInputFocus(titleInput(page));
  await expect(button(page, '알림 지우기')).toHaveCount(0);
  const check = dialog(page).getByRole('checkbox');
  await page.keyboard.press('Shift+Tab');
  await expect(check).toBeFocused();
  await expect(check).toMatchAriaSnapshot('- checkbox "액션 제목" [disabled]');
  await expect(check).toHaveAccessibleDescription('접으면 완료를 표시할 수 있어요');
  await page.keyboard.press('Space');
  await expect(check).not.toBeChecked();
  await expect(titleInput(page)).toHaveAttribute('maxlength', '50');
  await titleInput(page).fill('a'.repeat(51));
  await expect(titleInput(page)).toHaveValue('a'.repeat(50));
  await titleInput(page).press('End');
  await titleInput(page).press('Backspace');
  await titleInput(page).press('b');
  for (const name of ['compositionstart', 'compositionupdate', 'compositionend']) {
    await titleInput(page).dispatchEvent(name, { bubbles: true, composed: true, data: '한' });
  }
  await titleInput(page).fill('재료 준비');
  await expect(page.locator('body')).not.toHaveAttribute('data-action-input-leaked');

  const date = dialog(page).getByLabel('날짜', { exact: true });
  const time = dialog(page).getByLabel('시간', { exact: true });
  const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
  await expect(date).toHaveAttribute('min', today);
  await date.fill(future);
  await expect(time).toHaveValue('09:00');
  await button(page, '알림 지우기').click();
  await expect(date).toHaveValue('');
  await expect(time).toHaveValue('');
  await expect(button(page, '알림 지우기')).toHaveCount(0);
  await time.fill('18:40');
  await expect(date).toHaveValue(today);
  await date.fill(future);
  await button(page, '접기').click();
  const collapsed = actionRow(page, '재료 준비').getByRole('button', { name: /재료 준비/ });
  await expect(collapsed).toBeFocused();
  await expect(dialog(page)).toContainText('12/08 18:40');
  await expect(button(page, '액션 추가')).toBeVisible();
  await expect(writes(mockApi)).toEqual([]);
  await save(page).click();
  await expect(dialog(page)).toContainText('저장했어요');
  await expect(save(page)).toBeDisabled();
  expect(writes(mockApi)).toEqual([
    {
      method: 'POST',
      path: '/api/actions',
      body: {
        linkId: 1,
        title: '재료 준비',
        reminderAt: new Date(`${future}T18:40:00`).toISOString(),
        repeatDays: null,
        repeatTime: null,
        repeatUntil: null,
        repeatTimezone: null,
      },
    },
  ]);
});

test('validates edited rows before sending and silently discards a blank new row', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  await start(page, context, extensionId, mockApi, [action(1, '지난 액션', { reminderAt: past })]);
  await expect(dialog(page).getByRole('checkbox', { name: '지난 액션' })).toBeFocused();
  await actionRow(page, '지난 액션')
    .getByRole('button', { name: /^지난 액션/ })
    .click();
  const date = dialog(page).getByLabel('날짜', { exact: true });
  const time = dialog(page).getByLabel('시간', { exact: true });
  await expect(dialog(page)).toContainText('이미 지난 시간이에요');
  await expect(time).not.toHaveAttribute('aria-invalid', 'true');
  await expect(button(page, '알림 지우기')).toBeVisible();
  await titleInput(page).fill('제목만 수정');
  await save(page).click();
  await expect(time).toBeFocused();
  await expect(time).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog(page)).toContainText('이미 지난 시간이에요');
  await titleInput(page).fill('');
  await save(page).click();
  await expect(titleInput(page)).toBeFocused();
  await expect(dialog(page)).toContainText('액션 제목을 입력해 주세요');
  await titleInput(page).fill('수정한 액션');
  await date.fill('');
  await save(page).click();
  await expect(date).toBeFocused();
  await expect(dialog(page)).toContainText('날짜를 선택해주세요.');
  await date.fill(future);
  await time.fill('');
  await save(page).click();
  await expect(time).toBeFocused();
  await expect(dialog(page)).toContainText('시간을 선택해주세요.');
  await expect(writes(mockApi)).toEqual([]);
  await button(page, '알림 지우기').click();
  await button(page, '액션 추가').click();
  await expect(titleInput(page)).toHaveCount(2);
  await dialog(page).getByLabel('날짜', { exact: true }).last().fill(future);
  await save(page).click();
  await expect(titleInput(page).last()).toBeFocused();
  await expect(dialog(page)).toContainText('액션 제목을 입력해 주세요');
  await button(page, '알림 지우기').click();
  await save(page).click();
  await expect(dialog(page).getByRole('checkbox')).toHaveCount(1);
  await expect(dialog(page)).toContainText('저장했어요');
  expect(writes(mockApi).map(({ method, path }) => ({ method, path }))).toEqual([
    { method: 'PUT', path: '/api/actions/1' },
  ]);
});

test('updates completion immediately, preserves other rows and scrolls to a failed check', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const actions = [
    action(1, '미완료'),
    action(2, '지남', { reminderAt: past }),
    action(3, '완료', { completedAt: past }),
    action(4, '반복', {
      repeatDays: ['THU', 'MON'],
      repeatTime: '08:00',
      repeatUntil: '2090-12-31T14:00:00Z',
    }),
    ...Array.from({ length: 13 }, (_, index) => action(index + 5, `액션 ${index + 5}`)),
  ];
  await start(page, context, extensionId, mockApi, actions);
  await expect(actionRow(page, '지남')).toContainText('12/07 10:30 (지남)');
  const overdue = actionRow(page, '지남').locator('.manage-action-schedule');
  await expect(overdue).toHaveCSS('color', await themeColor(overdue, '--destructive-text'));
  await expect(actionRow(page, '완료').locator('.manage-action-title')).toHaveCSS(
    'text-decoration-line',
    'line-through',
  );
  await expect(actionRow(page, '미완료').locator('.manage-action-pencil')).toBeVisible();
  await expect(actionRow(page, '반복')).toContainText('매주 월·목 오전 8:00 · 12월 31일까지');
  await expect(actionRow(page, '반복')).toContainText('반복 액션은 앱에서 고칠 수 있어요');
  await expect(actionRow(page, '반복').getByRole('button')).toHaveCount(0);
  const gate = Promise.withResolvers<void>();
  mockApi.manageBehavior.beforeResponse = (request) =>
    request.pathname === '/api/actions/4/completed' ? gate.promise : Promise.resolve();
  const repeatCheck = actionRow(page, '반복').getByRole('checkbox');
  try {
    await repeatCheck.dblclick({ force: true });
    await expect(repeatCheck).toBeChecked();
    await expect(repeatCheck).toBeDisabled();
    await expect(actionRow(page, '미완료').getByRole('checkbox')).toBeEnabled();
    await expect.poll(() => writes(mockApi)).toHaveLength(1);
  } finally {
    gate.resolve();
  }
  await expect(repeatCheck).toBeEnabled();
  await expect(save(page)).toBeDisabled();
  await button(page, '뒤로').click();
  await expect(menuActions(page)).toContainText('미완료 15개');
  await openActions(page);
  await repeatCheck.click();
  await expect(repeatCheck).not.toBeChecked();
  await expect(repeatCheck).toBeEnabled();
  const backBox = await button(page, '뒤로').boundingBox();
  const saveBox = await save(page).boundingBox();
  const last = actionRow(page, '액션 17');
  await last.scrollIntoViewIfNeeded();
  expect((await button(page, '뒤로').boundingBox())?.y).toBe(backBox?.y);
  expect((await save(page).boundingBox())?.y).toBe(saveBox?.y);

  mockApi.manageBehavior.beforeResponse = async (request) =>
    request.pathname === '/api/actions/17/completed' ? 403 : undefined;
  await last.getByRole('checkbox').click();
  await expect(dialog(page).getByRole('alert')).toHaveText('완료 표시를 바꾸지 못했어요');
  await expect(dialog(page).getByRole('alert')).toBeInViewport();
  await expect(last.getByRole('checkbox')).not.toBeChecked();
  await expect(last.getByRole('checkbox')).toBeEnabled();
  await expect(last).toHaveCSS('border-top-color', await themeColor(last, '--destructive'));
  mockApi.manageBehavior.beforeResponse = undefined;
  await last.getByRole('checkbox').click();
  await expect(last.getByRole('checkbox')).toBeChecked();
  await expect(last.getByRole('checkbox')).toBeEnabled();
});

test('preserves draft changes through folding, navigation and deletion until save', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  await start(page, context, extensionId, mockApi, [
    action(1, '기존 액션'),
    action(2, '삭제할 액션'),
    action(3, '반복 액션', { repeatDays: ['MON'], repeatTime: '09:00' }),
  ]);
  await actionRow(page, '기존 액션').getByRole('button', { name: '기존 액션' }).click();
  await titleInput(page).fill('수정한 액션');
  const date = dialog(page).getByLabel('날짜', { exact: true });
  const time = dialog(page).getByLabel('시간', { exact: true });
  await date.fill(future);
  await time.fill('16:15');
  await expect(actionRow(page, '수정한 액션').getByRole('checkbox')).toBeDisabled();
  await page.keyboard.press('Escape');
  const summary = actionRow(page, '수정한 액션').getByRole('button', { name: /^수정한 액션/ });
  await expect(summary).toBeFocused();
  await expect(actionRow(page, '수정한 액션').getByRole('checkbox')).toBeEnabled();
  await actionRow(page, '삭제할 액션').getByRole('button', { name: '삭제할 액션' }).click();
  await button(page, '삭제').click();
  await expect(actionRow(page, '삭제할 액션')).toHaveCount(0);
  await button(page, '액션 추가').click();
  await titleInput(page).fill('임시 액션');
  await button(page, '삭제').click();
  await expect(actionRow(page, '임시 액션')).toHaveCount(0);
  await expect(writes(mockApi)).toEqual([]);
  await button(page, '뒤로').click();
  await expect(menuActions(page)).toContainText('저장 전');
  await openActions(page);
  await expect(actionRow(page, '삭제할 액션')).toHaveCount(0);
  await expect(summary).toContainText('12/08 16:15');
  await save(page).click();
  await expect(dialog(page)).toContainText('저장했어요');
  expect(writes(mockApi).map(({ method, path }) => ({ method, path }))).toEqual([
    { method: 'DELETE', path: '/api/actions/2' },
    { method: 'PUT', path: '/api/actions/1' },
  ]);
  await button(page, '뒤로').click();
  await expect(menuActions(page)).not.toContainText('저장 전');
  await expect(menuActions(page)).toContainText('미완료 2개');
});

test('keeps the latest completion when reverting drafts and updating a completed past action', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  await start(page, context, extensionId, mockApi, [
    action(1, '기존 액션', { reminderAt: past }),
    action(2, '남은 액션'),
  ]);
  await actionRow(page, '기존 액션')
    .getByRole('button', { name: /^기존 액션/ })
    .click();
  await titleInput(page).fill('바꾼 제목');
  await button(page, '접기').click();
  await actionRow(page, '바꾼 제목').getByRole('checkbox').click();
  await expect(actionRow(page, '바꾼 제목').getByRole('checkbox')).toBeEnabled();
  await actionRow(page, '남은 액션').getByRole('button', { name: '남은 액션' }).click();
  await button(page, '삭제').click();
  await button(page, '액션 추가').click();
  await titleInput(page).fill('새 액션');
  await button(page, '되돌리기').click();
  await expect(actionRow(page, '기존 액션').getByRole('checkbox')).toBeChecked();
  await expect(actionRow(page, '남은 액션')).toBeVisible();
  await expect(actionRow(page, '새 액션')).toHaveCount(0);
  expect(writes(mockApi)).toHaveLength(1);
  await button(page, '뒤로').click();
  await expect(menuActions(page)).not.toContainText('저장 전');
  await openActions(page);
  await actionRow(page, '기존 액션')
    .getByRole('button', { name: /^기존 액션/ })
    .click();
  await titleInput(page).fill('완료한 뒤 수정');
  await save(page).click();
  await expect(dialog(page)).toContainText('저장했어요');
  await expect(actionRow(page, '완료한 뒤 수정').getByRole('checkbox')).toBeChecked();
  expect(writes(mockApi)[1]?.body).toMatchObject({ reminderAt: null });
});

test('keeps successful rows and retries only remaining rows after partial failure and reopen', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  await start(page, context, extensionId, mockApi, [
    action(1, '첫 액션'),
    ...Array.from({ length: 12 }, (_, index) => action(index + 2, `액션 ${index + 2}`)),
  ]);
  await actionRow(page, '첫 액션').getByRole('button', { name: '첫 액션' }).click();
  await titleInput(page).fill('바뀐 첫 액션');
  await button(page, '접기').click();
  await button(page, '액션 추가').click();
  await titleInput(page).fill('저장 실패한 줄');
  await button(page, '접기').click();
  await button(page, '액션 추가').click();
  await titleInput(page).fill('다음 줄');
  let reject = true;
  mockApi.manageBehavior.beforeResponse = async (request) =>
    reject && request.pathname === '/api/actions' ? 500 : undefined;
  await save(page).click();
  const failed = actionRow(page, '저장 실패한 줄');
  await expect(failed.getByRole('textbox', { name: '액션 제목' })).toBeFocused();
  await expect(failed.getByRole('textbox', { name: '액션 제목' })).toBeInViewport();
  await expect(failed).toContainText(rowFailure);
  await expect(failed).toHaveCSS('border-top-color', await themeColor(failed, '--destructive'));
  await expect(
    actionRow(page, '다음 줄').getByRole('textbox', { name: '액션 제목' }),
  ).toBeVisible();
  await expect(actionRow(page, '바뀐 첫 액션')).toContainText('저장했어요');
  await expect(actionRow(page, '바뀐 첫 액션').getByRole('textbox')).toHaveCount(0);
  await expect(dialog(page)).not.toContainText(saveFailure);
  expect(writes(mockApi).map(({ path }) => path)).toEqual(['/api/actions/1', '/api/actions']);

  await mate(page).click();
  await expect(dialog(page)).toHaveCount(0);
  await mate(page).click();
  await expect(menuActions(page)).toContainText('저장 전');
  await openActions(page);
  await expect(actionRow(page, '저장 실패한 줄')).toBeVisible();
  await expect(actionRow(page, '다음 줄')).toBeVisible();
  reject = false;
  await save(page).click();
  await expect(dialog(page)).toContainText('저장했어요');
  expect(writes(mockApi).map(({ path }) => path)).toEqual([
    '/api/actions/1',
    '/api/actions',
    '/api/actions',
    '/api/actions',
  ]);
});

test('locks controls during a save and shows only the footer error if every request fails', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  await start(page, context, extensionId, mockApi, [action(1, '첫 액션')]);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await actionRow(page, '첫 액션').getByRole('button', { name: '첫 액션' }).click();
  await titleInput(page).fill('유지할 제목');
  const gate = Promise.withResolvers<number>();
  mockApi.manageBehavior.beforeResponse = (request) =>
    request.pathname === '/api/actions/1' ? gate.promise : Promise.resolve();
  try {
    await save(page).press('Enter');
    await page.keyboard.press('Enter');
    const busy = button(page, '저장하는 중');
    await expect(busy).toBeDisabled();
    await expect(busy.locator('.save-spinner')).toBeVisible();
    await expect(stage(page).locator('[data-mate-head]')).toHaveCSS(
      'background-image',
      /saving-chain/,
    );
    await expect(titleInput(page)).toBeDisabled();
    await expect(titleInput(page)).toHaveCSS('opacity', '0.5');
    await expect(button(page, '접기')).toBeDisabled();
    await expect(button(page, '액션 추가')).toBeDisabled();
    await expect.poll(() => writes(mockApi)).toHaveLength(1);
  } finally {
    gate.resolve(403);
  }
  await expect(dialog(page).getByRole('alert')).toHaveText(saveFailure);
  await expect(dialog(page)).not.toContainText(rowFailure);
  await expect(save(page)).toBeFocused();
  await expect(titleInput(page)).toHaveValue('유지할 제목');
  mockApi.manageBehavior.beforeResponse = undefined;
  await save(page).click();
  await expect(dialog(page)).toContainText('저장했어요');
  await expect(stage(page)).toHaveAttribute('data-state', 'archive_success');
});

for (const partial of [false, true]) {
  test(`focuses a reminder the server rejected as past (partial save: ${partial})`, async ({
    page,
    context,
    extensionId,
    mockApi,
  }) => {
    await start(page, context, extensionId, mockApi, [action(1, '첫 액션')]);
    if (partial) {
      await actionRow(page, '첫 액션').getByRole('button', { name: '첫 액션' }).click();
      await titleInput(page).fill('먼저 저장한 액션');
      await button(page, '접기').click();
    }
    await button(page, '액션 추가').click();
    await titleInput(page).fill('기한이 지난 액션');
    await dialog(page).getByLabel('날짜', { exact: true }).fill(future);
    mockApi.manageBehavior.beforeResponse = async (request) =>
      request.pathname === '/api/actions' ? 'past-time' : undefined;
    await save(page).click();
    const time = dialog(page).getByLabel('시간', { exact: true });
    await expect(time).toBeFocused();
    await expect(time).toHaveAttribute('aria-invalid', 'true');
    await expect(time).toHaveAccessibleDescription('이미 지난 시간이에요');
    await expect(dialog(page)).not.toContainText(saveFailure);
    await expect(dialog(page)).not.toContainText(rowFailure);
    if (partial) await expect(actionRow(page, '먼저 저장한 액션')).toContainText('저장했어요');
    mockApi.manageBehavior.beforeResponse = undefined;
    await button(page, '알림 지우기').click();
    await save(page).click();
    await expect(dialog(page)).toContainText('저장했어요');
    expect(writes(mockApi).map(({ path }) => path)).toEqual(
      partial
        ? ['/api/actions/1', '/api/actions', '/api/actions']
        : ['/api/actions', '/api/actions'],
    );
  });
}

for (const status of [200, 500] as const) {
  test(`finishes a save with the bubble closed (response ${status})`, async ({
    page,
    context,
    extensionId,
    mockApi,
  }) => {
    const link = await start(page, context, extensionId, mockApi, [action(1, '첫 액션')]);
    await actionRow(page, '첫 액션').getByRole('button', { name: '첫 액션' }).click();
    await titleInput(page).fill('남길 제목');
    const gate = Promise.withResolvers<number | undefined>();
    mockApi.manageBehavior.beforeResponse = (request) =>
      request.pathname === '/api/actions/1' ? gate.promise : Promise.resolve();
    try {
      await save(page).click();
      await expect(button(page, '저장하는 중')).toBeVisible();
      await page.getByRole('textbox', { name: 'Text' }).click();
      await expect(dialog(page)).toHaveCount(0);
    } finally {
      gate.resolve(status === 200 ? undefined : status);
    }
    if (status === 200) {
      await expect.poll(() => link.detail.actions[0]?.title).toBe('남길 제목');
    }
    await mate(page).click();
    if (status === 500) await expect(menuActions(page)).toContainText('저장 전');
    else await expect(menuActions(page)).not.toContainText('저장 전');
    await openActions(page);
    await expect(actionRow(page, '남길 제목')).toBeVisible();
    if (status === 500) await expect(save(page)).toBeEnabled();
  });
}

for (const timezone of ['Asia/Seoul', 'America/Los_Angeles']) {
  test(`round-trips the native fields in ${timezone} in dark mode`, async ({
    page,
    context,
    extensionId,
    mockApi,
  }) => {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: timezone });
    await page.emulateMedia({ colorScheme: 'dark' });
    await start(page, context, extensionId, mockApi, []);
    await page.addStyleTag({
      content:
        'input[type=date],input[type=time]{background:lime!important;color:red!important;width:1px!important}',
    });
    await button(page, '액션 추가').click();
    await titleInput(page).fill('시각 확인');
    const date = dialog(page).getByLabel('날짜', { exact: true });
    const time = dialog(page).getByLabel('시간', { exact: true });
    await date.fill(future);
    await time.fill('09:30');
    for (const field of [date, time]) {
      await expect(field).toHaveCSS('color-scheme', 'dark');
      await expect(field).not.toHaveCSS('width', '1px');
      await expect(field).not.toHaveCSS('background-color', 'rgb(0, 255, 0)');
    }
    await expect(save(page)).toHaveCSS(
      'background-color',
      await themeColor(save(page), '--primary'),
    );
    await save(page).click();
    await expect(dialog(page)).toContainText('저장했어요');
    expect(writes(mockApi)[0]?.body?.reminderAt).toBe(
      timezone === 'Asia/Seoul' ? '2090-12-08T00:30:00.000Z' : '2090-12-08T17:30:00.000Z',
    );
    await mate(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await mate(page).click();
    await openActions(page);
    await actionRow(page, '시각 확인')
      .getByRole('button', { name: /^시각 확인/ })
      .click();
    await expect(date).toHaveValue(future);
    await expect(time).toHaveValue('09:30');
  });
}

test('keeps native action fields on the selected theme while the bubble stays open', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const service = await worker(context);
  await service.evaluate((key) => chrome.storage.sync.set({ [key]: 'light' }), settingsKeys.theme);
  await page.emulateMedia({ colorScheme: 'dark' });
  await start(page, context, extensionId, mockApi, []);
  const add = button(page, '액션 추가');
  await add.click();
  const fields = [
    dialog(page).getByLabel('날짜', { exact: true }),
    dialog(page).getByLabel('시간', { exact: true }),
    titleInput(page),
  ];
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html#general`);
  const themeRoot = dialog(page).locator('..');

  async function expectFields(theme: 'light' | 'dark') {
    await expect(themeRoot).toHaveAttribute('data-theme', theme);
    for (const field of fields) {
      await expect(field).toHaveCSS('color-scheme', theme);
      await expect(field).toHaveCSS(
        'background-color',
        theme === 'light'
          ? await themeColor(field, '--card')
          : await themeColor(field, '--input', 30),
      );
    }
  }

  await expectFields('light');
  await page.bringToFront();
  await add.hover();
  await expect(add).toHaveCSS('background-color', await themeColor(add, '--accent'));

  await page.emulateMedia({ colorScheme: 'light' });
  await options.getByText('다크', { exact: true }).click();
  await expectFields('dark');

  await page.emulateMedia({ colorScheme: 'dark' });
  await options.getByText('라이트', { exact: true }).click();
  await expectFields('light');

  await options.getByText('시스템', { exact: true }).click();
  await expectFields('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expectFields('light');
});

test('applies the explicit theme to the popup action fields and settings with the opposite system theme', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  await start(page, context, extensionId, mockApi, []);
  const service = await worker(context);
  const opened = context.waitForEvent('page');
  await service.evaluate(
    (url) => chrome.tabs.create({ url, active: false }),
    popupUrl(extensionId),
  );
  const popup = await opened;
  const panel = popup.locator('.manage-panel');
  await panel.getByRole('button', { name: /^액션/ }).click();
  await panel.getByRole('button', { name: '액션 추가' }).click();
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html#general`);

  for (const [theme, system, label] of [
    ['light', 'dark', '라이트'],
    ['dark', 'light', '다크'],
  ] as const) {
    await popup.emulateMedia({ colorScheme: system });
    await options.emulateMedia({ colorScheme: system });
    await options.getByText(label, { exact: true }).click();
    await expect(popup.locator('html')).toHaveAttribute('data-theme', theme);
    for (const name of ['날짜', '시간']) {
      const field = panel.getByLabel(name, { exact: true });
      await expect(field).toHaveCSS('color-scheme', theme);
      await expect(field).toHaveCSS(
        'background-color',
        theme === 'light'
          ? await themeColor(field, '--card')
          : await themeColor(field, '--input', 30),
      );
    }
    const settingsRoot = options.locator('html');
    await expect(settingsRoot).toHaveAttribute('data-theme', theme);
    await expect(settingsRoot).toHaveCSS(
      'background-color',
      await themeColor(options.getByRole('heading', { level: 1 }), '--background'),
    );
  }
});

test('replaces an action draft with an external change on reopening', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const link = await start(page, context, extensionId, mockApi, [action(1, '첫 액션')]);
  await actionRow(page, '첫 액션').getByRole('button', { name: '첫 액션' }).click();
  await titleInput(page).fill('초안');
  await mate(page).click();
  await expect(dialog(page)).toHaveCount(0);
  link.detail.actions[0]!.title = '앱에서 바꾼 제목';
  await mate(page).click();
  await expect(menuActions(page)).not.toContainText('저장 전');
  await openActions(page);
  await expect(actionRow(page, '앱에서 바꾼 제목')).toBeVisible();
  await expect(save(page)).toBeDisabled();
  expect(writes(mockApi)).toEqual([]);
});

test('clears an unsaved action draft when the page address changes', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  await start(page, context, extensionId, mockApi, [action(1, '첫 액션')]);
  await actionRow(page, '첫 액션').getByRole('button', { name: '첫 액션' }).click();
  await titleInput(page).fill('주소가 바뀌기 전 초안');
  await page.evaluate(() => history.pushState({}, '', '/fixture/page/manage-actions-other'));
  await expect(dialog(page)).toHaveCount(0);
  await page.evaluate(() => history.back());
  await expect(page).toHaveURL(url);
  await expect(page.locator('.saved-liner[data-surface="mate"], .saved-preview')).toBeVisible();
  await mate(page).click();
  await openActions(page);
  await expect(actionRow(page, '첫 액션')).toBeVisible();
  await expect(save(page)).toBeDisabled();
  expect(writes(mockApi)).toEqual([]);
});

test('uses the primary token in each accent and keeps read-only rows locked', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  const link = await start(page, context, extensionId, mockApi, [action(1, '첫 액션')]);
  const service = await worker(context);
  await button(page, '액션 추가').click();
  await titleInput(page).fill('테마 확인');
  for (const accent of ['gray', 'pink', 'blue']) {
    await service.evaluate(
      (accent) => chrome.storage.sync.set({ 'settings.appearance.accent': accent }),
      accent,
    );
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await expect
        .poll(() =>
          save(page).evaluate((button) => {
            const themed = button.closest<HTMLElement>('[data-theme][data-accent]');
            return [themed?.dataset.theme, themed?.dataset.accent];
          }),
        )
        .toEqual([theme, accent]);
      await expect
        .poll(async () => {
          const expected = await themeColor(save(page), '--primary');
          const actual = await save(page).evaluate(
            (button) => getComputedStyle(button).backgroundColor,
          );
          return actual === expected;
        })
        .toBe(true);
      await expect(actionRow(page, '첫 액션')).toHaveCSS('box-shadow', 'none');
    }
  }
  await mate(page).click();
  await expect(dialog(page)).toHaveCount(0);
  link.detail.isOwner = false;
  await mate(page).click();
  await openActions(page);
  const first = actionRow(page, '첫 액션');
  await expect(button(page, '뒤로')).toBeFocused();
  await expect(first.getByRole('checkbox')).toBeDisabled();
  await expect(first.locator('.manage-action-pencil')).toHaveCount(0);
  await expect(first.getByRole('button')).toHaveCount(0);
  await expect(button(page, '액션 추가')).toHaveCount(0);
  await expect(save(page)).toHaveCount(0);
  expect(writes(mockApi)).toEqual([]);
});

for (const mutation of ['save', 'check'] as const) {
  test(`shows the missing-link screen after a ${mutation} returns not found`, async ({
    page,
    context,
    extensionId,
    mockApi,
  }) => {
    await start(page, context, extensionId, mockApi, [action(1, '첫 액션')]);
    mockApi.indexDatasets.get('A')!.links = [];
    if (mutation === 'save') {
      await actionRow(page, '첫 액션').getByRole('button', { name: '첫 액션' }).click();
      await titleInput(page).fill('고친 액션');
      await save(page).click();
    } else {
      await actionRow(page, '첫 액션').getByRole('checkbox').click();
    }
    await expect(dialog(page)).toContainText('찾으시는 링크가 없어요');
    await expect(button(page, '뒤로')).toBeFocused();
    await mate(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator('.saved-liner[data-surface="mate"], .saved-preview')).toHaveCount(0);
  });
}

test('requests sign-in when an action save loses the session', async ({
  page,
  context,
  extensionId,
  mockApi,
}) => {
  await start(page, context, extensionId, mockApi, [action(1, '첫 액션')]);
  await actionRow(page, '첫 액션').getByRole('button', { name: '첫 액션' }).click();
  await titleInput(page).fill('남아선 안 될 액션 초안');
  mockApi.behavior.refresh = 'expired';
  mockApi.manageBehavior.beforeResponse = async () => 401;
  await save(page).click();
  await expect(login(page)).toBeVisible();
});
