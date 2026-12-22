import type { BrowserContext, Page } from '@playwright/test';
import { dialog, expect, mate, mockOrigin, popupUrl, test, worker } from './support/bubble-fixture';

declare const chrome: typeof import('wxt/browser').browser;

const url = `${mockOrigin}/fixture/page/manage-refresh`;
const folders = [{ id: 4, name: '새 폴더', emoji: '📚', isShared: false }];
const panel = (page: Page) => page.locator('.manage-panel');
const heading = (page: Page) => panel(page).getByRole('heading');
const settings = {
  'settings.preview.memo': true,
  'settings.preview.actions': true,
  'settings.preview.actionsStyle': 'titles',
};
const preview = (page: Page) => page.locator('.saved-preview');
const titlePreview = (page: Page) => preview(page).locator('.saved-preview-title');
const memoPreview = (page: Page) => preview(page).locator('.saved-preview-memo');
const actionPreview = (page: Page) => preview(page).locator('.saved-preview-action-title');
const exact = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true });
const info = (page: Page) => panel(page).getByRole('button', { name: /^저장된 링크 정보/ });
const memo = (page: Page) => panel(page).getByRole('button', { name: /^메모/ });
const actions = (page: Page) => panel(page).getByRole('button', { name: /^액션/ });

async function signIn(context: BrowserContext, extensionId: string) {
  const auth = await context.newPage();
  await auth.goto(`${mockOrigin}/fixture/login?account=A`);
  await auth.goto(`chrome-extension://${extensionId}/dev-auth.html`);
  await auth.getByRole('button', { name: '지금 갱신' }).click();
  await expect(auth.getByRole('status')).toHaveText('로그인됨');
  return auth;
}

async function openPopup(page: Page, extensionId: string) {
  const context = page.context();
  const background = await worker(context);
  await page.bringToFront();
  const opened = context.waitForEvent('page');
  await background.evaluate(
    (url) => chrome.tabs.create({ url, active: false }),
    popupUrl(extensionId),
  );
  return opened;
}

async function openBubble(page: Page) {
  await page.bringToFront();
  await mate(page).click();
}

async function expectPreviewText(page: Page, title: string, memo: string, action: string) {
  await page.bringToFront();
  await expect(titlePreview(page)).toHaveText(title);
  await expect(memoPreview(page)).toHaveText(memo);
  await expect(actionPreview(page)).toHaveText(action);
}

for (const source of ['bubble', 'popup'] as const) {
  test(`updates open previews and management after edits from the ${source}`, async ({
    context,
    extensionId,
    page,
    mockApi,
  }) => {
    const link = {
      id: 1,
      url,
      createdAt: '2026-12-01T00:00:00Z',
      folderId: null,
      folderName: null,
      folderEmoji: null,
      actionCounts: { open: 1 },
    };
    mockApi.indexDatasets.set('A', {
      links: [
        {
          ...link,
          detail: {
            ...link,
            title: '처음 제목',
            memo: '처음 메모',
            actions: [{ id: 1, title: '처음 액션' }],
          },
        },
      ],
      folders,
    });
    const background = await worker(context);
    await background.evaluate((values) => chrome.storage.sync.set(values), settings);
    await signIn(context, extensionId);
    const other = await context.newPage();
    const previewOnly = await context.newPage();
    for (const [tab, suffix] of [
      [page, ''],
      [other, '#other'],
      [previewOnly, '#preview'],
    ] as const) {
      await tab.emulateMedia({ reducedMotion: 'reduce' });
      await tab.goto(`${url}${suffix}`);
      await expectPreviewText(tab, '처음 제목', '처음 메모', '처음 액션');
    }
    await openBubble(other);
    await expect(heading(other)).toHaveText('처음 제목');
    const observerPopup = await openPopup(page, extensionId);
    await expect(heading(observerPopup)).toHaveText('처음 제목');
    const actor = source === 'popup' ? await openPopup(page, extensionId) : page;
    if (source === 'bubble') await openBubble(page);

    await info(actor).click();
    const title = panel(actor).getByRole('textbox', { name: '제목' });
    await title.fill('바꾼 제목');
    const indexRead = Promise.withResolvers<void>();
    let refreshing = false;
    mockApi.indexBehavior.beforeResponse = async ({ pathname }) => {
      if (
        pathname === '/api/links/1' &&
        mockApi.manageRequests.some(({ method }) => method === 'PUT')
      ) {
        refreshing = true;
        await indexRead.promise;
      }
    };
    try {
      await exact(actor, '저장').click();
      await expect.poll(() => refreshing).toBe(true);
      await expect(exact(actor, '저장하는 중')).toHaveAttribute('aria-busy', 'true');
    } finally {
      mockApi.indexBehavior.beforeResponse = undefined;
      indexRead.resolve();
    }
    await expect(panel(actor).getByText('저장했어요', { exact: true })).toBeVisible();
    const reopened = await openPopup(page, extensionId);
    await expect(heading(reopened)).toHaveText('바꾼 제목');
    await reopened.close();
    await expect(heading(other)).toHaveText('바꾼 제목');
    await expect(heading(observerPopup)).toHaveText('바꾼 제목');
    await expectPreviewText(previewOnly, '바꾼 제목', '처음 메모', '처음 액션');

    await panel(actor)
      .getByRole('button', { name: /^폴더,/ })
      .click();
    await actor.getByRole('option', { name: /새 폴더/ }).click();
    await exact(actor, '저장').click();
    await expect(panel(actor).getByText('저장했어요', { exact: true })).toBeVisible();
    await expect(info(other)).toContainText('새 폴더');
    await expect(info(observerPopup)).toContainText('새 폴더');
    await expect(title).toHaveValue('바꾼 제목');
    await expect(preview(previewOnly).locator('.saved-preview-name')).toHaveText('새 폴더');
    await exact(actor, '뒤로').click();

    await memo(actor).click();
    await panel(actor).getByRole('textbox', { name: '메모' }).fill('바꾼 메모');
    await exact(actor, '저장').click();
    await expect(memo(other)).toContainText('바꾼 메모');
    await expect(memo(observerPopup)).toContainText('바꾼 메모');
    await expectPreviewText(previewOnly, '바꾼 제목', '바꾼 메모', '처음 액션');
    await exact(actor, '뒤로').click();

    for (const tab of [other, observerPopup, actor]) await actions(tab).click();
    await exact(actor, '처음 액션').click();
    await panel(actor).getByRole('textbox', { name: '액션 제목' }).fill('바꾼 액션');
    await exact(actor, '저장').click();
    for (const tab of [actor, other, observerPopup]) {
      const action = panel(tab).getByRole('checkbox', { name: '바꾼 액션' });
      await expect(action).toBeVisible();
      await expect(action).not.toBeChecked();
    }
    await expectPreviewText(previewOnly, '바꾼 제목', '바꾼 메모', '바꾼 액션');
    await expect(dialog(previewOnly)).toHaveCount(0);
    await observerPopup.close();
    await openBubble(other);
    await expect(dialog(other)).toHaveCount(0);
    if (source === 'popup') await actor.close();
    else {
      await openBubble(page);
      await expect(dialog(page)).toHaveCount(0);
    }
    for (const tab of [page, other]) {
      await expectPreviewText(tab, '바꾼 제목', '바꾼 메모', '바꾼 액션');
      await expect(preview(tab).locator('.saved-preview-name')).toHaveText('새 폴더');
    }

    await openBubble(page);
    await info(page).click();
    const failedTitle = panel(page).getByRole('textbox', { name: '제목' });
    await failedTitle.fill('실패할 제목');
    mockApi.manageBehavior.beforeResponse = async (_, method) =>
      method === 'PUT' ? 500 : undefined;
    await exact(page, '저장').click();
    await expect(panel(page).getByRole('alert')).toContainText('저장에 실패했어요');
    await expect(failedTitle).toHaveValue('실패할 제목');
    await expect(titlePreview(other)).toHaveText('바꾼 제목');
    const afterFailure = await openPopup(page, extensionId);
    await expect(heading(afterFailure)).toHaveText('바꾼 제목');
  });
}

test('reopens the popup for a new link while its saved-status lookup is pending', async ({
  context,
  extensionId,
  page,
  mockApi,
}) => {
  const auth = await signIn(context, extensionId);
  await expect
    .poll(() =>
      auth.evaluate((url) => chrome.runtime.sendMessage({ type: 'url-index/lookup', url }), url),
    )
    .toEqual({ status: 'not-saved' });
  await page.goto(url);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openBubble(page);
  await dialog(page).getByRole('textbox', { name: '제목' }).fill('새 링크');
  const indexRead = Promise.withResolvers<void>();
  let refreshing = false;
  mockApi.indexBehavior.beforeResponse = async ({ pathname }) => {
    if (pathname !== '/api/links/1' || refreshing) return;
    refreshing = true;
    await indexRead.promise;
  };
  let popup: Page;
  try {
    await dialog(page).getByRole('button', { name: '저장', exact: true }).click();
    await expect.poll(() => refreshing).toBe(true);
    await expect(dialog(page)).toHaveCount(0);
    popup = await openPopup(page, extensionId);
    await expect(popup.getByRole('button', { name: '링크 검색' })).toBeVisible();
    await expect(popup.getByRole('textbox', { name: '제목' })).toHaveCount(0);
  } finally {
    indexRead.resolve();
  }
  await expect(heading(popup)).toHaveText('새 링크');
});
