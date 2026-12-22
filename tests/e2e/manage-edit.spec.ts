import type { BrowserContext, Page } from '@playwright/test';
import {
  dialog,
  expect,
  expectSaveInputFocus,
  login,
  mate,
  mockOrigin,
  stage,
  test,
  themeColor,
  worker,
} from './support/bubble-fixture';
import type { startMockApi } from './support/mock-api';

declare const chrome: typeof import('wxt/browser').browser;

test.use({ trace: 'off' });

const url = `${mockOrigin}/fixture/page/manage-edit`;
const linkPath = '/api/links/1';
const initialTitle = '파스타 레시피';
const saveFailure = '저장에 실패했어요. 잠시 후 다시 시도해주세요';
const owned = { id: 4, name: '레시피', emoji: '🍳', isShared: false };
const shared = { id: 5, name: '읽을거리', emoji: '📚', isShared: true };
const foreign = { id: 6, name: '가족 요리', emoji: '🍝', isShared: true, ownerId: 'B' };
const infoRow = (page: Page) => dialog(page).getByRole('button', { name: /^저장된 링크 정보/ });
const memoRow = (page: Page) => dialog(page).getByRole('button', { name: /^메모/ });
const titleInput = (page: Page) => dialog(page).getByRole('textbox', { name: '제목' });
const memoInput = (page: Page) => dialog(page).getByRole('textbox', { name: '메모' });
const folderButton = (page: Page) => dialog(page).getByRole('button', { name: /^폴더,/ });
const createFolderButton = (page: Page) => dialog(page).getByRole('button', { name: '새 폴더' });
const folderNameInput = (page: Page) => dialog(page).getByRole('textbox', { name: '폴더 이름' });
const saveButton = (page: Page) => dialog(page).getByRole('button', { name: '저장', exact: true });
const revertButton = (page: Page) => dialog(page).getByRole('button', { name: '되돌리기' });
const back = (page: Page) => dialog(page).getByRole('button', { name: '뒤로' });
const liner = (page: Page) => page.locator('.saved-liner[data-surface="mate"], .saved-preview');
const head = (page: Page) => stage(page).locator('[data-mate-head]');

type MockApi = Awaited<ReturnType<typeof startMockApi>>;

function seed(mockApi: MockApi, folder = owned, memo: string | null = null) {
  const link = {
    id: 1,
    url,
    createdAt: new Date(2026, 11, 7, 10, 30).toISOString(),
    folderId: folder.id,
    folderName: folder.name,
    folderEmoji: folder.emoji,
    actionCounts: { open: 1 },
  };
  const detail = {
    ...link,
    title: initialTitle,
    memo,
    isOwner: true,
    summary: null,
    tags: ['요리'],
    thumbnailUrl: null,
    faviconUrl: null,
    isVideo: true,
    sourceType: 'INPUT',
    actions: [{ id: 1, title: '재료 사기' }],
  };
  mockApi.indexDatasets.set('A', {
    links: [{ ...link, detail }],
    folders: [owned, shared, foreign],
  });
  return mockApi.indexDatasets.get('A')!;
}

async function refreshSession(auth: Page, extensionId: string) {
  const authUrl = `chrome-extension://${extensionId}/dev-auth.html`;
  await auth.goto(authUrl);
  await expect(auth.getByRole('status')).toHaveText('로그인 안 됨');
  await auth.goto(`${mockOrigin}/fixture/login?account=A`);
  await auth.goto(authUrl);
  await auth.evaluate(() => chrome.runtime.sendMessage({ type: 'dev/auth-refresh' }));
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  await expect
    .poll(() =>
      auth.evaluate((url) => chrome.runtime.sendMessage({ type: 'manage/links', url }), url),
    )
    .toMatchObject({ status: 'ready', links: [{ linkId: 1 }] });
}

async function signIn(context: BrowserContext, extensionId: string, page: Page, mockApi: MockApi) {
  const auth = await context.newPage();
  await refreshSession(auth, extensionId);
  mockApi.manageRequests.length = 0;
  await page.goto(url);
  await page.bringToFront();
  await expect(liner(page)).toBeVisible();
  return auth;
}

async function selectFolder(page: Page, name: string) {
  await folderButton(page).click();
  await dialog(page).getByRole('option', { name, exact: true }).click();
}

async function startFolderCreation(page: Page, name: string) {
  await folderButton(page).click();
  await createFolderButton(page).click();
  const input = folderNameInput(page);
  await input.fill(name);
  return input;
}

function linkWrites(mockApi: MockApi) {
  return mockApi.manageRequests.filter(({ method, path }) => path === linkPath && method !== 'GET');
}

test('loads folders on information entry, focuses the title and keeps the folder list and footer visible', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const data = seed(mockApi);
  data.folders.push(
    ...Array.from({ length: 12 }, (_, i) => ({
      id: 10 + i,
      name: `폴더 ${i + 1}`,
      emoji: null,
      isShared: false,
    })),
  );
  await signIn(context, extensionId, page, mockApi);
  expect(mockApi.manageRequests).toEqual([]);
  await mate(page).click();
  await expect(dialog(page)).toHaveAccessibleName(initialTitle);
  expect(mockApi.manageRequests.map(({ path }) => path)).toEqual([linkPath]);
  await infoRow(page).click();
  const title = titleInput(page);
  await expectSaveInputFocus(title);
  await expect(title).toHaveValue(initialTitle);
  await expect(dialog(page).locator('dd')).toHaveText(['localhost', '2026.12.07']);
  await expect(saveButton(page)).toBeDisabled();
  await title.fill('');
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog(page).getByText('제목을 입력해주세요')).toBeVisible();
  await title.fill('   ');
  await expect(saveButton(page)).toBeDisabled();
  await expect(dialog(page).getByText('제목을 입력해주세요')).toBeVisible();
  const long = '제목'.repeat(150);
  await title.fill(long);
  await title.press('x');
  await title.press('Enter');
  await expect(title).toHaveValue(long);
  await expect(title).toHaveCSS('max-height', '94px');
  await expect(title).toHaveCSS('height', '94px');
  await title.fill('제목');
  await expect(title).toHaveCSS('height', '34px');
  await folderButton(page).press('ArrowDown');
  const list = dialog(page).getByRole('listbox');
  const popover = dialog(page).locator('[data-folder-popover]');
  await expect(popover).toHaveCSS('max-height', '156px');
  await expect(popover).toHaveCSS('height', '156px');
  await expect(createFolderButton(page)).toBeVisible();
  expect((await createFolderButton(page).boundingBox())!.y).toBeLessThan(
    (await list.boundingBox())!.y,
  );
  await expect(list.getByRole('option', { selected: true })).toHaveText('🍳 레시피');
  await expect(list.getByRole('option').first()).toHaveText('🗂️ 미분류');
  await expect(list.getByRole('option', { name: '📚 읽을거리' })).toBeVisible();
  await expect(list.getByRole('option', { name: /가족 요리/ })).toHaveCount(0);
  await createFolderButton(page).click();
  for (const showError of [false, true]) {
    if (showError) {
      await folderNameInput(page).press('Enter');
      await expect(dialog(page).getByRole('alert')).toHaveText('폴더 이름을 입력해주세요.');
    }
    await expect(popover).toBeInViewport({ ratio: 1 });
    const { y, height } = (await popover.boundingBox())!;
    for (const button of [saveButton(page), revertButton(page)]) {
      await expect(button).toBeInViewport({ ratio: 1 });
      expect(y + height).toBeLessThan((await button.boundingBox())!.y);
    }
  }
  await folderNameInput(page).press('Escape');
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(folderButton(page)).toBeFocused();
  await expect(dialog(page)).toHaveAccessibleName('저장된 링크 정보');
  expect(mockApi.manageRequests.map(({ path }) => path)).toEqual([linkPath, '/api/folders']);
});

test('creates a folder as an editable selection, reverts it and keeps it available for saving', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const data = seed(mockApi);
  await signIn(context, extensionId, page, mockApi);
  await mate(page).click();
  await infoRow(page).click();

  const name = '새 레시피';
  await (await startFolderCreation(page, name)).press('Enter');
  await expect(folderButton(page)).toContainText(name);
  await expect(folderButton(page)).toBeFocused();
  await expect(saveButton(page)).toBeEnabled();
  expect(data.links[0]?.folderId).toBe(owned.id);
  expect(linkWrites(mockApi)).toEqual([]);

  await revertButton(page).click();
  await expect(folderButton(page)).toHaveText('🍳 레시피');
  await expect(saveButton(page)).toBeDisabled();
  await folderButton(page).click();
  await dialog(page).getByRole('option', { name }).click();
  await saveButton(page).click();
  await expect(dialog(page)).toContainText(`${name} · ${initialTitle}`);
  await expect(liner(page)).toContainText(name);
  expect(data.links[0]?.folderName).toBe(name);
});

test('retains a created folder and uses its name on save when the folder refresh fails', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  seed(mockApi);
  await signIn(context, extensionId, page, mockApi);
  await mate(page).click();
  await infoRow(page).click();
  const name = '재조회 실패 뒤 선택';
  const input = await startFolderCreation(page, name);
  mockApi.indexBehavior.beforeResponse = async ({ pathname }) =>
    pathname === '/api/folders' ? 500 : undefined;
  await input.press('Enter');
  await expect(folderButton(page)).toHaveAccessibleName(`폴더, ${name}`);
  await folderButton(page).click();
  await expect(
    dialog(page).getByRole('option', { name, exact: true, selected: true }),
  ).toBeVisible();
  await expect(dialog(page)).not.toContainText('폴더를 불러오지 못했어요');
  await page.keyboard.press('Escape');
  await saveButton(page).click();
  await expect(dialog(page)).toContainText(`${name} · ${initialTitle}`);
  await expect(liner(page)).toContainText(name);
});

test('locks editing actions during creation and preserves the draft and name on failure', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  seed(mockApi);
  await signIn(context, extensionId, page, mockApi);
  await mate(page).click();
  await infoRow(page).click();
  await selectFolder(page, '📚 읽을거리');
  const input = await startFolderCreation(page, owned.name);
  const response = Promise.withResolvers<void>();
  mockApi.folderCreateBehavior.beforeResponse = () => response.promise;
  try {
    await input.press('Enter');
    await expect(input).toHaveAttribute('readonly', '');
    for (const button of [folderButton(page), saveButton(page), revertButton(page)]) {
      await expect(button).toBeDisabled();
    }
    await page.keyboard.press('Enter');
    expect(mockApi.folderCreateRequests).toHaveLength(1);
  } finally {
    response.resolve();
  }
  await expect(dialog(page).getByRole('alert')).toHaveText('같은 이름의 폴더가 이미 있어요.');
  await expect(input).toHaveValue(owned.name);
  await expect(input).toBeFocused();
  for (const button of [folderButton(page), saveButton(page), revertButton(page)]) {
    await expect(button).toBeEnabled();
  }
  const name = '재시도 폴더';
  await input.fill(name);
  mockApi.folderCreateBehavior.beforeResponse = async () => 500;
  await input.press('Enter');
  await expect(dialog(page).getByRole('alert')).toHaveText(
    '폴더 생성에 실패했어요. 잠시 후 다시 시도해주세요.',
  );
  await expect(input).toHaveValue(name);
  await expect(folderButton(page)).toHaveText('📚 읽을거리');
  expect(linkWrites(mockApi)).toEqual([]);
});

test('shows the login screen when the session expires during folder creation', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const data = seed(mockApi);
  await signIn(context, extensionId, page, mockApi);
  await mate(page).click();
  await infoRow(page).click();
  const input = await startFolderCreation(page, '로그인이 필요한 폴더');
  mockApi.behavior.refresh = 'expired';
  mockApi.folderCreateBehavior.beforeResponse = async () => 401;
  await input.press('Enter');
  await expect(login(page)).toBeVisible();
  expect(data.folders).toEqual([owned, shared, foreign]);
});

test('keeps folder creation unavailable for a saved link owned by another member', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const data = seed(mockApi, foreign);
  data.links[0]!.detail!.isOwner = false;
  await signIn(context, extensionId, page, mockApi);
  await mate(page).click();
  await infoRow(page).click();
  await expect(dialog(page).getByText('🍝 가족 요리', { exact: true })).toBeVisible();
  await expect(folderButton(page)).toHaveCount(0);
  await expect(createFolderButton(page)).toHaveCount(0);
  expect(mockApi.manageRequests.some(({ path }) => path === '/api/folders')).toBe(false);
});

test('saves only a trimmed title with GET then PUT using the latest complete detail', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const data = seed(mockApi);
  await signIn(context, extensionId, page, mockApi);
  await mate(page).click();
  await infoRow(page).click();
  await titleInput(page).fill('  새 제목  ');
  const detail = data.links[0]!.detail!;
  detail.memo = '앱에서 바꾼 메모';
  detail.tags = ['새 태그'];
  detail.thumbnailUrl = `${mockOrigin}/new-image.png`;
  await saveButton(page).click();
  await expect(dialog(page).getByText('저장했어요', { exact: true })).toBeVisible();
  await expect(titleInput(page)).toHaveValue('새 제목');
  await expect(dialog(page)).toContainText('🍳 레시피 · 새 제목');
  await expect(saveButton(page)).toBeDisabled();
  expect(
    mockApi.manageRequests.filter(({ path }) => path === linkPath).map(({ method }) => method),
  ).toEqual(['GET', 'GET', 'PUT', 'GET']);
  expect(linkWrites(mockApi).map(({ body }) => body)).toEqual([
    {
      url,
      title: '새 제목',
      summary: null,
      memo: detail.memo,
      tags: detail.tags,
      thumbnailUrl: detail.thumbnailUrl,
      faviconUrl: null,
      isVideo: true,
      sourceType: 'INPUT',
      folderId: owned.id,
    },
  ]);
  expect(data.links[0]?.detail?.actions).toEqual(detail.actions);
  await titleInput(page).fill('다음 변경');
  await expect(dialog(page).getByText('저장했어요', { exact: true })).toHaveCount(0);
  await back(page).click();
  await expect(dialog(page)).toHaveAccessibleName('새 제목');
});

for (const unavailable of ['failed', 'public', 'read-only'] as const) {
  test(`keeps a title save from making a PUT when fresh detail is ${unavailable}`, async ({
    context,
    extensionId,
    page,
    mockApi,
  }) => {
    const data = seed(mockApi);
    await signIn(context, extensionId, page, mockApi);
    await mate(page).click();
    await infoRow(page).click();
    await folderButton(page).waitFor();
    await titleInput(page).fill('저장할 제목');
    if (unavailable === 'failed') {
      mockApi.manageBehavior.beforeResponse = async ({ pathname }, method) =>
        pathname === linkPath && method === 'GET' ? 500 : undefined;
    } else if (unavailable === 'public') data.links[0]!.publicOnly = true;
    else data.links[0]!.detail!.isOwner = false;
    await saveButton(page).click();
    if (unavailable === 'public') {
      await expect(dialog(page)).toContainText('찾으시는 링크가 없어요');
      await expect(back(page)).toBeFocused();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(liner(page)).toHaveCount(0);
    } else {
      await expect(dialog(page).getByRole('alert')).toHaveText(saveFailure);
      await expect(titleInput(page)).toHaveValue('저장할 제목');
      await expect(saveButton(page)).toBeFocused();
    }
    expect(linkWrites(mockApi)).toEqual([]);
  });
}

test('keeps title and folder together on failure and retries them with a single PUT', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const data = seed(mockApi);
  await signIn(context, extensionId, page, mockApi);
  await mate(page).click();
  await infoRow(page).click();
  await titleInput(page).fill('바꾼 제목');
  await selectFolder(page, '📚 읽을거리');
  mockApi.manageBehavior.beforeResponse = async (_, method) => (method === 'PUT' ? 500 : undefined);
  await saveButton(page).press('Enter');
  await expect(dialog(page).getByRole('alert')).toHaveText(saveFailure);
  await expect(titleInput(page)).toHaveValue('바꾼 제목');
  await expect(folderButton(page)).toHaveText('📚 읽을거리');
  await expect(saveButton(page)).toBeFocused();
  expect(data.links[0]).toMatchObject({ folderId: owned.id, detail: { title: initialTitle } });
  mockApi.manageBehavior.beforeResponse = undefined;
  await page.keyboard.press('Enter');
  await expect(dialog(page).getByText('저장했어요', { exact: true })).toBeVisible();
  await expect(dialog(page)).toContainText('📚 읽을거리 · 바꾼 제목');
  expect(data.links[0]).toMatchObject({ folderId: shared.id, detail: { title: '바꾼 제목' } });
  expect(
    linkWrites(mockApi).map(({ method, body }) => [method, body?.title, body?.folderId]),
  ).toEqual([
    ['PUT', '바꾼 제목', shared.id],
    ['PUT', '바꾼 제목', shared.id],
  ]);
});

test('locks folder saves, preserves focus on failure and propagates a folder-only PATCH across tabs', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  seed(mockApi);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(context, extensionId, page, mockApi);
  const other = await context.newPage();
  await other.goto(url);
  await expect(liner(other)).toContainText('레시피');
  await page.bringToFront();
  await mate(page).click();
  await infoRow(page).click();
  await selectFolder(page, '📚 읽을거리');
  const first = Promise.withResolvers<number>();
  mockApi.manageBehavior.beforeResponse = (_, method) =>
    method === 'PATCH' ? first.promise : Promise.resolve();
  try {
    await saveButton(page).press('Enter');
    const busy = dialog(page).getByRole('button', { name: '저장하는 중' });
    await expect(busy).toBeFocused();
    await expect(busy).toBeDisabled();
    await expect(busy.locator('.save-spinner')).toBeVisible();
    await expect(stage(page)).toHaveAttribute('data-state', 'saving');
    await expect(head(page)).toHaveCSS('background-image', /saving-chain/);
    for (const control of [titleInput(page), folderButton(page), revertButton(page)]) {
      await expect(control).toBeDisabled();
    }
    await expect(titleInput(page)).toHaveCSS('opacity', '0.5');
    await expect(folderButton(page)).toHaveCSS('opacity', '0.5');
    await busy.dispatchEvent('click');
    await expect.poll(() => linkWrites(mockApi).length).toBe(1);
    first.resolve(500);
    await expect(dialog(page).getByRole('alert')).toHaveText(saveFailure);
    await expect(head(page)).toHaveCSS('background-image', /error/);
    await expect(folderButton(page)).toHaveText('📚 읽을거리');
    await expect(saveButton(page)).toBeFocused();
    mockApi.manageBehavior.beforeResponse = undefined;
    await page.keyboard.press('Enter');
    await expect(dialog(page).getByText('저장했어요', { exact: true })).toBeVisible();
    await expect(saveButton(page)).toBeDisabled();
    await expect(liner(page)).toContainText('읽을거리');
    await expect(liner(other)).toContainText('읽을거리');
    await expect(head(page)).toHaveCSS('background-image', /folder-check/);
    await selectFolder(page, '🗂️ 미분류');
    await saveButton(page).click();
    await expect(dialog(page).getByText('저장했어요', { exact: true })).toBeVisible();
    await mate(page).click();
    await page.mouse.move(150, 100);
    await expect(stage(page)).toHaveAttribute('data-state', 'archived_no_folder');
    await expect(head(page)).toHaveCSS('background-image', /\/check\./);
    await expect(liner(other)).toContainText('미분류');
    expect(linkWrites(mockApi).map(({ method, body }) => [method, body])).toEqual([
      ['PATCH', { folderId: shared.id }],
      ['PATCH', { folderId: shared.id }],
      ['PATCH', { folderId: 0 }],
    ]);
  } finally {
    first.resolve(500);
  }
});

test('keeps facts on folder fetch failure and shows a foreign current folder first after retry', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  seed(mockApi, foreign);
  await signIn(context, extensionId, page, mockApi);
  const response = Promise.withResolvers<number>();
  mockApi.manageBehavior.beforeResponse = ({ pathname }) =>
    pathname === '/api/folders' ? response.promise : Promise.resolve();
  try {
    await mate(page).click();
    await infoRow(page).click();
    await expect(dialog(page).locator('.save-folder-skeleton')).toBeVisible();
    response.resolve(500);
    await expect(dialog(page)).toContainText('폴더를 불러오지 못했어요');
    await expect(titleInput(page)).toHaveValue(initialTitle);
    await expect(dialog(page).locator('dd')).toHaveText(['localhost', '2026.12.07']);
    mockApi.manageBehavior.beforeResponse = undefined;
    await dialog(page).getByRole('button', { name: '다시 시도' }).click();
    await expect(folderButton(page)).toHaveText('🍝 가족 요리');
    await folderButton(page).click();
    const list = dialog(page).getByRole('listbox');
    await expect(list.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
    await expect(list.getByRole('option')).toHaveText([
      '🍝 가족 요리',
      '🗂️ 미분류',
      '🍳 레시피',
      '📚 읽을거리',
    ]);
    await list.getByRole('option', { name: '🍳 레시피' }).click();
    await saveButton(page).click();
    await expect(dialog(page)).toContainText('🍳 레시피 · 파스타 레시피');
  } finally {
    response.resolve(500);
  }
});

test('edits, trims and clears a memo with one-field PATCH requests and scrolls long text inside the field', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const data = seed(mockApi);
  await signIn(context, extensionId, page, mockApi);
  await mate(page).click();
  await memoRow(page).click();
  const memo = memoInput(page);
  await expectSaveInputFocus(memo);
  await expect(memo).toHaveAttribute('placeholder', '메모를 입력해주세요');
  await expect(memo).toHaveCSS('height', '94px');
  await expect(saveButton(page)).toBeDisabled();
  const long = '긴 메모\n'.repeat(12);
  await memo.fill(long);
  await expect(memo).toHaveCSS('height', '214px');
  expect(await memo.evaluate((element) => element.scrollHeight)).toBeGreaterThan(214);
  await memo.fill('  재료 준비  \n둘째 줄  ');
  mockApi.manageBehavior.beforeResponse = async (_, method) =>
    method === 'PATCH' ? 403 : undefined;
  await saveButton(page).press('Enter');
  await expect(dialog(page).getByRole('alert')).toHaveText(saveFailure);
  await expect(memo).toHaveValue('  재료 준비  \n둘째 줄  ');
  await expect(saveButton(page)).toBeFocused();
  mockApi.manageBehavior.beforeResponse = undefined;
  await page.keyboard.press('Enter');
  await expect(memo).toHaveValue('재료 준비  \n둘째 줄');
  await expect(dialog(page).getByText('저장했어요', { exact: true })).toBeVisible();
  await back(page).click();
  await expect(memoRow(page)).toContainText('재료 준비');
  await memoRow(page).click();
  await expect(memo).toHaveValue('재료 준비  \n둘째 줄');
  await memo.fill('  ');
  await saveButton(page).click();
  await expect(memo).toHaveValue('');
  await back(page).click();
  await expect(memoRow(page)).toContainText('—');
  expect(data.links[0]?.detail?.memo).toBeNull();
  expect(linkWrites(mockApi).map(({ method, body }) => [method, body])).toEqual([
    ['PATCH', { memo: '재료 준비  \n둘째 줄' }],
    ['PATCH', { memo: '재료 준비  \n둘째 줄' }],
    ['PATCH', { memo: '' }],
  ]);
});

test('keeps English and Korean memo input and composition events inside the Shadow DOM', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  seed(mockApi);
  await signIn(context, extensionId, page, mockApi);
  await mate(page).click();
  await memoRow(page).click();
  await page.evaluate(() => {
    for (const target of [document, window]) {
      for (const type of [
        'beforeinput',
        'input',
        'textInput',
        'compositionstart',
        'compositionupdate',
        'compositionend',
      ]) {
        target.addEventListener(type, () => {
          document.body.dataset.bubbledInput = `${document.body.dataset.bubbledInput ?? ''} ${type}`;
        });
      }
    }
  });
  const cdp = await context.newCDPSession(page);
  const memo = memoInput(page);
  await memo.pressSequentially('Test ');
  for (const text of ['ㅎ', '하', '한']) {
    await cdp.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  }
  await cdp.send('Input.insertText', { text: '한' });
  await expect(memo).toHaveValue('Test 한');
  await expect(page.locator('body')).not.toHaveAttribute('data-bubbled-input');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('textbox', { name: 'Text' }).pressSequentially('X');
  await expect(page.locator('body')).toHaveAttribute('data-bubbled-input', /beforeinput.*input/);
  await cdp.detach();
});

for (const outcome of ['saved', 'failed'] as const) {
  test(`continues a pending memo save across close and reopen when the request ${outcome}`, async ({
    context,
    extensionId,
    page,
    mockApi,
  }) => {
    seed(mockApi, owned, '기존 메모');
    await signIn(context, extensionId, page, mockApi);
    await mate(page).click();
    await memoRow(page).click();
    await memoInput(page).fill('새 메모');
    const response = Promise.withResolvers<number | void>();
    mockApi.manageBehavior.beforeResponse = (_, method) =>
      method === 'PATCH' ? response.promise : Promise.resolve();
    try {
      await saveButton(page).click();
      await expect(dialog(page).getByRole('button', { name: '저장하는 중' })).toBeVisible();
      await mate(page).click();
      await expect(dialog(page)).toHaveCount(0);
      await mate(page).click();
      await memoRow(page).click();
      await expect(memoInput(page)).toHaveValue('새 메모');
      const busy = dialog(page).getByRole('button', { name: '저장하는 중' });
      await expect(busy).toBeDisabled();
      await busy.dispatchEvent('click');
      response.resolve(outcome === 'failed' ? 500 : undefined);
      await expect(busy).toHaveCount(0);
      await expect(memoInput(page)).toHaveValue('새 메모');
      if (outcome === 'saved') await expect(saveButton(page)).toBeDisabled();
      else await expect(saveButton(page)).toBeEnabled();
      await back(page).click();
      if (outcome === 'saved') await expect(memoRow(page)).toHaveText(/메모새 메모/);
      else await expect(memoRow(page)).toContainText('저장 전');
      expect(linkWrites(mockApi)).toHaveLength(1);
    } finally {
      response.resolve(500);
    }
  });
}

test('preserves screen drafts on back, Escape and outside click and reverts without saving', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  seed(mockApi, owned, '기존 메모');
  await signIn(context, extensionId, page, mockApi);
  await mate(page).click();
  await infoRow(page).click();
  await titleInput(page).fill('제목 초안');
  await selectFolder(page, '📚 읽을거리');
  await back(page).click();
  await expect(infoRow(page)).toContainText('저장 전');
  await memoRow(page).click();
  await memoInput(page).fill('메모 초안');
  await page.keyboard.press('Escape');
  await expect(memoRow(page)).toContainText('저장 전');
  await page.getByRole('textbox', { name: 'Text' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await mate(page).click();
  await infoRow(page).click();
  await expect(titleInput(page)).toHaveValue('제목 초안');
  await expect(folderButton(page)).toHaveText('📚 읽을거리');
  await revertButton(page).click();
  await expect(saveButton(page)).toBeDisabled();
  await expect(titleInput(page)).toHaveValue(initialTitle);
  await expect(folderButton(page)).toHaveText('🍳 레시피');
  await back(page).click();
  await expect(infoRow(page)).not.toContainText('저장 전');
  await memoRow(page).click();
  await expect(memoInput(page)).toHaveValue('메모 초안');
  await revertButton(page).click();
  await expect(memoInput(page)).toHaveValue('기존 메모');
  await expect(saveButton(page)).toBeDisabled();
  await back(page).click();
  await expect(memoRow(page)).not.toContainText('저장 전');
  expect(linkWrites(mockApi)).toEqual([]);
});

test('drops conflicting information and memo drafts when reopened against newer server values', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const data = seed(mockApi, owned, '기존 메모');
  await signIn(context, extensionId, page, mockApi);
  await mate(page).click();
  await infoRow(page).click();
  await titleInput(page).fill('제목 초안');
  await selectFolder(page, '📚 읽을거리');
  await back(page).click();
  await memoRow(page).click();
  await memoInput(page).fill('메모 초안');
  await mate(page).click();
  await expect(dialog(page)).toHaveCount(0);
  Object.assign(data.links[0]!.detail!, { title: '앱 제목', memo: '앱 메모' });
  await mate(page).click();
  await expect(dialog(page)).toHaveAccessibleName('앱 제목');
  await expect(infoRow(page)).not.toContainText('저장 전');
  await expect(memoRow(page)).not.toContainText('저장 전');
  await infoRow(page).click();
  await expect(titleInput(page)).toHaveValue('앱 제목');
  await expect(folderButton(page)).toHaveText('🍳 레시피');
  await expect(saveButton(page)).toBeDisabled();
  await back(page).click();
  await memoRow(page).click();
  await expect(memoInput(page)).toHaveValue('앱 메모');
  await expect(saveButton(page)).toBeDisabled();
  expect(linkWrites(mockApi)).toEqual([]);
});

test('discards information and memo drafts at a URL or login change', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  seed(mockApi);
  const auth = await signIn(context, extensionId, page, mockApi);
  await mate(page).click();
  await infoRow(page).click();
  await titleInput(page).fill('제목 초안');
  await page.evaluate(() => history.pushState({}, '', '/fixture/page/manage-other'));
  await expect(dialog(page)).toHaveCount(0);
  await expect(liner(page)).toHaveCount(0);
  await page.evaluate(() => history.back());
  await expect(liner(page)).toBeVisible();
  await mate(page).click();
  await expect(infoRow(page)).not.toContainText('저장 전');
  await memoRow(page).click();
  await memoInput(page).fill('메모 초안');
  await auth.getByRole('button', { name: '로그아웃' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인 안 됨');
  await refreshSession(auth, extensionId);
  await page.bringToFront();
  await expect(liner(page)).toBeVisible();
  await mate(page).click();
  await expect(memoRow(page)).not.toContainText('저장 전');
  await memoRow(page).click();
  await expect(memoInput(page)).toHaveValue('');
});

test('switches a failed memo save to the missing-link screen and clears the saved marker', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const data = seed(mockApi);
  await signIn(context, extensionId, page, mockApi);
  await mate(page).click();
  await memoRow(page).click();
  await memoInput(page).fill('저장할 메모');
  data.links = [];
  await saveButton(page).click();
  await expect(dialog(page)).toContainText('찾으시는 링크가 없어요');
  await expect(dialog(page)).toHaveAccessibleName('메모');
  await expect(back(page)).toBeFocused();
  await mate(page).click();
  await page.mouse.move(150, 100);
  await expect(liner(page)).toHaveCount(0);
  await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
});

test('keeps the button and input focus styles across accent and theme combinations', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  seed(mockApi);
  await signIn(context, extensionId, page, mockApi);
  const service = await worker(context);
  for (const accent of ['gray', 'pink', 'blue']) {
    await service.evaluate(
      (accent) => chrome.storage.sync.set({ 'settings.appearance.accent': accent }),
      accent,
    );
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await mate(page).click();
      await infoRow(page).click();
      await expect(
        page.locator(`[data-theme="${theme}"][data-accent="${accent}"] .manage-panel`),
      ).toBeVisible();
      const title = titleInput(page);
      await expectSaveInputFocus(title);
      await title.fill('제목 초안');
      await folderButton(page).focus();
      await expectSaveInputFocus(folderButton(page));
      await expect(title).toHaveCSS('box-shadow', 'none');
      const save = saveButton(page);
      await expect(save).toHaveCSS('background-color', await themeColor(save, '--primary'));
      await expect(save).toHaveCSS('box-shadow', 'none');
      await revertButton(page).click();
      await expect(revertButton(page)).toHaveCount(0);
      await back(page).click();
      await memoRow(page).click();
      await expectSaveInputFocus(memoInput(page));
      await mate(page).click();
      await expect(dialog(page)).toHaveCount(0);
    }
  }
});
