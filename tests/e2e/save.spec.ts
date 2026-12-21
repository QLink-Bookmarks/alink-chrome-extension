import type { BrowserContext, Locator, Page } from '@playwright/test';
import type { MatePosition } from '../../src/features/mate/position';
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
import { mockSaveProviders } from './support/mock-api';

declare const chrome: typeof import('wxt/browser').browser;

const fixture = `${mockOrigin}/fixture/page/save`;
const saveFailure = '저장에 실패했어요. 잠시 후 다시 시도해주세요';
const unknownStatus = '저장 여부를 확인하고 있어요';
const titleInput = (page: Page) => dialog(page).getByRole('textbox', { name: '제목' });
const saveButton = (page: Page) => dialog(page).getByRole('button', { name: '저장', exact: true });
const aiButton = (page: Page) => dialog(page).getByRole('button', { name: 'AI 정리', exact: true });
const folderButton = (page: Page) => dialog(page).getByRole('button', { name: /^폴더,/ });
const createFolderButton = (page: Page) => dialog(page).getByRole('button', { name: '새 폴더' });
const folderNameInput = (page: Page) => dialog(page).getByRole('textbox', { name: '폴더 이름' });
const folderListbox = (page: Page) => dialog(page).getByRole('listbox', { name: /^폴더,/ });
const providerButton = (page: Page) => dialog(page).getByRole('button', { name: /^AI 제공자,/ });
const head = (page: Page) => stage(page).locator('[data-mate-head]');
const memoButton = (page: Page) => dialog(page).getByRole('button', { name: /^메모·액션/ });
const owned = [
  { id: 3, name: '레시피', emoji: '🍳', isShared: false, ownerId: 'A' },
  { id: 2, name: '공유 레시피', emoji: '📚', isShared: true, ownerId: 'A' },
  { id: 1, name: '다른 사람의 레시피', emoji: null, isShared: true, ownerId: 'B' },
];
const longProviders = ['MISTRAL', 'DEEPSEEK'].map((providerType, index) => ({
  providerType,
  providerId: index + 4,
  models: [{ id: index + 8, priority: 1, userProviderId: index + 13 }],
}));

test.use({ trace: 'off' });

async function signIn(context: BrowserContext, extensionId: string, account = 'A') {
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login?account=${account}`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.evaluate(() => chrome.runtime.sendMessage({ type: 'dev/auth-refresh' }));
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  return auth;
}

async function openForm(page: Page, url = fixture) {
  await page.goto(url);
  await page.bringToFront();
  await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
  await mate(page).click();
  await expect(saveButton(page)).toBeEnabled();
}

async function openFolderInput(page: Page) {
  await folderButton(page).click();
  await createFolderButton(page).click();
  return folderNameInput(page);
}

test('keeps the create control above the scrolling list at the existing height', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const folders = Array.from({ length: 12 }, (_, i) => ({
    ...owned[0]!,
    id: i + 1,
    name: `폴더 ${i + 1}`,
  }));
  mockApi.indexDatasets.set('A', { links: [], folders });
  await signIn(context, extensionId);
  await openForm(page);
  await folderButton(page).click();
  const add = createFolderButton(page);
  const list = folderListbox(page);
  const popover = dialog(page).locator('[data-folder-popover]');
  await expect(add).toHaveAttribute('title', '새 폴더');
  await expect(list.getByRole('option')).toHaveText(['미분류', ...folders.map(({ name }) => name)]);
  await expect(popover).toHaveCSS('height', '224px');
  const scroll = await list.evaluate((element) => {
    const popover = element.closest('[data-folder-popover]')!;
    const add = popover.querySelector('button')!;
    const initial = add.getBoundingClientRect().top;
    element.scrollTop = element.scrollHeight;
    const button = add.getBoundingClientRect();
    return {
      moved: button.top !== initial,
      gap: element.getBoundingClientRect().top - button.bottom,
      atEnd:
        element.scrollTop > 0 && element.scrollTop + element.clientHeight === element.scrollHeight,
    };
  });
  expect(scroll.moved).toBe(false);
  expect(scroll.gap).toBeGreaterThan(0);
  expect(scroll.atEnd).toBe(true);
  await add.click();
  const input = folderNameInput(page);
  await expect(input).toHaveAttribute('placeholder', '예: 디자인 레퍼런스');
  await expect(input).toBeFocused();
  await expect(list).toBeVisible();
});

for (const folders of [[], owned.slice(0, 1)]) {
  test(`offers creation with ${folders.length} owned folders`, async ({
    context,
    extensionId,
    page,
    mockApi,
  }) => {
    mockApi.indexDatasets.set('A', { links: [], folders });
    await signIn(context, extensionId);
    await openForm(page);
    await folderButton(page).click();
    await expect(createFolderButton(page)).toBeVisible();
    await expect(folderListbox(page).getByRole('option')).toHaveText([
      '미분류',
      ...folders.map(({ name }) => name),
    ]);
  });
}

for (const kind of ['save', 'ai', 'close'] as const) {
  test(`selects a created folder before ${kind}`, async ({
    context,
    extensionId,
    page,
    mockApi,
  }) => {
    mockApi.providerModels.set('A', mockSaveProviders);
    const response = Promise.withResolvers<void>();
    mockApi.folderCreateBehavior.beforeResponse = () => response.promise;
    await signIn(context, extensionId);
    await openForm(page);
    const input = await openFolderInput(page);
    await input.fill('  새 자료  ');
    await input.press('Enter');
    await expect(input).toHaveAttribute('readonly', '');
    await expect(input).toBeFocused();
    await expect(
      dialog(page).locator('[data-folder-popover] .motion-safe\\:animate-spin'),
    ).toBeVisible();
    await expect(folderButton(page)).toBeDisabled();
    await expect(saveButton(page)).toBeDisabled();
    await expect(aiButton(page)).toBeDisabled();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    expect(mockApi.folderCreateRequests).toHaveLength(1);
    expect(mockApi.folderCreateRequests[0]).toMatchObject({
      body: { name: '새 자료' },
      requester: 'extension',
      authorization: true,
    });
    expect(mockApi.folderCreateRequests[0]?.body).toEqual({ name: '새 자료' });
    response.resolve();
    await expect(folderListbox(page)).toHaveCount(0);
    await expect(folderButton(page)).toHaveAccessibleName('폴더, 새 자료');
    await expect(folderButton(page)).toBeFocused();
    expect(mockApi.indexDatasets.get('A')?.links).toEqual([]);
    await folderButton(page).click();
    await expect(createFolderButton(page)).toBeVisible();
    await expect(folderListbox(page).getByRole('option', { name: '새 자료' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.keyboard.press('Escape');
    if (kind === 'close') {
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0);
      await mate(page).click();
      await folderButton(page).click();
      await expect(folderListbox(page).getByRole('option', { name: '새 자료' })).toBeVisible();
      expect(mockApi.indexDatasets.get('A')?.links).toEqual([]);
    } else {
      await (kind === 'save' ? saveButton(page) : aiButton(page)).click();
      await expect.poll(() => mockApi.indexDatasets.get('A')?.links[0]?.folderName).toBe('새 자료');
      await expect(head(page)).toHaveCSS('background-image', /folder-check/);
      await expect(mate(page)).toHaveAccessibleDescription('저장됨, 새 자료');
    }
  });
}

test('validates blank and long names and waits for Hangul composition to finish', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  await signIn(context, extensionId);
  await openForm(page);
  const input = await openFolderInput(page);
  for (const blank of ['', '   ']) {
    await input.fill(blank);
    await input.press('Enter');
    await expect(input).toHaveAccessibleDescription('폴더 이름을 입력해주세요.');
    await expect(input).toBeFocused();
  }
  expect(mockApi.folderCreateRequests).toHaveLength(0);
  await input.fill('');
  await input.pressSequentially('a'.repeat(101));
  await expect(input).toHaveValue('a'.repeat(100));
  await input.fill('');
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: mockOrigin });
  await page.evaluate((name) => navigator.clipboard.writeText(name), '가'.repeat(101));
  await page.keyboard.press('ControlOrMeta+v');
  await expect(input).toHaveValue('가'.repeat(100));
  await input.fill('');

  const prefix = 'W'.repeat(99);
  const ime = await context.newCDPSession(page);
  await ime.send('Input.insertText', { text: prefix });
  for (const text of ['ㅎ', '하', '한']) {
    await ime.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
  }
  for (const key of ['Enter', 'Escape']) {
    await input.dispatchEvent('keydown', { key, isComposing: true, bubbles: true, composed: true });
    await expect(input).toHaveValue(`${prefix}한`);
    expect(mockApi.folderCreateRequests).toHaveLength(0);
  }
  await ime.send('Input.insertText', { text: '한' });
  await ime.detach();
  const name = `${prefix}한`;
  await input.press('Enter');
  await expect(folderButton(page)).toHaveAccessibleName(`폴더, ${name}`);
  expect(mockApi.folderCreateRequests.map(({ body }) => body)).toEqual([{ name }]);
  const label = folderButton(page).getByText(name, { exact: true });
  await expect(label).toHaveCSS('text-overflow', 'ellipsis');
  await folderButton(page).click();
  const optionLabel = folderListbox(page).getByText(name, { exact: true });
  await expect(optionLabel).toHaveCSS('text-overflow', 'ellipsis');
  for (const text of [label, optionLabel]) {
    await expect(text).toHaveCSS('white-space', 'nowrap');
    const widths = await text.evaluate((element) => ({
      scroll: element.scrollWidth,
      content: element.clientWidth,
      parent: element.parentElement?.clientWidth,
      className: element.className,
    }));
    expect(widths.scroll, JSON.stringify(widths)).toBeGreaterThan(widths.content);
  }
});

test('retries duplicate, server and connection failures without losing the typed name', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [], folders: owned.slice(0, 1) });
  mockApi.providerModels.set('A', mockSaveProviders);
  await signIn(context, extensionId);
  await openForm(page);
  const input = await openFolderInput(page);
  await input.fill('레시피');
  await input.press('Enter');
  await expect(input).toHaveAccessibleDescription('같은 이름의 폴더가 이미 있어요.');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toHaveValue('레시피');
  await expect(input).toBeFocused();
  expect(mockApi.indexDatasets.get('A')?.folders).toHaveLength(1);
  await input.fill('다른 이름');
  await expect(input).not.toHaveAttribute('aria-invalid');
  for (const status of [500, 'disconnect'] as const) {
    mockApi.folderCreateBehavior.beforeResponse = async () => status;
    await input.press('Enter');
    await expect(input).toHaveAccessibleDescription(
      '폴더 생성에 실패했어요. 잠시 후 다시 시도해주세요.',
    );
    await expect(input).toHaveValue('다른 이름');
    await expect(saveButton(page)).toBeEnabled();
    await expect(aiButton(page)).toBeEnabled();
    await expect(folderButton(page)).toBeEnabled();
  }
  mockApi.folderCreateBehavior.beforeResponse = undefined;
  await input.press('Enter');
  await expect(folderButton(page)).toHaveAccessibleName('폴더, 다른 이름');
  await expect(folderListbox(page)).toHaveCount(0);
});

for (const dismiss of ['outside', 'Escape'] as const) {
  test(`finishes a pending create after ${dismiss} closes the list`, async ({
    context,
    extensionId,
    page,
    mockApi,
  }) => {
    await signIn(context, extensionId);
    await openForm(page);
    for (const status of [500, undefined]) {
      const response = Promise.withResolvers<number | undefined>();
      mockApi.folderCreateBehavior.beforeResponse = () => response.promise;
      const input = await openFolderInput(page);
      await input.fill('새 서랍');
      await input.press('Enter');
      await expect(input).toHaveAttribute('readonly', '');
      if (dismiss === 'outside') await titleInput(page).click();
      else await page.keyboard.press('Escape');
      await expect(folderListbox(page)).toHaveCount(0);
      await expect(folderButton(page)).toBeDisabled();
      await folderButton(page).dispatchEvent('click');
      await expect(folderListbox(page)).toHaveCount(0);
      response.resolve(status);
      await expect(folderButton(page)).toHaveAccessibleName(
        `폴더, ${status ? '미분류' : '새 서랍'}`,
      );
      await expect(folderButton(page)).toBeEnabled();
      await folderButton(page).click();
      await expect(createFolderButton(page)).toBeVisible();
      await page.keyboard.press('Escape');
    }
  });
}

test('selects the new folder even when the list refresh fails', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  await signIn(context, extensionId);
  await openForm(page);
  const input = await openFolderInput(page);
  mockApi.indexBehavior.beforeResponse = async (url) =>
    url.pathname === '/api/folders' ? 500 : undefined;
  await input.fill('다시 읽기 실패');
  await input.press('Enter');
  await expect(folderButton(page)).toHaveAccessibleName('폴더, 다시 읽기 실패');
  await folderButton(page).click();
  await expect(folderListbox(page).getByRole('option', { name: '다시 읽기 실패' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(dialog(page)).not.toContainText('폴더를 불러오지 못했어요');
});

test('switches to login when the session expires during create', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  await signIn(context, extensionId);
  await openForm(page);
  const input = await openFolderInput(page);
  mockApi.behavior.refresh = 'expired';
  mockApi.folderCreateBehavior.beforeResponse = async () => 401;
  await input.fill('로그인 필요');
  await input.press('Enter');
  await expect(login(page)).toBeVisible();
  expect(mockApi.indexDatasets.get('A')?.folders ?? []).toEqual([]);
});

test('navigates, dismisses and edits the create row without leaking keys to the page', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [], folders: owned });
  await signIn(context, extensionId);
  await openForm(page);
  await page.evaluate(() =>
    document.addEventListener('keydown', (event) => {
      document.body.dataset.pageKey = event.key;
    }),
  );
  const trigger = folderButton(page);
  const list = folderListbox(page);
  const add = createFolderButton(page);
  await trigger.focus();
  await page.keyboard.press('ArrowDown');
  await expect(list).toBeFocused();
  const first = await list.getAttribute('aria-activedescendant');
  await page.keyboard.press('ArrowDown');
  await expect(list).not.toHaveAttribute('aria-activedescendant', first!);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(add).toBeFocused();
  await expect(add).toHaveCSS('box-shadow', /0px 0px 0px 3px/);
  await page.keyboard.press('ArrowUp');
  await expect(add).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(list).toBeFocused();
  await expect(list).toHaveAttribute('aria-activedescendant', first!);

  for (const [target, start] of [
    ['list', null],
    ['button', null],
    ['input', 'Space'],
  ] as const) {
    for (const [key, next] of [
      ['Tab', memoButton(page)],
      ['Shift+Tab', titleInput(page)],
    ] as const) {
      await expect(list).toBeFocused();
      if (target !== 'list') await page.keyboard.press('ArrowUp');
      if (start) {
        await page.keyboard.press(start);
        await folderNameInput(page).fill('버릴 이름');
      }
      await page.keyboard.press(key);
      await expect(list).toHaveCount(0);
      await expect(next).toBeFocused();
      await trigger.focus();
      await page.keyboard.press('ArrowDown');
      await expect(add).toBeVisible();
    }
  }

  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  const input = folderNameInput(page);
  await expect(input).toBeFocused();
  await input.press('Enter');
  await input.pressSequentially('kjf /');
  for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'ArrowUp', 'ArrowDown']) {
    await input.press(key);
  }
  await expect(input).toHaveValue('kjf /');
  await expect(list).toHaveAttribute('aria-activedescendant', first!);
  await expect(page.locator('body')).not.toHaveAttribute('data-page-key');
  await page.keyboard.press('Escape');
  await expect(add).toBeFocused();
  await expect(list).toBeVisible();
  await page.keyboard.press('Space');
  await expect(input).toHaveValue('');
  await input.fill('버릴 폴더');
  await list.getByRole('option', { name: '레시피', exact: true }).click();
  await expect(trigger).toHaveAccessibleName('폴더, 레시피');
  await expect(list).toHaveCount(0);
  await trigger.click();
  await expect(add).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(add).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(list).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  expect(mockApi.folderCreateRequests).toHaveLength(0);
  expect(mockApi.indexDatasets.get('A')?.links).toEqual([]);
});

test('opens with the page title and default folder, and supports the form keyboard order', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [], folders: owned });
  mockApi.providerModels.set('A', mockSaveProviders);
  mockApi.defaultProviderIds.set('A', 2);
  await signIn(context, extensionId);
  await page.route(fixture, (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'content-security-policy': "require-trusted-types-for 'script'" },
      body: '<title>Tab title</title><meta property="og:title" content="  OG   title  "><main>Link fixture</main>',
    }),
  );
  await page.goto(fixture);
  await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
  await mate(page).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toHaveAccessibleName('localhost');
  await expect(titleInput(page)).toHaveValue('Tab title');
  await expectSaveInputFocus(titleInput(page));
  await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
  await expect(stage(page)).toHaveAttribute('data-state', 'active');
  await expect(stage(page).locator('[style*="selection-"]')).toHaveCount(0);
  await expect(saveButton(page)).toBeEnabled();
  await expect(aiButton(page)).toBeEnabled();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expectSaveInputFocus(folderButton(page));
  await expect(folderButton(page)).toHaveAccessibleName('폴더, 미분류');
  await page.keyboard.press('ArrowDown');
  const folderList = dialog(page).getByRole('listbox');
  await expect(folderList.getByRole('option')).toHaveText(['미분류', '레시피', '공유 레시피']);
  await expect(folderList.getByRole('option', { name: '미분류' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(folderList).toHaveCount(0);
  await expect(folderButton(page)).toBeFocused();
  const toggle = dialog(page).getByRole('switch', { name: '액션 자동 추가' });
  for (const target of [
    memoButton(page),
    providerButton(page),
    toggle,
    saveButton(page),
    aiButton(page),
    dialog(page).getByRole('button', { name: '링크 검색' }),
    dialog(page).getByRole('button', { name: '메이트 설정' }),
    dialog(page).getByRole('button', { name: '이 사이트에서 숨기기' }),
    dialog(page).getByRole('button', { name: '닫기' }),
    titleInput(page),
  ]) {
    await page.keyboard.press('Tab');
    await expect(target).toBeFocused();
  }
  await expect(toggle).not.toBeChecked();
  await memoButton(page).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await expectSaveInputFocus(dialog(page).getByRole('textbox', { name: '메모' }));
  await page.keyboard.press('Tab');
  await expectSaveInputFocus(dialog(page).getByRole('textbox', { name: '액션' }));
  await memoButton(page).click();
  await expect(providerButton(page)).toHaveText('OpenAI기본');
  await expect(
    providerButton(page).locator('[data-provider-logo="openai"] svg:visible'),
  ).toBeVisible();
  await providerButton(page).click();
  const providerList = dialog(page).getByRole('listbox');
  await expect(providerList).toBeFocused();
  const popover = dialog(page).locator('.save-provider-list');
  const listBox = (await popover.boundingBox())!;
  expect(listBox.y + listBox.height).toBeLessThan((await providerButton(page).boundingBox())!.y);
  await expect(providerList.getByRole('option')).toHaveText(['Claude', 'OpenAI기본', 'Gemini']);
  const defaultOption = providerList.getByRole('option', { name: /OpenAI/ });
  await expect(defaultOption).toHaveAttribute('aria-selected', 'true');
  await expect(defaultOption).toHaveCSS('height', '48px');
  await expect(defaultOption.locator('.save-provider-check')).toHaveCSS('width', '18px');
  await expect(popover.locator('p')).toHaveText([
    '제공사 별 모델은 서비스의 사용량 제한에 따라 순차적으로 선택되어 사용됩니다.',
  ]);
  await expect(providerList.locator('.save-provider-notice')).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(providerButton(page)).toHaveText('Gemini');
  await providerButton(page).click();
  await expect(defaultOption).toHaveAttribute('aria-selected', 'false');
  await expect(defaultOption).toHaveText('OpenAI기본');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Escape');
  await expect(providerList).toHaveCount(0);
  await expect(dialog(page)).toBeVisible();
  await expect(providerButton(page)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(providerList).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(providerList).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await dialog(page).getByText('액션 자동 추가').click();
  await expect(toggle).toBeChecked();
  await expect(dialog(page)).toContainText('AI 정리는 요약·태그·폴더를 AI가 정해요');
  await expect(dialog(page)).not.toContainText('미분류면');
  await titleInput(page).fill('   ');
  await expect(titleInput(page)).toHaveAccessibleDescription('제목을 입력해주세요');
  await expect(titleInput(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(saveButton(page)).toBeDisabled();
  await expect(aiButton(page)).toBeDisabled();
  await titleInput(page).fill('고친 제목');
  await expect(dialog(page).getByText('제목을 입력해주세요')).toHaveCount(0);
  await expect(saveButton(page)).toBeEnabled();
  expect(
    mockApi.saveRequests
      .map(({ path, method, body, query }) => ({ path, method, body, query }))
      .sort((left, right) => left.path.localeCompare(right.path)),
  ).toEqual([
    { path: '/api/ai/providers/models', method: 'GET', body: undefined, query: { isMine: 'true' } },
    { path: '/api/users/me/settings', method: 'GET', body: undefined, query: {} },
  ]);
  expect(mockApi.indexRequests.every(({ query }) => !('url' in query) && !('title' in query))).toBe(
    true,
  );
  await folderButton(page).click();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(mate(page)).toBeFocused();
  await expect(dialog(page)).toHaveCount(0);
});

test('opens with the first provider as default when settings fail', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.providerModels.set('A', mockSaveProviders);
  mockApi.defaultProviderIds.set('A', 2);
  mockApi.saveBehavior.beforeResponse = async (url) =>
    url.pathname === '/api/users/me/settings' ? 500 : undefined;
  await signIn(context, extensionId);
  await openForm(page);
  await expect(aiButton(page)).toBeEnabled();
  await expect(providerButton(page)).toHaveText('Claude기본');
  await providerButton(page).click();
  const options = dialog(page).getByRole('option');
  await expect(options).toHaveText(['Claude기본', 'OpenAI', 'Gemini']);
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');
});

test('shows loading, retries a failed options request and supports empty options', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const response = Promise.withResolvers<number>();
  mockApi.saveBehavior.beforeResponse = () => response.promise;
  await signIn(context, extensionId);
  try {
    await page.goto(fixture);
    await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
    await mate(page).click();
    await expect(titleInput(page)).toHaveValue('Link fixture');
    await expect(dialog(page).locator('.save-folder-skeleton')).toBeVisible();
    await expect(providerButton(page)).toHaveText('불러오는 중');
    await expect(providerButton(page)).toHaveCSS('opacity', '1');
    await expect(saveButton(page)).toBeDisabled();
    await expect(aiButton(page)).toBeDisabled();
    await titleInput(page).fill('고친 제목');
    await memoButton(page).click();
    await dialog(page).getByRole('textbox', { name: '메모' }).fill('메모 내용');
    response.resolve(500);
    await expect(dialog(page).getByText('폴더를 불러오지 못했어요')).toBeVisible();
    await expect(dialog(page).getByRole('group', { name: 'AI 정리 옵션' })).toHaveCount(0);
    await expect(saveButton(page)).toBeDisabled();
    const retry = dialog(page).getByRole('button', { name: '다시 시도' });
    await expect(retry).toBeEnabled();
    await expect(retry).toHaveCSS('border-top-width', '0px');
    mockApi.saveBehavior.beforeResponse = undefined;
    await retry.click();
    await expect(saveButton(page)).toBeEnabled();
    await expect(aiButton(page)).toHaveCount(0);
    await expect(dialog(page)).not.toContainText('AI 정리는 요약·태그·폴더를 AI가 정해요');
    await folderButton(page).click();
    await expect(dialog(page).getByRole('listbox').getByRole('option')).toHaveText(['미분류']);
    await page.keyboard.press('Escape');
    await expect(titleInput(page)).toHaveValue('고친 제목');
    await expect(dialog(page).getByRole('textbox', { name: '메모' })).toHaveValue('메모 내용');
  } finally {
    response.resolve(500);
  }
});

test('keeps the focused button and draft through failure, prevents duplicate saves and closes on success', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', { links: [], folders: owned });
  mockApi.providerModels.set('A', mockSaveProviders);
  const first = Promise.withResolvers<number>();
  const second = Promise.withResolvers<void>();
  let attempts = 0;
  mockApi.saveBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links'
      ? ++attempts === 1
        ? first.promise
        : second.promise
      : Promise.resolve();
  await signIn(context, extensionId);
  try {
    await page.setViewportSize({ width: 950, height: 480 });
    await openForm(page);
    await titleInput(page).fill('저장할 제목');
    await folderButton(page).click();
    await dialog(page).getByRole('option', { name: '레시피', exact: true }).click();
    await expect(memoButton(page)).toHaveText(/선택/);
    await memoButton(page).click();
    const memo = dialog(page).getByRole('textbox', { name: '메모' });
    await memo.fill('여섯 줄보다 긴 메모\n'.repeat(30));
    await dialog(page).getByRole('textbox', { name: '액션', exact: true }).fill('재료 준비');
    await memoButton(page).click();
    await expect(memoButton(page)).toHaveText(/메모 · 액션 1개/);
    await memoButton(page).click();
    await saveButton(page).focus();
    await page.keyboard.press('Enter');
    const busy = dialog(page).getByRole('button', { name: '저장하는 중' });
    await expect(busy).toBeFocused();
    await expect(busy).toHaveAttribute('aria-busy', 'true');
    await expect(busy).toHaveAttribute('aria-disabled', 'true');
    await expect(busy.locator('svg')).toHaveCSS('animation-name', 'save-spin');
    for (const target of [
      titleInput(page),
      folderButton(page),
      memoButton(page),
      memo,
      providerButton(page),
      dialog(page).getByRole('switch'),
      aiButton(page),
    ]) {
      await expect(target).toBeDisabled();
    }
    for (const target of [
      dialog(page).getByRole('button', { name: '링크 검색' }),
      dialog(page).getByRole('button', { name: '메이트 설정' }),
      dialog(page).getByRole('button', { name: '이 사이트에서 숨기기' }),
      dialog(page).getByRole('button', { name: '닫기' }),
      busy,
    ]) {
      await page.keyboard.press('Tab');
      await expect(target).toBeFocused();
    }
    await busy.dispatchEvent('click');
    await expect(head(page)).toHaveCSS('background-image', /saving-chain/);
    first.resolve(500);
    await expect(dialog(page).getByRole('alert')).toHaveText(saveFailure);
    await expect(dialog(page).getByRole('alert')).toBeInViewport();
    await expect(saveButton(page)).toBeFocused();
    await expect(head(page)).toHaveCSS('background-image', /error/);
    await expect(titleInput(page)).toHaveValue('저장할 제목');
    await expect(memo).toHaveValue('여섯 줄보다 긴 메모\n'.repeat(30));
    await page.keyboard.press('Enter');
    await expect(dialog(page).getByRole('alert')).toHaveCount(0);
    await expect(busy).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await page.keyboard.press('Space');
    await expect(busy).toBeFocused();
    await expect(titleInput(page)).toHaveValue('저장할 제목');
    await expect(memo).toBeDisabled();
    await page.keyboard.press('Escape');
    const outside = page.getByRole('textbox', { name: 'Text' });
    await outside.focus();
    await expect.poll(() => attempts).toBe(2);
    second.resolve();
    await expect(head(page)).toHaveCSS('background-image', /folder-check/);
    await expect(stage(page)).toHaveAttribute('data-state', 'archived_folder');
    await expect(outside).toBeFocused();
    await expect(mate(page)).toHaveAttribute('aria-haspopup', 'dialog');
    await mate(page).click();
    await expect(dialog(page).getByRole('button', { name: '저장된 링크 정보' })).toBeVisible();
    const writes = mockApi.saveRequests.filter(({ body }) => !!body);
    expect(writes).toHaveLength(2);
    expect(writes.at(-1)?.body).toMatchObject({
      url: fixture,
      title: '저장할 제목',
      folderId: 3,
      tags: [],
      actions: [{ title: '재료 준비' }],
      thumbnailUrl: null,
      faviconUrl: null,
    });
  } finally {
    first.resolve(500);
    second.resolve();
  }
});

test('sends the chosen AI provider and user fields, restores keyboard focus and updates another tab', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.providerModels.set('A', mockSaveProviders);
  mockApi.defaultProviderIds.set('A', 2);
  await signIn(context, extensionId);
  const other = await context.newPage();
  await other.goto(fixture);
  await expect(head(other)).toHaveCSS('background-image', /bookmark-plus/);
  await page.goto(fixture);
  await page.bringToFront();
  await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
  await mate(page).focus();
  await page.keyboard.press('Space');
  await expect(titleInput(page)).toBeFocused();
  await titleInput(page).fill('');
  await page.keyboard.insertText('가'.repeat(301));
  await expect(titleInput(page)).toHaveValue('가'.repeat(300));
  await memoButton(page).click();
  const memo = dialog(page).getByRole('textbox', { name: '메모' });
  const action = dialog(page).getByRole('textbox', { name: '액션', exact: true });
  await memo.fill('기억할 이야기\n'.repeat(12));
  await expect(memo).toHaveCSS('height', '136px');
  expect(await memo.evaluate((element) => element.scrollHeight)).toBeGreaterThan(136);
  await action.focus();
  await page.keyboard.insertText('나'.repeat(51));
  await expect(action).toHaveValue('나'.repeat(50));
  await page.keyboard.press('Enter');
  expect(mockApi.saveRequests.filter(({ body }) => body)).toHaveLength(0);
  await providerButton(page).focus();
  await expect(providerButton(page)).toHaveText('OpenAI기본');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(providerButton(page)).toHaveText('Gemini');
  const toggle = dialog(page).getByRole('switch');
  await page.keyboard.press('Tab');
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Space');
  await aiButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toHaveCount(0);
  await expect(mate(page)).toBeFocused();
  await expect(mate(page)).toHaveCSS('outline-width', '2px');
  await expect(head(page)).toHaveCSS('background-image', /check\.png/);
  await expect(head(other)).toHaveCSS('background-image', /check\.png/);
  const writes = mockApi.saveRequests.filter(({ body }) => !!body);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    method: 'PUT',
    path: '/api/links/ai',
    body: {
      url: fixture,
      title: '가'.repeat(300),
      folderId: null,
      memo: '기억할 이야기\n'.repeat(12).trim(),
      actions: [{ title: '나'.repeat(50) }],
      userProviderId: 12,
      modelId: 7,
      generateAction: true,
      thumbnailUrl: null,
      faviconUrl: null,
    },
  });
});

test('clears drafts on same-document navigation and switches the open form to login on expiry', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const auth = await signIn(context, extensionId);
  await page.route(fixture, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<title>Link fixture</title><meta property="og:title" content="Link fixture">',
    }),
  );
  await openForm(page);
  await expect(titleInput(page)).toHaveValue('Link fixture');
  await titleInput(page).fill('이 주소에서 바꾼 제목');
  await page.keyboard.press('Escape');
  await mate(page).click();
  await expect(titleInput(page)).toHaveValue('이 주소에서 바꾼 제목');
  await page.evaluate(() => {
    history.pushState({}, '', '?next=1');
    document.title = 'Next tab title - Site';
  });
  await expect(dialog(page)).toHaveCount(0);
  await page.mouse.move(150, 100);
  await expect(head(page)).toHaveCSS('background-image', /bookmark-plus/);
  await mate(page).click();
  await expect(titleInput(page)).toHaveValue('Next tab title - Site');
  mockApi.behavior.refresh = 'expired';
  mockApi.saveBehavior.beforeResponse = async (url) =>
    url.pathname === '/api/links' ? 401 : undefined;
  await saveButton(page).click();
  await expect(login(page)).toBeVisible();
  await expect(head(page)).toBeHidden();
  await expect(stage(page)).not.toHaveAttribute('data-state', 'saving');
  await expect(auth.getByRole('status')).toHaveText('로그인 안 됨');
});

test('keeps the previous account’s folders, providers and draft out of a new session', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.indexDatasets.set('A', {
    links: [],
    folders: [{ id: 1, name: '이전 계정 폴더', emoji: null, isShared: false }],
  });
  mockApi.indexDatasets.set('B', {
    links: [],
    folders: [{ id: 2, name: '새 계정 폴더', emoji: null, isShared: false }],
  });
  mockApi.providerModels.set('A', mockSaveProviders);
  const auth = await signIn(context, extensionId);
  await openForm(page);
  await providerButton(page).click();
  await expect(dialog(page).getByRole('option', { name: 'Claude' })).toBeVisible();
  await page.keyboard.press('Escape');
  await folderButton(page).click();
  await expect(dialog(page).getByRole('option', { name: '이전 계정 폴더' })).toBeVisible();
  await page.keyboard.press('Escape');
  await titleInput(page).fill('이전 계정 제목');
  const web = await context.newPage();
  await web.goto(`${mockOrigin}/fixture/logout`);
  await auth.evaluate(() => chrome.runtime.sendMessage({ type: 'dev/auth-refresh' }));
  await expect(login(page)).toBeVisible();
  await signIn(context, extensionId, 'B');
  await expect(dialog(page)).toHaveCount(0);
  await page.bringToFront();
  const response = Promise.withResolvers<void>();
  mockApi.saveBehavior.beforeResponse = () => response.promise;
  try {
    await mate(page).click();
    await expect(titleInput(page)).toHaveValue('Link fixture');
    await expect(dialog(page).locator('.save-folder-skeleton')).toBeVisible();
    await expect(providerButton(page)).toHaveText('불러오는 중');
    await expect(saveButton(page)).toBeDisabled();
    await expect(dialog(page)).not.toContainText(/Claude|이전 계정/);
    response.resolve();
    await folderButton(page).click();
    await expect(dialog(page).getByRole('option')).toHaveText(['미분류', '새 계정 폴더']);
    await expect(aiButton(page)).toHaveCount(0);
  } finally {
    response.resolve();
  }
});

test('keeps title, memo and action input events inside the bubble during Korean composition', async ({
  context,
  extensionId,
  page,
}) => {
  await signIn(context, extensionId);
  await openForm(page);
  await memoButton(page).click();
  await page.evaluate(() => {
    const types = [
      'beforeinput',
      'input',
      'textInput',
      'compositionstart',
      'compositionupdate',
      'compositionend',
      'select',
      'selectionchange',
    ];
    for (const target of [document, window]) {
      for (const type of types) {
        target.addEventListener(type, (event) => {
          if (event.target === document) return;
          document.body.dataset.bubbledInput = `${document.body.dataset.bubbledInput ?? ''} ${type}`;
        });
      }
    }
  });
  const cdp = await context.newCDPSession(page);
  const memo = dialog(page).getByRole('textbox', { name: '메모' });
  const action = dialog(page).getByRole('textbox', { name: '액션', exact: true });
  for (const field of [titleInput(page), memo, action]) {
    await field.fill('');
    await field.pressSequentially('Test ');
    for (const text of ['ㅎ', '하', '한']) {
      await cdp.send('Input.imeSetComposition', {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      });
    }
    await cdp.send('Input.insertText', { text: '한' });
    await expect(field).toHaveValue('Test 한');
    await field.press('ControlOrMeta+a');
  }
  await expect(page.locator('body')).not.toHaveAttribute('data-bubbled-input');
  await page.keyboard.press('Escape');
  await page.getByRole('textbox', { name: 'Text' }).pressSequentially('X');
  await expect(page.locator('body')).toHaveAttribute('data-bubbled-input', /beforeinput.*input/);
  await cdp.detach();
});

test('closes a pristine form when a pending index finds a saved URL and keeps a draft until submission', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const index = Promise.withResolvers<void>();
  mockApi.indexBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links' ? index.promise : Promise.resolve();
  mockApi.indexDatasets.set('A', {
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
    folders: [],
  });
  await signIn(context, extensionId);
  try {
    const pristine = await context.newPage();
    for (const tab of [pristine, page]) {
      await tab.goto(fixture);
      await tab.bringToFront();
      await expect(head(tab)).toBeHidden();
      await mate(tab).click();
      await expect(dialog(tab)).toContainText(unknownStatus);
      await expect(saveButton(tab)).toBeEnabled();
    }
    await titleInput(page).fill('고쳐 둔 제목');
    index.resolve();
    await expect(dialog(pristine)).toHaveCount(0);
    await expect(titleInput(page)).toHaveValue('고쳐 둔 제목');
    await expect(dialog(page)).not.toContainText(unknownStatus);
    await saveButton(page).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(mockApi.saveRequests.filter(({ body }) => body)).toHaveLength(0);
  } finally {
    index.resolve();
  }
});

test('checks the local index again before submitting an unknown URL', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const index = Promise.withResolvers<void>();
  mockApi.indexBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links' ? index.promise : Promise.resolve();
  mockApi.indexDatasets.set('A', {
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
    folders: [],
  });
  const auth = await signIn(context, extensionId);
  try {
    await page.goto(fixture);
    await page.bringToFront();
    await expect(head(page)).toBeHidden();
    await mate(page).click();
    await expect(dialog(page)).toContainText(unknownStatus);
    await expect(saveButton(page)).toBeEnabled();
    const cdp = await context.newCDPSession(page);
    let world: number | undefined;
    cdp.on('Runtime.executionContextCreated', ({ context }) => {
      if (context.origin === `chrome-extension://${extensionId}`) world = context.id;
    });
    await cdp.send('Runtime.enable');
    expect(world).toBeDefined();
    await cdp.send('Runtime.evaluate', {
      contextId: world,
      expression: `
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = (message, ...args) => {
        if (message.type !== 'url-index/lookup') return send(message, ...args);
        chrome.runtime.sendMessage = send;
        globalThis.heldSaveIndexLookup = true;
        return new Promise(() => {});
      };
    `,
    });
    index.resolve();
    await expect
      .poll(() =>
        auth.evaluate(
          (url) => chrome.runtime.sendMessage({ type: 'url-index/lookup', url }),
          fixture,
        ),
      )
      .toMatchObject({ status: 'saved' });
    await expect
      .poll(
        async () =>
          (
            await cdp.send('Runtime.evaluate', {
              contextId: world,
              expression: 'globalThis.heldSaveIndexLookup',
            })
          ).result.value,
      )
      .toBe(true);
    await expect(dialog(page)).toContainText(unknownStatus);
    await saveButton(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await page.mouse.move(150, 100);
    await expect(head(page)).toHaveCSS('background-image', /check\.png/);
    expect(mockApi.saveRequests.filter(({ body }) => body)).toHaveLength(0);
    await cdp.detach();
  } finally {
    index.resolve();
  }
});

test('uses all three accents in both themes and keeps save feedback still with reduced motion', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const rejected = Promise.withResolvers<number>();
  const accepted = Promise.withResolvers<void>();
  mockApi.providerModels.set('A', mockSaveProviders);
  let attempts = 0;
  mockApi.saveBehavior.beforeResponse = (url) =>
    url.pathname === '/api/links'
      ? ++attempts === 1
        ? rejected.promise
        : accepted.promise
      : Promise.resolve();
  await signIn(context, extensionId);
  try {
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
    await openForm(page);
    await memoButton(page).click();
    for (const control of [
      titleInput(page),
      dialog(page).getByRole('textbox', { name: '메모' }),
      folderButton(page),
      saveButton(page),
      aiButton(page),
    ]) {
      await expect(control).not.toBeFocused();
      await expect(control).toHaveCSS('box-shadow', 'none');
    }
    await memoButton(page).click();
    const background = await worker(context);
    for (const accent of ['pink', 'gray', 'blue']) {
      await background.evaluate(
        (accent) => chrome.storage.sync.set({ 'settings.appearance.accent': accent }),
        accent,
      );
      for (const theme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: theme });
        const root = page.locator(`[data-accent="${accent}"][data-theme="${theme}"]`);
        await expect(root.locator('.save-form')).toBeVisible();
        const filled = aiButton(page);
        await expect(filled).toHaveCSS('background-color', await themeColor(filled, '--primary'));
        await expect(filled).toHaveCSS('color', await themeColor(filled, '--primary-foreground'));
        await expect(folderButton(page)).toHaveCSS('border-top-width', '1px');
        await folderButton(page).click();
        const add = createFolderButton(page);
        const popover = dialog(page).locator('[data-folder-popover]');
        await expect(add).toHaveCSS('color', await themeColor(add, '--muted-foreground'));
        await expect(add.locator('..')).toHaveCSS(
          'border-bottom-color',
          await themeColor(add, '--border'),
        );
        await expect(popover).toHaveCSS('box-shadow', 'none');
        await add.click();
        const input = folderNameInput(page);
        await expectSaveInputFocus(input);
        await input.press('Enter');
        const error = popover.getByRole('alert');
        await expect(error).toHaveCSS('color', await themeColor(error, '--destructive-text'));
        await titleInput(page).focus();
        await expect(input).toHaveCSS('box-shadow', 'none');
        await input.focus();
        await input.press('Escape');
        await page.keyboard.press('Escape');
      }
    }
    await saveButton(page).click();
    const busy = dialog(page).getByRole('button', { name: '저장하는 중' });
    await expect(folderButton(page)).toBeDisabled();
    await folderButton(page).dispatchEvent('click');
    await expect(createFolderButton(page)).toHaveCount(0);
    await expect(busy.locator('svg')).toHaveCSS('animation-name', 'none');
    await expect(stage(page)).toHaveAttribute('data-state', 'saving');
    await expect(head(page)).toHaveCSS('background-image', /saving-chain/);
    rejected.resolve(500);
    await expect(dialog(page).getByRole('alert')).toHaveText(saveFailure);
    await expect(head(page)).toHaveCSS('background-image', /error/);
    await expect(stage(page)).toHaveAttribute('data-state', 'active');
    await saveButton(page).click();
    accepted.resolve();
    await expect(stage(page)).toHaveAttribute('data-state', 'archived_no_folder');
    await expect(head(page)).toHaveCSS('background-image', /check\.png/);
  } finally {
    rejected.resolve(500);
    accepted.resolve();
  }
});

async function bounds(locator: Locator) {
  return (await locator.boundingBox())!;
}

test('keeps long lists and the sticky footer inside both sizes and all four edges', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const name = '긴 폴더 이름 '.repeat(20).trim();
  mockApi.indexDatasets.set('A', {
    links: [],
    folders: Array.from({ length: 15 }, (_, index) => ({
      id: index + 1,
      name: index === 0 ? name : `폴더 ${index}`,
      emoji: null,
      isShared: false,
    })),
  });
  mockApi.providerModels.set('A', [...mockSaveProviders, ...longProviders]);
  await signIn(context, extensionId);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1024, height: 520 });
  await openForm(page);
  await titleInput(page).fill('긴 제목 '.repeat(60));
  const background = await worker(context);
  const footer = dialog(page).locator('.save-footer');
  for (const size of [32, 64]) {
    await background.evaluate(
      (value) => chrome.storage.sync.set({ 'settings.mate.size': value }),
      size,
    );
    await expect(mate(page)).toHaveCSS('width', `${size}px`);
    for (const edge of ['top', 'right', 'bottom', 'left'] as const) {
      const position = { edge, anchor: 'start', px: 190, v: 1 } satisfies MatePosition;
      await background.evaluate(
        (value) => chrome.storage.local.set({ 'mate.position': value }),
        position,
      );
      await expect(dialog(page)).toHaveAttribute('data-side', edge);
      await folderButton(page).click();
      const list = dialog(page).getByRole('listbox');
      const folderPopover = dialog(page).locator('[data-folder-popover]');
      await expect(list).toBeVisible();
      await expect(folderPopover).toHaveCSS('max-height', '224px');
      await expect
        .poll(
          async () =>
            (await bounds(footer)).y -
            ((await bounds(folderPopover)).y + (await bounds(folderPopover)).height),
        )
        .toBeGreaterThanOrEqual(7);
      await list.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      await expect(list.getByRole('option').last()).toBeInViewport();
      await page.keyboard.press('Escape');
      await memoButton(page).click();
      await dialog(page).getByRole('textbox', { name: '메모' }).fill('메모\n'.repeat(15));
      await expect.poll(async () => (await bounds(dialog(page))).height).toBe(480);
      await expect(aiButton(page)).toBeInViewport();
      await providerButton(page).click();
      const popover = dialog(page).locator('.save-provider-list');
      await expect(popover).toBeVisible();
      await expect
        .poll(async () => (await bounds(popover)).y - (await bounds(dialog(page))).y)
        .toBeGreaterThanOrEqual(0);
      const panel = await bounds(popover);
      const bubble = await bounds(dialog(page));
      expect(panel.x).toBeGreaterThanOrEqual(bubble.x);
      expect(panel.x + panel.width).toBeLessThanOrEqual(bubble.x + bubble.width);
      await popover.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      await expect(popover.getByRole('option').last()).toBeInViewport();
      await expect(popover.locator('.save-provider-notice')).toBeInViewport();
      await page.keyboard.press('Escape');
      await memoButton(page).click();
    }
  }
});
