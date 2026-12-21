import type { BrowserContext, Page } from '@playwright/test';
import {
  dialog,
  expect,
  login,
  mate,
  mockOrigin,
  mockWeb,
  openPage,
  test,
  webOrigin,
} from './support/bubble-fixture';
import { mockSaveProviders } from './support/mock-api';

const settingsPath = '/api/users/me/settings';
const providersPath = '/api/ai/providers/models';
const logoutPath = '/api/auth/signout';
const accountSettings = {
  theme: 'dark',
  accent: 'blue',
  allowsReminder: false,
  defaultModelId: null,
};
const optionsUrl = (id: string) => `chrome-extension://${id}/options.html`;
const defaultProvider = (page: Page) => page.getByRole('button', { name: /^기본 제공자/ });
const signOut = (page: Page) => page.getByRole('button', { name: '로그아웃' });
const modelNotice = [
  '제공사 별 모델은 서비스의 사용량 제한에 따라 순차적으로 선택되어 사용됩니다.',
  'Claude · claude-haiku-4.5, claude-sonnet-4',
  'OpenAI · gpt-4o-mini',
  'Gemini · gemini-2.0-flash',
];

test.use({ trace: 'off' });

async function signIn(context: BrowserContext, extensionId: string) {
  const auth = await context.newPage();
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await expect(auth.getByRole('status')).toHaveText('로그인 안 됨');
  const web = await context.newPage();
  await web.goto(`${mockOrigin}/fixture/login`);
  await auth.getByRole('button', { name: '다시 확인' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  await auth.close();
  return web;
}

function holdResponse() {
  let release = () => {};
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

test('reads settings once on tab open and saves the keyboard-selected provider and its first compatible model', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.providerModels.set(
    'A',
    mockSaveProviders
      .filter(({ providerType }) => providerType !== 'GEMINI')
      .map((provider) => {
        if (provider.providerType === 'CLAUDE') {
          return {
            ...provider,
            models: [
              { id: 16, model: 'claude-incompatible', priority: 0, userProviderId: null },
              ...provider.models,
            ],
          };
        }
        if (provider.providerType === 'OPENAI') {
          return {
            ...provider,
            models: [
              { id: 6, model: 'DEFAULT', priority: 1, userProviderId: 10 },
              ...provider.models,
            ],
          };
        }
        return provider;
      })
      .concat({
        providerId: 4,
        providerType: 'UNKNOWN_PROVIDER',
        models: [{ id: 8, model: 'unknown-model', priority: 1, userProviderId: 13 }],
      }),
  );
  mockApi.defaultProviderIds.set('A', 2);
  mockApi.accountSettings.set('A', accountSettings);
  const web = await signIn(context, extensionId);
  const reading = holdResponse();
  const writing = holdResponse();
  mockApi.saveBehavior.beforeResponse = (url, method) => {
    if (url.pathname === settingsPath) return method === 'PATCH' ? writing.wait : reading.wait;
    return Promise.resolve();
  };

  await page.goto(optionsUrl(extensionId));
  await expect
    .poll(() => mockApi.saveRequests.map(({ path }) => path).sort())
    .toEqual([providersPath, providersPath, settingsPath]);
  await page.getByRole('link', { name: '일반' }).click();
  const row = page.getByRole('region', { name: '기본 제공자' });
  await expect(row).toHaveAttribute('aria-busy', 'true');
  await expect(defaultProvider(page)).toHaveCount(0);
  reading.release();
  await expect(defaultProvider(page)).toHaveText('OpenAI');
  await expect(defaultProvider(page).locator('[data-provider-logo="openai"]')).toBeVisible();
  const notice = row.getByRole('paragraph');
  await expect(notice).toHaveText(modelNotice);
  await expect(row.getByText(/DEFAULT/)).toHaveCount(0);
  const providerLabel = await row.getByText('기본 제공자', { exact: true }).boundingBox();
  const actionLabel = await page.getByText('액션 자동 추가', { exact: true }).boundingBox();
  expect(providerLabel!.x).toBe(actionLabel!.x);
  const providerControl = await defaultProvider(page).boundingBox();
  const actionControl = await page.getByRole('switch', { name: '액션 자동 추가' }).boundingBox();
  expect(providerControl!.x + providerControl!.width).toBe(actionControl!.x + actionControl!.width);
  expect((await notice.first().boundingBox())!.y).toBeGreaterThanOrEqual(
    providerControl!.y + providerControl!.height,
  );
  await page.getByRole('link', { name: '메이트' }).click();
  await page.getByRole('link', { name: '일반' }).click();
  await expect(defaultProvider(page)).toHaveText('OpenAI');
  expect(mockApi.saveRequests).toHaveLength(3);
  expect(mockApi.saveRequests.filter(({ path }) => path === providersPath)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ query: { isMine: 'true' }, authorization: true }),
      expect.objectContaining({ query: { isMine: 'false' }, authorization: false }),
    ]),
  );

  await page.getByRole('switch', { name: '액션 자동 추가' }).focus();
  await page.keyboard.press('Tab');
  await expect(defaultProvider(page)).toBeFocused();
  await expect(defaultProvider(page)).toHaveCSS('outline-width', '2px');
  await expect(defaultProvider(page)).toHaveCSS('box-shadow', 'none');
  const closedHeight = (await row.boundingBox())!.height;
  await page.keyboard.press('Enter');
  const list = page.getByRole('listbox', { name: '기본 제공자' });
  await expect(list).toBeFocused();
  expect((await row.boundingBox())!.height).toBe(closedHeight);
  await expect(list.getByRole('option')).toHaveText(['Claude', 'OpenAI']);
  for (const [name, kind] of [
    ['Claude', 'claude'],
    ['OpenAI', 'openai'],
  ]) {
    await expect(
      list.getByRole('option', { name }).locator(`[data-provider-logo="${kind}"]`),
    ).toBeVisible();
  }
  await expect(list.getByText('gpt-4o-mini', { exact: true })).toHaveCount(0);
  await expect(notice).toHaveText(modelNotice);
  await expect(list.getByRole('option', { selected: true })).toHaveAccessibleName('OpenAI');
  await page.keyboard.press('ArrowUp');
  await expect(list.getByRole('option', { name: 'Claude' })).toHaveCSS('outline-width', '2px');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(list).toHaveCount(0);
  await expect(defaultProvider(page)).toBeDisabled();
  await expect(defaultProvider(page)).toHaveText('Claude');
  await expect(notice).toHaveText(modelNotice);
  await expect
    .poll(() => mockApi.settingsWrites.map(({ body }) => body))
    .toEqual([{ defaultProviderId: 1, defaultModelId: 5 }]);
  expect(mockApi.settingsWrites[0]).toMatchObject({ requester: 'extension', fromExtension: true });
  writing.release();
  await expect(defaultProvider(page)).toBeEnabled();
  await expect(defaultProvider(page)).toHaveText('Claude');
  await expect(notice).toHaveText(modelNotice);
  expect(mockApi.saveRequests).toHaveLength(3);

  await web.goto(mockOrigin);
  const webSettings = await web.evaluate(async (path) => {
    const refresh = await fetch('/api/auth/token/refresh/web', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Alink-Requester': 'client', csrf_token: crypto.randomUUID() },
    });
    const { data } = await refresh.json();
    const settings = await fetch(path, {
      headers: { 'Alink-Requester': 'client', Authorization: `Bearer ${data.accessToken}` },
    });
    return (await settings.json()).data;
  }, settingsPath);
  expect(webSettings).toMatchObject({
    display: { theme: 'dark', accent: 'blue' },
    behavior: { allowsReminderNotification: false },
    ai: { defaultProvider: { id: 1 }, defaultModel: { id: 5, model: 'claude-haiku-4.5' } },
  });

  const savePage = await context.newPage();
  await openPage(savePage);
  await mate(savePage).click();
  await expect(dialog(savePage).getByRole('button', { name: /^AI 제공자,/ })).toHaveText(
    'Claude기본',
  );
  await dialog(savePage).getByRole('button', { name: 'AI 정리', exact: true }).click();
  await expect
    .poll(() => mockApi.saveRequests.find(({ method }) => method === 'PUT')?.body)
    .toMatchObject({ userProviderId: 10, modelId: 5 });
});

test('quietly restores the previous provider if account settings cannot be saved', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  mockApi.providerModels.set('A', mockSaveProviders);
  mockApi.defaultProviderIds.set('A', 2);
  mockApi.accountSettings.set('A', accountSettings);
  await signIn(context, extensionId);
  const writing = holdResponse();
  mockApi.saveBehavior.beforeResponse = async (_, method) => {
    if (method === 'PATCH') {
      await writing.wait;
      return 500;
    }
  };
  await page.goto(`${optionsUrl(extensionId)}#general`);
  await expect(defaultProvider(page)).toHaveText('OpenAI');
  await defaultProvider(page).click();
  await expect(defaultProvider(page)).toHaveCSS('outline-style', 'none');
  await page.getByRole('option', { name: 'Gemini' }).click();
  await expect(defaultProvider(page)).toHaveText('Gemini');
  const notice = page.getByRole('region', { name: '기본 제공자' }).getByRole('paragraph');
  await expect(notice).toHaveText(modelNotice);
  writing.release();
  await expect(defaultProvider(page)).toHaveText('OpenAI');
  await expect(notice).toHaveText(modelNotice);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(mockApi.settingsWrites).toHaveLength(1);
  expect(mockApi.accountSettings.get('A')).toEqual(accountSettings);
  expect(mockApi.defaultProviderIds.get('A')).toBe(2);
});

test('hides only the provider row when signed out, when there are no models, or when reading fails', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  await page.goto(`${optionsUrl(extensionId)}#general`);
  await expect(page.getByRole('status')).toHaveText('로그인되어 있지 않아요');
  await expect(page.getByRole('switch', { name: '액션 자동 추가' })).toBeVisible();
  await expect(page.getByText('기본 제공자', { exact: true })).toHaveCount(0);
  expect(mockApi.saveRequests).toHaveLength(0);

  for (const failure of [false, true]) {
    const reading = holdResponse();
    mockApi.saveBehavior.beforeResponse = async () => {
      await reading.wait;
      if (failure) return 500;
    };
    if (!failure) await signIn(context, extensionId);
    else await page.reload();
    const row = page.getByRole('region', { name: '기본 제공자' });
    await expect(row).toHaveAttribute('aria-busy', 'true');
    reading.release();
    await expect(row).toHaveCount(0);
    await expect(page.getByRole('switch', { name: '액션 자동 추가' })).toBeVisible();
    await expect(page.getByRole('button', { name: '단축키 바꾸기' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '다시 시도' })).toHaveCount(0);
  }
  expect(mockApi.saveRequests).toHaveLength(6);
});

test('signs out the shared web session and updates the mate in every open tab', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const web = await signIn(context, extensionId);
  await mockWeb(context);
  const tabs = [await context.newPage(), await context.newPage()];
  for (const tab of tabs) {
    await openPage(tab);
    await mate(tab).click();
    await expect(dialog(tab).getByRole('textbox', { name: '제목' })).toBeVisible();
  }
  await page.goto(`${optionsUrl(extensionId)}#general`);
  await expect(page.getByRole('status')).toHaveText('로그인되어 있어요');
  await signOut(page).dblclick();
  await expect(page.getByRole('status')).toHaveText('로그인되어 있지 않아요');
  await expect(page.getByRole('region', { name: '계정' }).getByRole('button')).toHaveText([
    'ArcaLinki 로그인',
  ]);
  expect(mockApi.requests.filter(({ path }) => path === logoutPath)).toHaveLength(1);

  for (const tab of tabs) {
    if (!(await dialog(tab).isVisible())) await mate(tab).click();
    await expect(login(tab)).toBeVisible();
  }
  await web.goto(mockOrigin);
  await web.reload();
  const status = await web.evaluate(
    async () =>
      (
        await fetch('/api/auth/token/refresh/web', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Alink-Requester': 'client', csrf_token: crypto.randomUUID() },
        })
      ).status,
  );
  expect(status).toBe(401);
  const [loginTab] = await Promise.all([context.waitForEvent('page'), login(page).click()]);
  await expect(loginTab).toHaveURL(`${webOrigin}/login`);
});

test('blocks repeated sign-out while pending and quietly re-enables it on a network failure', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  await signIn(context, extensionId);
  mockApi.behavior.signOut = 'disconnect';
  mockApi.behavior.signOutDelay = 1_000;
  await page.goto(`${optionsUrl(extensionId)}#general`);
  await signOut(page).dblclick();
  await expect(signOut(page)).toBeDisabled();
  await expect(signOut(page)).toBeEnabled();
  await expect(page.getByRole('status')).toHaveText('로그인되어 있어요');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(mockApi.requests.filter(({ path }) => path === logoutPath)).toHaveLength(1);
});
